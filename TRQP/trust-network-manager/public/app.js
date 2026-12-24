const $ = (s) => document.querySelector(s);
let cfg = null;
const EXAMPLE_AUTHORITIES = ['did:web:community-a.example', 'did:web:community-b.example', 'did:web:community-c.example'];

function ensureAuthority(did) {
  const sel = $('#rec-authority');
  if (did && ![...sel.options].some((o) => o.value === did)) sel.add(new Option(did, did));
  return did;
}
function buildAuthorities() {
  const sel = $('#rec-authority'), keep = sel.value;
  const list = EXAMPLE_AUTHORITIES;
  sel.replaceChildren(...list.map((d) => new Option(d, d)));
  sel.value = keep && list.includes(keep) ? keep : list[0];
  $('#authority-list').replaceChildren(...list.map((d) => new Option(d)));
}

const api = async (path, body) => {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json();
  if (out.error && !out.request && !out.response) throw new Error(out.error);
  return out;
};
const transport = () => {
  const tr = document.querySelector('input[name=tr]:checked').value;
  const plain = document.querySelector('input[name=fmt]:checked').value === 'plain';
  if (tr === 'tsp') return 'tsp';
  if (tr === 'didcomm') return plain ? 'didcomm-plain' : 'didcomm';
  return plain ? 'rest' : 'https';
};
// What each selection can do; call sites ask this instead of checking the protocol.
const CAPS = {
  https: { write: false, name: 'HTTPS + Trust Task' },
  rest: { write: false, name: 'HTTPS + Plain TRQP' },
  didcomm: { write: true, name: 'DIDComm + Trust Task' },
  'didcomm-plain': { write: false, name: 'DIDComm + Plain TRQP (trqp/1.0)' },
  tsp: { write: true, name: 'TSP + Trust Task' },
};
const canWriteVia = (t) => CAPS[t].write;
const usesBridge = (t) => t === 'didcomm' || t === 'didcomm-plain' || t === 'tsp';
const show = (el, v) => { el.textContent = typeof v === 'string' ? v : JSON.stringify(v, null, 2); };
const pill = (el, text, cls) => {
  const dot = document.createElement('span');
  dot.className = 'status-dot status-' + cls;
  el.replaceChildren(dot, document.createTextNode(text));
};

function wire(out) {
  $('#wire-meta').textContent = `${out.endpoint ?? ''} · ${out.status ?? ''} · ${out.ms ?? '?'} ms${out.attempts > 1 ? ` · ${out.attempts} attempts` : ''}${out.fellBackFrom ? ` · fell back from ${out.fellBackFrom} to ${out.transport}` : ''}`;
  show($('#wire-req'), out.request ?? '—');
  show($('#wire-res'), out.response ?? '—');
  show($('#wire-trace'), out.trace?.length ? out.trace.map((t) => `${String(t.ms).padStart(6)} ms  ${t.step}`).join('\n') : '—');
}

async function loadConfig() {
  cfg = await api('/api/config');
  $('#c-url').textContent = cfg.registryUrl;
  $('#c-did').textContent = cfg.registryDid;
  $('#c-med').textContent = cfg.mediatorDid;
  const h = String(cfg.health?.status ?? '').toLowerCase();
  pill($('#c-health'), 'registry: ' + (h ?? 'unknown'), h === 'ok' ? 'ok' : h === 'degraded' ? 'warn' : 'bad');
  const b = cfg.bridge;
  pill($('#c-bridge'), 'DIDComm: ' + b.state, b.state === 'ready' ? 'ok' : b.state === 'starting' ? 'warn' : 'bad');
  const admin = b.info?.adminDid;
  $('#c-admin').textContent = b.state === 'needs-admin'
    ? `${b.info.did}  (new, add to ADMIN_DIDS and restart the registry and manager)`
    : admin ?? (b.error || '…');
  buildAuthorities();
  if (b.state === 'starting') setTimeout(loadConfig, 2000);
  else if (b.state === 'ready' && canWriteVia(transport()) && !loadConfig.listed) { loadConfig.listed = true; refresh(); }
  updateHint();
}

