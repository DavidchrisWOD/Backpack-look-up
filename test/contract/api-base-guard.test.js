'use strict';

// Negative and boundary tests for Backpack's BACKPACK_API_BASE startup guard in server.js.
// Plain http: is permitted ONLY for loopback test hosts (127.0.0.1, localhost, [::1]);
// non-loopback http: URLs, non-http(s) schemes, and malformed URLs must fail fast before listening.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startFakeUpstream } = require('../helpers/fake-upstream');
const { startServer } = require('../helpers/start-server');
const { serverEnv } = require('../helpers/server-env');

const REJECTED_CASES = [
  {
    label: 'non-loopback http host (production hostname over plaintext http)',
    value: 'http://api.backpack.exchange/api/v1',
    expected: /BACKPACK_API_BASE may use http: only for a loopback test server/
  },
  {
    label: 'lookalike subdomain starting with 127.0.0.1',
    value: 'http://127.0.0.1.evil.example/api/v1',
    expected: /BACKPACK_API_BASE may use http: only for a loopback test server/
  },
  {
    label: 'wildcard bind address 0.0.0.0 over http',
    value: 'http://0.0.0.0:3000/api/v1',
    expected: /BACKPACK_API_BASE may use http: only for a loopback test server/
  },
  {
    label: 'link-local metadata IP over http',
    value: 'http://169.254.169.254/latest/meta-data',
    expected: /BACKPACK_API_BASE may use http: only for a loopback test server/
  },
  {
    label: 'ftp protocol scheme',
    value: 'ftp://api.backpack.exchange/api/v1',
    expected: /BACKPACK_API_BASE must be an http\(s\) URL/
  },
  {
    label: 'file protocol scheme',
    value: 'file:///etc/passwd',
    expected: /BACKPACK_API_BASE must be an http\(s\) URL/
  },
  {
    label: 'malformed URL',
    value: 'not-a-valid-url',
    expected: /Invalid URL/
  }
];

for (const { label, value, expected } of REJECTED_CASES) {
  test(`rejects invalid BACKPACK_API_BASE: ${label}`, async () => {
    const fake = await startFakeUpstream();
    try {
      const env = { ...serverEnv(fake.url), BACKPACK_API_BASE: value };
      let caught;
      try {
        await startServer(env);
      } catch (err) {
        caught = err;
      }
      assert.ok(caught, `expected server startup to fail for ${value}`);
      assert.match(caught.message, /server exited early/);
      assert.match(caught.message, expected);
      assert.equal(fake.requests.length, 0, 'server must fail before sending any upstream request');
    } finally {
      await fake.close();
    }
  });
}
