// trust-network-manager: a demo web app that publishes and queries records on a Trust
// Registry through its Trust Task API. No npm dependencies.
//
//   browser -> this server -> HTTPS  POST <TR>/trust-tasks     (public reads)
//                          -> DIDComm via the tnm-bridge     (signed writes + reads)
//                          -> REST   POST <TR>/authorization    (plain TRQP, for comparison)
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { TRANSPORTS, discover, selectTransport } from './transports.mjs';

const here = dirname(fileURLToPath(import.meta.url));

// Minimal .env loader (KEY=VALUE lines); real environment variables win.
const envFile = join(here, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const PORT = Number(process.env.PORT || 3100);
const TR_URL = (process.env.TRUST_REGISTRY_URL || '').replace(/\/+$/, '');
const TR_DID = process.env.TRUST_REGISTRY_DID || '';
const MEDIATOR_DID = process.env.MEDIATOR_DID || '';
const BRIDGE_BIN = resolve(
  here,
  process.env.BRIDGE_BIN || 'bridge/target/release/tnm-bridge',
);
const PREFERRED = (process.env.TRANSPORT_PREFERENCE || 'didcomm').toLowerCase();
const TT = 'https://trusttasks.org/spec/registry';

// ---------------------------------------------------------------- bridge ---

const bridge = { state: 'starting', info: null, error: null, proc: null };
const pending = new Map();

function startBridge() {
  if (!existsSync(BRIDGE_BIN)) {
    bridge.state = 'unavailable';
    bridge.error = `Bridge binary not found at ${BRIDGE_BIN}. Build it: cd bridge && cargo build --release`;
    return;
  }
  const proc = spawn(BRIDGE_BIN, [], {
    cwd: here,
    env: { ...process.env, SERVICE_CONFIG_PATH: join(here, 'conf/user_config.json') },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  bridge.proc = proc;
  createInterface({ input: proc.stdout }).on('line', (line) => {
    if (!line.startsWith('@@')) return;
    let msg;
    try { msg = JSON.parse(line.slice(2)); } catch { return; }
    if (msg.event === 'ready') {
      bridge.state = 'ready';
      bridge.info = msg;
      console.log(`DIDComm bridge ready as ${msg.adminDid}`);
    } else if (msg.event === 'identity-generated') {
      bridge.state = 'needs-admin';
      bridge.info = msg;
      console.log(`\nNew admin identity generated: ${msg.did}\n${msg.message}\n`);
    } else if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  createInterface({ input: proc.stderr }).on('line', (l) => console.error('[bridge]', l));
  proc.on('exit', (code) => {
    if (bridge.state !== 'needs-admin') {
      bridge.state = 'failed';
      bridge.error = `bridge exited (code ${code})`;
    }
    for (const done of pending.values()) done({ ok: false, error: 'bridge exited' });
    pending.clear();
  });
}

function viaDidcomm(type, payload, plain = false, proto) {
  if (bridge.state !== 'ready') {
    return Promise.reject(new Error(`DIDComm bridge is ${bridge.state}${bridge.error ? ': ' + bridge.error : ''}`));
  }
  const id = randomUUID();
  return new Promise((resolveReq, reject) => {
    console.log(`[didcomm] -> ${type} (${id})`);
    const timer = setTimeout(() => {
      pending.delete(id);
      console.error(`[didcomm] timed out after 45s waiting for the registry (${id}); check that its DIDComm listener is running (GET /health)`);
      reject(new Error('timed out waiting for the registry (its DIDComm listener may be down; see GET /health)'));
    }, 45000);
    pending.set(id, (msg) => { clearTimeout(timer); console.log(`[didcomm] <- ${id} ${msg.ok ? 'ok' : 'error: ' + msg.error}`); resolveReq(msg); });
    bridge.proc.stdin.write(JSON.stringify({ id, type, payload, ...(plain ? { plain: true } : {}), ...(proto ? { proto } : {}) }) + '\n');
  });
}

// ------------------------------------------------------------- transports ---

async function post(path, body) {
  const started = Date.now();
  const res = await fetch(TR_URL + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, ms: Date.now() - started, body: json };
}

const trqpPayload = (q) => ({
  entityId: q.entityId, authorityId: q.authorityId, action: q.action, resource: q.resource,
  ...(q.time ? { context: { time: q.time } } : {}),
});

// One adapter per transport: (op) -> {endpoint, request, response, status, ok, error}.
// Everything above them (dispatch, routes) is protocol-agnostic.
const adapters = {
  https: async (op) => {
    const r = await post('/trust-tasks', op.doc);
    return { endpoint: `POST ${TR_URL}/trust-tasks`, request: op.doc, response: r.body, status: r.status, ok: r.status < 400,
      trace: [{ ms: 0, step: 'sent anonymous HTTPS POST (no signature, no handshake)' }, { ms: r.ms, step: `received HTTP ${r.status}` }] };
  },
  didcomm: (op) => viaBridge(op, 'DIDComm via mediator'),
  tsp: (op) => viaBridge(op, 'TSP via mediator relay', 'tsp'),
};

async function viaBridge(op, endpoint, proto) {
  const r = await viaDidcomm(op.type, op.doc.payload, false, proto);
  return { endpoint, request: r.request ?? op.doc, response: r.reply ?? { error: r.error },
    status: r.ok ? 'ok' : r.error, ok: r.ok, error: r.error, attempts: r.attempts, trace: r.trace };
}

// Resolves the registry's advertised transports (cached briefly).
let discovered = { at: 0, set: null };
async function advertised() {
  if (Date.now() - discovered.at > 60000) discovered = { at: Date.now(), set: await discover(TR_DID) };
  return discovered.set;
}

function preference() {
  return TRANSPORTS[PREFERRED] ? PREFERRED : 'didcomm';
}

// Builds a Trust Task, picks a transport (requested -> next advertised) and sends it.
async function dispatch({ slug, version, payload, write = false, requested }) {
  const { transport, fellBackFrom } = selectTransport({
    preferred: TRANSPORTS[requested] ? requested : preference(),
    advertised: await advertised(),
    needsSigning: write,
  });
  const type = `${TT}/${slug}/${version}#request`;
  // The bridge signs the document once and reuses its id on every retry.
  const op = { type, doc: { id: `urn:uuid:${randomUUID()}`, type, payload } };
  const started = Date.now();
  const r = await adapters[transport](op);
  return { transport, fellBackFrom, ...r, ms: Date.now() - started };
}

async function runTrqp(q) {
  const kind = q.kind === 'recognition' ? 'recognition' : 'authorization';
  if (q.transport === 'rest') {
    const body = { entity_id: q.entityId, authority_id: q.authorityId, action: q.action, resource: q.resource,
      ...(q.time ? { context: { time: q.time } } : {}) };
    const r = await post('/' + kind, body);
    return { transport: 'rest', endpoint: `POST ${TR_URL}/${kind}`, request: body, response: r.body, status: r.status, ms: r.ms };
  }
  if (q.transport === 'didcomm-plain') {
    const started = Date.now();
    const r = await viaDidcomm(`https://affinidi.com/didcomm/protocols/trqp/1.0/query-${kind}`, {
      entity_id: q.entityId, authority_id: q.authorityId, action: q.action, resource: q.resource }, true);
    return { transport: 'didcomm-plain', endpoint: 'DIDComm trqp/1.0 via mediator', request: r.request, response: r.reply ?? { error: r.error },
      status: r.ok ? 'ok' : r.error, trace: r.trace, ms: Date.now() - started };
  }
  return dispatch({ slug: kind, version: '0.2', payload: trqpPayload(q), requested: q.transport });
}

const runRecordTask = (slug, version, payload, requested) =>
  dispatch({ slug, version, payload, write: true, requested });

// ------------------------------------------------------------------ http ---

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 1e6) throw new Error('body too large'); }
  return raw ? JSON.parse(raw) : {};
}

const routes = {
  'GET /api/config': async () => {
    let health = null;
    try { health = await (await fetch(TR_URL + '/health', { signal: AbortSignal.timeout(5000) })).json(); }
    catch (e) { health = { status: 'unreachable', detail: String(e.message || e) }; }
    return { registryUrl: TR_URL, registryDid: TR_DID, preferred: preference(),
      advertised: (await advertised() ? [...(await advertised())] : null), mediatorDid: MEDIATOR_DID, health,
      bridge: { state: bridge.state, error: bridge.error, info: bridge.info } };
  },
  'GET /api/readme': async () => ({ markdown: readFileSync(join(here, 'README.md'), 'utf8') }),
  'POST /api/trqp': async (req) => runTrqp(await readJson(req)),
  'POST /api/records/list': async (req) => {
    const f = await readJson(req);
    const authorityId = f.authorityId || bridge.info?.adminDid;
    const payload = { authorityId, ...Object.fromEntries(['entityId', 'action', 'resource'].filter((k) => f[k]).map((k) => [k, f[k]])), limit: 100 };
    return runRecordTask('record/query', '0.3', payload, f.transport);
  },
  'POST /api/records/put': async (req) => {
    const f = await readJson(req);
    const record = {
      entityId: f.entityId, authorityId: f.authorityId || bridge.info?.adminDid, action: f.action, resource: f.resource,
      recordType: f.recordType === 'recognition' ? 'recognition' : 'authorization',
      recognized: !!f.recognized, authorized: !!f.authorized,
      ...(f.context && Object.keys(f.context).length ? { context: f.context } : {}),
      ...(f.validFrom ? { validFrom: f.validFrom } : {}), ...(f.validUntil ? { validUntil: f.validUntil } : {}),
    };
    return runRecordTask('record/put', '0.3', { record, expectedExisting: f.mode === 'update' }, f.transport);
  },
  'POST /api/records/delete': async (req) => {
    const f = await readJson(req);
    return runRecordTask('record/delete', '0.2', {
      entityId: f.entityId, authorityId: f.authorityId || bridge.info?.adminDid, action: f.action, resource: f.resource }, f.transport);
  },
};

const server = http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  const handler = routes[`${req.method} ${path}`];
  if (handler) {
    const t0 = Date.now();
    console.log(`[http] ${req.method} ${path}`);
    res.on('finish', () => console.log(`[http] ${req.method} ${path} -> ${res.statusCode} ${Date.now() - t0}ms`));
  }
  try {
    if (handler) {
      const out = await handler(req);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    } else if (req.method === 'GET') {
      const file = path === '/' ? 'index.html' : path.slice(1);
      const full = resolve(here, 'public', file);
      if (!full.startsWith(join(here, 'public')) || !existsSync(full)) {
        res.writeHead(404).end('not found');
        return;
      }
      const ext = file.slice(file.lastIndexOf('.'));
      res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(readFileSync(full));
    } else {
      res.writeHead(404).end('not found');
    }
  } catch (e) {
    res.writeHead(502, { 'content-type': 'application/json' }).end(JSON.stringify({ error: String(e.message || e) }));
  }
});

if (!TR_URL) { console.error('Set TRUST_REGISTRY_URL in .env'); process.exit(1); }
startBridge();
server.listen(PORT, '127.0.0.1', () => console.log(`trust-network-manager on http://localhost:${PORT}  ->  ${TR_URL}`));
process.on('SIGINT', () => { bridge.proc?.kill(); process.exit(0); });
