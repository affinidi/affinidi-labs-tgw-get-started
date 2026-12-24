// Integration test against a running manager (npm start) whose registry and
// mediator have TSP enabled. Opt in with:  TSP_INTEGRATION=1 node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.MANAGER_URL || 'http://127.0.0.1:3100';
const skip = process.env.TSP_INTEGRATION ? false : 'set TSP_INTEGRATION=1 with a running manager';
const post = async (path, body) => (await fetch(BASE + path, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})).json();

test('registry advertises TSP', { skip }, async () => {
  const cfg = await (await fetch(BASE + '/api/config')).json();
  assert.equal(cfg.bridge.state, 'ready');
  assert.ok(cfg.advertised.includes('tsp'));
});

test('TSP query answers', { skip }, async () => {
  const out = await post('/api/trqp', { transport: 'tsp', kind: 'authorization',
    entityId: 'did:web:x.example', authorityId: 'did:web:community-b.example', action: 'issue', resource: 'demo' });
  assert.equal(out.transport, 'tsp');
  assert.equal(typeof out.response?.payload?.authorized, 'boolean', JSON.stringify(out));
});

test('TSP record put, list and delete', { skip }, async () => {
  const rec = { transport: 'tsp', authorityId: 'did:web:community-b.example', entityId: 'did:web:tsp-it.example',
    action: 'issue', resource: 'tsp-it', recordType: 'authorization', authorized: true, mode: 'create' };
  try {
    const put = await post('/api/records/put', rec);
    assert.equal(put.ok, true, JSON.stringify(put));
    const list = await post('/api/records/list', { transport: 'tsp', authorityId: rec.authorityId, entityId: rec.entityId });
    assert.equal(list.ok, true, JSON.stringify(list));
  } finally {
    const del = await post('/api/records/delete', { transport: 'tsp', ...rec });
    assert.equal(del.ok, true, JSON.stringify(del));
  }
});
