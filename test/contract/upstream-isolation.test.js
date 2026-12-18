'use strict';

// Proves the harness really isolates the server: startup docs indexing and a real tool
// call are both served by the local fake, through BACKPACK_API_BASE and
// BP_DOCS_SOURCES. No credentials of any kind are sent.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startHarness } = require('../helpers/harness');

const TIME_FIXTURE = 1766040000000;

let h;

before(async () => {
  h = await startHarness({
    routes: [{ method: 'GET', path: '/api/v1/time', reply: () => ({ json: TIME_FIXTURE }) }]
  });
});

after(async () => {
  if (h) await h.close();
});

async function waitFor(predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return predicate();
}

test('startup docs indexing is served by the fake', async () => {
  assert.ok(
    await waitFor(() => h.fake.requests.some((r) => r.method === 'GET' && r.path === '/docs-help/llms.txt')),
    'expected the server to request /docs-help/llms.txt from the fake at startup'
  );
});

test('an API tool call is served by the fake, as a GET without credentials', async () => {
  const res = await h.client.callTool({ name: 'bp_get_time', arguments: {} });
  const req = h.fake.requests.find((r) => r.path === '/api/v1/time');
  assert.ok(req, 'expected GET /api/v1/time at the fake');
  assert.equal(req.method, 'GET');
  for (const header of ['x-api-key', 'x-signature', 'authorization']) {
    assert.equal(req.headers[header], undefined, `${header} must never be sent`);
  }
  assert.notEqual(res.isError, true);
  assert.deepEqual(JSON.parse(res.content[0].text), TIME_FIXTURE);
});