function updateHint() {
  const adv = cfg?.advertised ? new Set(cfg.advertised) : null;
  document.querySelectorAll('input[name=tr]').forEach((r) => {
    const off = !!adv && !adv.has(r.value);
    r.disabled = off;
    r.closest('label').title = off ? 'Not advertised in the registry DID document' : '';
  });
  if (document.querySelector('input[name=tr]:checked').disabled) {
    const first = [...document.querySelectorAll('input[name=tr]')].find((r) => !r.disabled);
    if (first) first.checked = true;
  }
  const trv = document.querySelector('input[name=tr]:checked').value;
  const plainRadio = document.querySelector('input[name=fmt][value=plain]');
  plainRadio.disabled = trv === 'tsp';
  if (trv === 'tsp') document.querySelector('input[name=fmt][value=trusttask]').checked = true;
  $('#fmt-plain').title = trv === 'tsp' ? 'TSP carries Trust Tasks only' : '';
  const viaDidcomm = trv === 'didcomm';
  $('#fmt-plain small').textContent = viaDidcomm ? 'trqp/1.0 · unsigned, read-only' : 'ToIP JSON, unsigned, read-only';
  const t = transport();
  const ready = cfg?.bridge.state === 'ready';
  const limit = $('#t-limit');
  limit.hidden = canWriteVia(t);
  limit.textContent = `${CAPS[t].name} is read-only: no insert, update, delete or list records. Use DIDComm or TSP with Trust Task (admin DID only).`;
  $('#t-hint').textContent = {
    https: 'Queries go as Trust Task documents to POST /trust-tasks. HTTPS is anonymous, so it only serves the two public queries.',
    didcomm: 'Queries are signed Trust Tasks sent to the registry through the mediator; the reply is signed by the registry.',
    rest: 'Plain ToIP TRQP JSON, no Trust Task envelope — shown for comparison.',
    tsp: 'Trust Tasks are sealed in a TSP message and relayed through the mediator; the registry replies the same way, signed. The first contact creates a TSP relationship, which the registry may throttle.',
    'didcomm-plain': 'Plain trqp/1.0 query (authcrypted, not signed) sent through the mediator; the registry replies with a trqp/1.0 response or a problem report.',
  }[t] + (usesBridge(t) && !ready ? ' (bridge not ready)' : '');
  // Record writes and listing exist only as signed DIDComm Trust Tasks.
  const canWrite = ready && canWriteVia(t);
  const why = !canWriteVia(t) ? 'Switch transport to DIDComm or TSP (Trust Task) to manage records' : !ready ? 'Bridge not ready' : '';
  const gated = [...document.querySelectorAll('#rec-form button, #records td button'), $('#btn-refresh'), $('#btn-add')];
  gated.forEach((b) => { b.disabled = !canWrite; b.title = canWrite ? '' : why; });
  $('#rec-gate').textContent = canWrite ? '' : why;
}

function syncFlag() {
  const isAuth = $('#rec-form').recordType.value === 'authorization';
  $('#chk-authorized').hidden = !isAuth;
  $('#chk-recognized').hidden = isAuth;
}
$('#rec-form').recordType.addEventListener('change', syncFlag);

const toIso = (v) => (v ? new Date(v).toISOString().replace('.000Z', 'Z') : '');
const toLocalInput = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d) ? new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19) : '';
};

function recordForm() {
  const f = new FormData($('#rec-form'));
  let context;
  const raw = (f.get('context') || '').trim();
  if (raw) context = JSON.parse(raw);
  return {
    authorityId: f.get('authorityId').trim(), entityId: f.get('entityId').trim(), action: f.get('action').trim(), resource: f.get('resource').trim(),
    recordType: f.get('recordType'),
    authorized: f.get('recordType') === 'authorization' && f.get('authorized') === 'on',
    recognized: f.get('recordType') === 'recognition' && f.get('recognized') === 'on',
    context, validFrom: toIso(f.get('validFrom')), validUntil: toIso(f.get('validUntil')),
  };
}

async function write(path, body) {
  try {
    const out = await api(path, body);
    wire(out);
    const r = out.response?.payload;
    const msg = out.ok ? (r?.wasCreated === true ? 'Created' : r?.wasCreated === false ? 'Updated' : 'Done') : `Refused: ${out.error ?? 'error'} ${out.response?.payload?.message ?? ''}`;
    banner(msg, out.ok ? 'yes' : 'err');
    if (!$('#rec-dialog').open) toast(msg, out.ok ? 'yes' : 'err');
    else if (out.ok) toast(msg, 'yes');
    if (out.ok) { refresh(); $('#rec-dialog').close(); }
  } catch (e) { banner(e.message, 'err'); }
}

function toast(text, cls) {
  const el = $('#toast'); el.hidden = false; el.className = 'answer ' + cls; el.textContent = text;
  clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 3500);
}

function banner(text, cls) {
  if ($('#rec-dialog').open) {
    const el = $('#rec-status'); el.textContent = text; el.className = 'hint ' + (cls === 'yes' ? '' : 'text-danger');
    return;
  }
  const el = $('#answer'); el.hidden = false; el.className = 'answer ' + cls; el.textContent = text;
}

