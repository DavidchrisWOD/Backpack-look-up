'use strict';

// CHARACTERIZATION: records what every Backpack tool does TODAY, given synthetic
// upstream data. It records which requests go upstream and what text the tool returns.
//
// It does not judge whether today's behaviour is right. It makes any future change
// visible as a snapshot diff (requirement 5). Entries marked [KNOWN-WEAK BASELINE]
// record behaviour that later PRs deliberately change (bp_get_ping in BP-1; upstream
// error flagging in BP-4).
//
// The last tests check every upstream request seen during the run against the
// test-side egress allowlist (requirements 2 and 3).

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { startHarness } = require('../helpers/harness');
const { listAllTools } = require('../helpers/mcp-client');
const { matchSnapshot } = require('../helpers/snapshot');
const { normalise } = require('../helpers/normalise');
const { checkRequest } = require('../helpers/egress-allowlist');
const { allRoutes } = require('../fixtures/backpack/routes');
const fx = require('../fixtures/backpack/synthetic');

const SNAP_DIR = path.join(__dirname, '__snapshots__');

// [case id, tool, arguments, or (fakeUrl) => arguments]
const CASES = [
  ['markets', 'bp_get_markets', {}],
  ['markets-perp', 'bp_get_markets', { marketType: ['PERP'] }],
  ['market', 'bp_get_market', { symbol: 'SOL_USDC' }],
  ['market-unknown-400-json', 'bp_get_market', { symbol: 'NOPE_USDC' }],
  ['ticker-all', 'bp_get_ticker', {}],
  ['ticker-one', 'bp_get_ticker', { symbol: 'SOL_USDC', interval: '1d' }],
  ['ticker-spot-only', 'bp_get_ticker', { marketType: ['SPOT'] }],
  ['klines-iso', 'bp_get_klines', { symbol: 'SOL_USDC', interval: '1h', startTime: '2026-12-01T00:00:00Z', endTime: '2026-12-01T06:00:00Z' }],
  ['klines-seconds-mark', 'bp_get_klines', { symbol: 'SOL_USDC_PERP', interval: '1m', startTime: fx.T0_S, endTime: fx.T0_S + 3600, priceType: 'Mark' }],
  ['klines-invalid-time', 'bp_get_klines', { symbol: 'SOL_USDC', interval: '1h', startTime: 'yesterday-ish' }],
  ['mark-prices-all', 'bp_get_mark_prices', {}],
  ['mark-prices-symbol', 'bp_get_mark_prices', { symbol: 'SOL_USDC_PERP' }],
  ['mark-prices-type', 'bp_get_mark_prices', { marketType: 'PERP' }],
  ['depth', 'bp_get_depth', { symbol: 'SOL_USDC' }],
  ['depth-limit', 'bp_get_depth', { symbol: 'SOL_USDC', limit: '5' }],
  ['recent-trades', 'bp_get_recent_trades', { symbol: 'SOL_USDC', limit: 5 }],
  ['historical-trades', 'bp_get_historical_trades', { symbol: 'SOL_USDC', limit: 5, offset: 10 }],
  ['funding-rates', 'bp_get_funding_rates', { symbol: 'SOL_USDC_PERP', limit: 10, offset: 0 }],
  ['system-status', 'bp_get_system_status', {}],
  ['securities', 'bp_get_securities', {}],
  ['market-sessions-fallback', 'bp_get_market_sessions', {}],
  ['market-holidays', 'bp_get_market_holidays', {}],
  ['assets', 'bp_get_assets', {}],
  ['collateral', 'bp_get_collateral', {}],
  ['borrow-lend-markets', 'bp_get_borrow_lend_markets', {}],
  ['borrow-lend-history', 'bp_get_borrow_lend_markets_history', {}],
  ['borrow-lend-history-filtered', 'bp_get_borrow_lend_markets_history', { symbol: 'USDC', interval: '1w' }],
  ['borrow-lend-apy', 'bp_get_borrow_lend_apy', {}],
  ['borrow-lend-apy-tier', 'bp_get_borrow_lend_apy', { tierId: 6 }],
  ['open-interest-all', 'bp_get_open_interest', {}],
  ['open-interest-symbol', 'bp_get_open_interest', { symbol: 'SOL_USDC_PERP' }],
  ['open-interest-type', 'bp_get_open_interest', { marketType: ['PERP'] }],
  ['ping-known-weak-baseline', 'bp_get_ping', {}],
  ['time', 'bp_get_time', {}],
  ['wallets', 'bp_get_wallets', {}],
  ['stock-quote', 'bp_get_stock_indicative_quote', { symbol: 'AAPL', side: 'Bid', quantity: '1' }],
  ['corporate-actions', 'bp_get_stock_corporate_actions', {}],
  ['corporate-actions-symbol', 'bp_get_stock_corporate_actions', { symbol: 'MU.US' }],

  // Documentation (synthetic sites; the "eu" source is deliberately unavailable)
  ['docs-list', 'bp_list_docs', {}],
  ['docs-list-help', 'bp_list_docs', { source: 'help' }],
  ['docs-search', 'bp_search_docs', { query: 'withdrawal fee' }],
  ['docs-search-jp', 'bp_search_docs', { query: '出金 手数料', source: ['jp'] }],
  ['docs-grep', 'bp_grep_docs', { text: 'maintenance requirement' }],
  ['docs-grep-regex-chars', 'bp_grep_docs', { text: 'fee (per network)?' }],
  ['docs-read', 'bp_read_doc', (fake) => ({ url: `${fake}/docs-help/withdrawals` })],
  ['docs-read-find', 'bp_read_doc', (fake) => ({ url: `${fake}/docs-guide/perpetuals/liquidation`, find: 'liquidation fee' })],
  ['docs-read-unknown', 'bp_read_doc', { url: 'https://support.backpack.exchange/no-such-page' }]
];

