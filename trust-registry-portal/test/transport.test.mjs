import test from 'node:test';
import assert from 'node:assert/strict';
import { parseServices, selectTransport, discover, didWebUrl } from '../transports.mjs';

const doc = (...types) => ({ service: types.map((type, i) => ({ id: `#s${i}`, type, serviceEndpoint: 'x' })) });
const all = new Set(['https', 'didcomm', 'tsp']);

test('parseServices maps service types to transports', () => {
  const s = parseServices(doc('TRQPRest', 'DIDCommMessaging', 'TSPTransport', 'TrustRegistry'));
  assert.deepEqual([...s].sort(), ['didcomm', 'https', 'tsp']);
  assert.equal(parseServices({}).size, 0);
});

test('didWebUrl resolves well-known and path forms', () => {
  assert.equal(didWebUrl('did:web:example.com'), 'https://example.com/.well-known/did.json');
  assert.equal(didWebUrl('did:web:example.com:a:b'), 'https://example.com/a/b/did.json');
  assert.equal(didWebUrl('did:key:z6Mk'), null);
});

test('preferred transport wins when advertised', () => {
  assert.deepEqual(selectTransport({ preferred: 'tsp', advertised: all }), { transport: 'tsp', fellBackFrom: null });
});

test('falls back to the next advertised transport', () => {
  const adv = new Set(['https', 'didcomm']);
  assert.deepEqual(selectTransport({ preferred: 'tsp', advertised: adv }), { transport: 'didcomm', fellBackFrom: 'tsp' });
  assert.deepEqual(selectTransport({ preferred: 'tsp', advertised: new Set(['https']) }), { transport: 'https', fellBackFrom: 'tsp' });
});

test('writes never fall back to HTTPS', () => {
  assert.equal(selectTransport({ preferred: 'https', advertised: all, needsSigning: true }).transport, 'didcomm');
  assert.throws(() => selectTransport({ preferred: 'tsp', advertised: new Set(['https']), needsSigning: true }), /no transport/);
});

test('unknown advertisement filters nothing', () => {
  assert.equal(selectTransport({ preferred: 'tsp', advertised: null }).transport, 'tsp');
});

test('discover reads the DID document and degrades to null', async () => {
  const ok = async () => ({ ok: true, json: async () => doc('TSPTransport') });
  assert.deepEqual([...(await discover('did:web:r.example', ok))], ['tsp']);
  const bad = async () => { throw new Error('down'); };
  assert.equal(await discover('did:web:r.example', bad), null);
});