document.querySelectorAll('#rec-form [data-mode]').forEach((btn) =>
  btn.addEventListener('click', () => {
    try { write('/api/records/put', { ...recordForm(), mode: btn.dataset.mode, transport: transport() }); }
    catch (e) { banner('Context is not valid JSON', 'err'); }
  }));
$('#btn-add').addEventListener('click', () => openDialog());
$('#btn-close').addEventListener('click', () => $('#rec-dialog').close());
function openDialog(editing = false) {
  $('#rec-status').textContent = '';
  $('#rec-dialog h2').firstChild.textContent = editing ? 'Edit record ' : 'Publish record ';
  document.querySelector('#rec-form [data-mode=create]').hidden = editing;
  document.querySelector('#rec-form [data-mode=update]').hidden = !editing;
  $('#rec-dialog').showModal();
}
$('#btn-refresh').addEventListener('click', refresh);
document.querySelectorAll('input[name=tr], input[name=fmt]').forEach((r) => r.addEventListener('change', () => {
  updateHint();
  if (canWriteVia(transport()) && cfg?.bridge.state === 'ready' && !loadConfig.listed) { loadConfig.listed = true; refresh(); }
}));

$('#q-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target));
  body.transport = transport();
  try {
    const out = await api('/api/trqp', body);
    wire(out);
    const flag = body.kind === 'recognition' ? 'recognized' : 'authorized';
    const payload = out.response?.payload ?? out.response?.body ?? out.response;
    if (typeof payload?.[flag] === 'boolean') {
      banner(`${flag}: ${payload[flag]}${payload.message ? ' — ' + payload.message : ''}`, payload[flag] ? 'yes' : 'no');
    } else {
      banner(`${out.status}: ${payload?.message ?? payload?.comment ?? payload?.detail ?? payload?.code ?? 'no answer'}`, 'err');
    }
  } catch (err) { banner(err.message, 'err'); }
});

async function refresh() {
  const body = $('#records tbody');
  try {
    const authorities = [...$('#rec-authority').options].map((o) => o.value);
    const outs = await Promise.all(authorities.map((authorityId) => api('/api/records/list', { authorityId, transport: transport() })));
    const out = outs[outs.length - 1];
    wire(out);
    const records = outs.flatMap((o, i) => (o.response?.payload?.records ?? []).map((r) => ({ ...r, authorityId: r.authorityId ?? authorities[i] })));
    const refused = outs.map((o, i) => (o.ok ? null : `${authorities[i]}: ${o.error}`)).filter(Boolean);
    body.innerHTML = '';
    $('#rec-empty').textContent = refused.length ? `Listing refused for ${refused.join('; ')}` : records.length ? '' : 'No records yet — publish one with the button above.';
    for (const r of records) {
      const tr = document.createElement('tr');
      const cells = [r.entityId, r.authorityId ?? cfg?.bridge?.info?.adminDid, r.action, r.resource, r.recordType, r.authorized, r.recognized];
      for (const c of cells) { const td = document.createElement('td'); td.textContent = String(c ?? ''); tr.append(td); }
      const td = document.createElement('td');
      const edit = document.createElement('button'); edit.textContent = 'Edit'; edit.className = 'btn btn-ghost btn-sm';
      edit.onclick = () => {
        const f = $('#rec-form');
        f.authorityId.value = ensureAuthority(r.authorityId ?? ''); f.entityId.value = r.entityId; f.action.value = r.action; f.resource.value = r.resource;
        f.recordType.value = r.recordType; syncFlag(); f.authorized.checked = !!r.authorized; f.recognized.checked = !!r.recognized;
        f.context.value = r.context ? JSON.stringify(r.context) : '';
        f.validFrom.value = toLocalInput(r.validFrom); f.validUntil.value = toLocalInput(r.validUntil);
        const q = $('#q-form'); q.entityId.value = r.entityId; q.action.value = r.action; q.resource.value = r.resource;
        q.kind.value = r.recordType; q.authorityId.value = r.authorityId ?? cfg?.bridge?.info?.adminDid ?? '';
        openDialog(true);
      };
      const del = document.createElement('button'); del.textContent = 'Delete'; del.className = 'btn btn-destructive btn-sm';
      del.onclick = () => {
        if (!confirm(`Delete ${r.recordType} record for ${r.entityId} (${r.action} / ${r.resource})?`)) return;
        write('/api/records/delete', { authorityId: r.authorityId, entityId: r.entityId, action: r.action, resource: r.resource, recordType: r.recordType, transport: transport() });
      };
      td.append(edit, del); tr.append(td); body.append(tr);
    }
  } catch (e) { $('#rec-empty').textContent = e.message; }
  updateHint();
}

