// Transport table, DID-document discovery and transport selection (pure logic).
// Call sites ask for an operation; they never branch on the protocol.

// signs: the transport can carry signed record writes (Trust Task over a mediator).
export const TRANSPORTS = {
  https: { service: 'TRQPRest', label: 'HTTPS', signs: false },
  didcomm: { service: 'DIDCommMessaging', label: 'DIDComm', signs: true },
  tsp: { service: 'TSPTransport', label: 'TSP', signs: true },
};

// Order tried after the configured preference.
export const FALLBACK_ORDER = ['didcomm', 'tsp', 'https'];

const byService = Object.fromEntries(Object.entries(TRANSPORTS).map(([k, v]) => [v.service, k]));

// Service entries -> set of advertised transports.
export function parseServices(didDoc) {
  const out = new Set();
  const services = Array.isArray(didDoc?.service) ? didDoc.service : [];
  for (const s of services) {
    const types = Array.isArray(s?.type) ? s.type : [s?.type];
    for (const t of types) if (byService[t]) out.add(byService[t]);
  }
  return out;
}

export function didWebUrl(did) {
  const m = /^did:web:([^#?]+)$/.exec(did || '');
  if (!m) return null;
  const parts = m[1].split(':').map(decodeURIComponent);
  const host = parts.shift();
  return `https://${host}/${parts.length ? parts.join('/') + '/did.json' : '.well-known/did.json'}`;
}

// Returns a Set of advertised transports, or null when it cannot be resolved.
export async function discover(did, fetchImpl = fetch) {
  const url = didWebUrl(did);
  if (!url) return null;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return parseServices(await res.json());
  } catch {
    return null;
  }
}

// preferred -> next advertised. advertised === null means unknown: nothing is
// filtered out. needsSigning drops transports that cannot carry signed writes.
export function selectTransport({ preferred, advertised, needsSigning = false }) {
  const order = [preferred, ...FALLBACK_ORDER].filter((t, i, a) => TRANSPORTS[t] && a.indexOf(t) === i);
  const usable = (t) => (!needsSigning || TRANSPORTS[t].signs) && (!advertised || advertised.has(t));
  const transport = order.find(usable);
  if (!transport) {
    const want = needsSigning ? 'signed writes' : 'queries';
    throw new Error(`registry advertises no transport that supports ${want}`);
  }
  return { transport, fellBackFrom: transport === preferred ? null : preferred };
}