let h;
let tools;
const results = {};

before(async () => {
  h = await startHarness({ routes: allRoutes(), extraEnv: { BP_DOCS_WAIT_MS: '15000' } });
  tools = await listAllTools(h.client);
});

after(async () => {
  if (h) await h.close();
});

function describeRequest(r) {
  const out = { method: r.method, path: r.path };
  if (Object.keys(r.query).length) out.query = r.query;
  return out;
}

function describeResult(res) {
  const content = (res.content || []).map((c) => {
    if (c.type !== 'text') return { type: c.type };
    try {
      return { type: 'text', json: JSON.parse(c.text) };
    } catch {
      return { type: 'text', text: c.text };
    }
  });
  return { isError: res.isError === true, content };
}

// Docs responses include load-time fields (built_at, ages) that vary between runs.
function stripVolatile(value) {
  if (Array.isArray(value)) return value.map(stripVolatile);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (/(_at|_ms_ago|_age|age_seconds|age_minutes|loaded_in_ms|duration_ms|next_refresh.*)$/i.test(k)) out[k] = '<VOLATILE>';
      else out[k] = stripVolatile(v);
    }
    return out;
  }
  return value;
}

test('every registered tool has at least one characterization case', () => {
  const covered = new Set(CASES.map((c) => c[1]));
  const missing = tools.map((t) => t.name).filter((n) => !covered.has(n));
  assert.deepEqual(missing, [], `Tools without a characterization case: ${missing.join(', ')}`);
});

for (const [id, tool, argsOrFn] of CASES) {
  test(`characterize ${id} (${tool})`, async () => {
    const args = typeof argsOrFn === 'function' ? argsOrFn(h.fake.url) : argsOrFn;
    const isDocs = tool.endsWith('_docs') || tool === 'bp_read_doc';
    const before = h.fake.requests.length;
    let outcome;
    try {
      outcome = describeResult(await h.client.callTool({ name: tool, arguments: args }));
    } catch (err) {
      outcome = { protocolError: String(err.message) };
    }
    // Docs tools read the in-memory index (built at startup), so their upstream traffic
    // is not attributable to the call; it is still checked by the egress test below.
    const requests = isDocs ? '<docs index: see egress test>' : h.fake.requests.slice(before).filter((r) => r.path.startsWith('/api/v1/')).map(describeRequest);
    results[id] = normalise({ tool, args, requests, outcome: isDocs ? stripVolatile(outcome) : outcome }, h.fake.url);
  });
}

test('[KNOWN-WEAK BASELINE, changes in BP-1] bp_get_ping fails on the plain-text "pong"', () => {
  const o = results['ping-known-weak-baseline'].outcome;
  assert.equal(o.isError, true);
  assert.match(o.content[0].text, /unexpected data: pong/);
});

test('[KNOWN-WEAK BASELINE, changes in BP-4] an upstream 400 with a JSON body is returned as a normal result', () => {
  const o = results['market-unknown-400-json'].outcome;
  assert.equal(o.isError, false);
  assert.equal(o.content[0].json.message, 'Market not found');
});

test('recorded behaviour matches the snapshot', () => {
  matchSnapshot('backpack-tools', results, { dir: SNAP_DIR });
});

test('every upstream request during the run is on the egress allowlist', () => {
  const violations = h.fake.requests.map((r) => checkRequest(r)).filter(Boolean);
  assert.deepEqual(violations, [], `Requests outside the allowlist:\n${violations.join('\n')}`);
});