loadConfig();

// Colour mode: Light · Auto · Dark (dark default), persisted in localStorage.
const MODES = [
  { key: 'light', name: 'Light', icon: '\u2600' },
  { key: 'system', name: 'Auto', icon: '\u25D0' },
  { key: 'dark', name: 'Dark', icon: '\u263E' },
];
const darkMq = matchMedia('(prefers-color-scheme: dark)');
function applyMode(key, persist = true) {
  const i = Math.max(0, MODES.findIndex((m) => m.key === key));
  const m = MODES[i];
  const resolved = m.key === 'system' ? (darkMq.matches ? 'dark' : 'light') : m.key;
  document.documentElement.dataset.theme = resolved;
  if (persist) localStorage.setItem('theme-choice', m.key);
  const rail = $('#mode-rail'), knob = $('#mode-knob');
  knob.dataset.icon = m.icon;
  knob.style.transform = `translateX(${i * 2.25}rem)`;
  rail.setAttribute('aria-valuenow', i);
  rail.setAttribute('aria-valuetext', m.key === 'system' ? `Auto, now ${resolved === 'dark' ? 'Dark' : 'Light'}` : m.name);
}
const railEl = $('#mode-rail');
const currentIdx = () => Math.max(0, MODES.findIndex((m) => m.key === (localStorage.getItem('theme-choice') || 'dark')));
railEl.addEventListener('click', (e) => {
  const r = railEl.getBoundingClientRect();
  applyMode(MODES[Math.min(2, Math.floor(((e.clientX - r.left) / r.width) * 3))].key);
});
railEl.addEventListener('keydown', (e) => {
  const i = currentIdx();
  const next = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: 2 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  applyMode(MODES[Math.max(0, Math.min(2, next))].key);
});
darkMq.addEventListener('change', () => { if (currentIdx() === 1) applyMode('system', false); });
applyMode(MODES[currentIdx()].key, false);

$('#btn-arch').addEventListener('click', () => $('#arch-dialog').showModal());
$('#arch-close').addEventListener('click', () => $('#arch-dialog').close());

// Minimal, escaping-first markdown renderer for the README (headings, fences, tables, lists, inline).
function mdInline(t) {
  return t.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}
function renderMd(src) {
  const esc = (x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = src.split('\n'); const out = []; let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.startsWith('```')) {
      const buf = []; i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(esc(lines[i++]));
      i++; out.push(`<pre><code>${buf.join('\n')}</code></pre>`);
    } else if (/^#{1,4} /.test(l)) {
      const n = l.match(/^#+/)[0].length + 1; out.push(`<h${n}>${mdInline(esc(l.replace(/^#+ /, '')))}</h${n}>`); i++;
    } else if (l.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => mdInline(esc(c.trim())));
      const body = rows.filter((r) => !/^\|[\s:|-]+\|$/.test(r));
      out.push('<table>' + body.map((r, k) => `<tr>${cells(r).map((c) => (k ? `<td>${c}</td>` : `<th>${c}</th>`)).join('')}</tr>`).join('') + '</table>');
    } else if (/^(\s*[-*] |\d+\. )/.test(l)) {
      const ord = /^\d/.test(l); const items = [];
      while (i < lines.length && /^(\s*[-*] |\d+\. )/.test(lines[i])) items.push(lines[i++].replace(/^(\s*[-*] |\d+\. )/, ''));
      const tag = ord ? 'ol' : 'ul'; out.push(`<${tag}>${items.map((x) => `<li>${mdInline(esc(x))}</li>`).join('')}</${tag}>`);
    } else if (l.trim()) {
      const buf = [];
      while (i < lines.length && lines[i].trim() && !/^(```|#|\||\s*[-*] |\d+\. )/.test(lines[i])) buf.push(lines[i++]);
      if (!buf.length) { buf.push(lines[i++]); }
      out.push(`<p>${mdInline(esc(buf.join(' ')))}</p>`);
    } else i++;
  }
  return out.join('');
}
$('#btn-docs').addEventListener('click', async () => {
  const body = $('#docs-body');
  $('#docs-dialog').showModal();
  if (body.dataset.loaded) return;
  try { body.innerHTML = renderMd((await api('/api/readme')).markdown); body.dataset.loaded = '1'; }
  catch (e) { body.textContent = 'Could not load the README: ' + e.message; }
});
$('#docs-close').addEventListener('click', () => $('#docs-dialog').close());
