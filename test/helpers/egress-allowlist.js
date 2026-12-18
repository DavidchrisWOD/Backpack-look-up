'use strict';

// TEST-SIDE egress allowlist for Backpack Lookup (Revision 2, section 3.3;
// Revision 4, section 1.5).
//
// Phase 0 records what the server sends upstream and checks every request against
// this list. The same list becomes the production runtime allowlist in Phase 1 (BP-3).
// Paths are relative to the fake-upstream prefixes in server-env.js.

const API_PATHS = new Set([
  '/assets',
  '/borrowLend/apy',
  '/borrowLend/markets',
  '/borrowLend/markets/history',
  '/collateral',
  '/depth',
  '/fundingRates',
  '/klines',
  '/market',
  '/markets',
  '/markPrices',
  '/openInterest',
  '/ping',
  '/securities',
  '/status',
  '/stockIndicativeQuote',
  '/stocks/corporateActions',
  '/stockSessions',
  '/market-sessions',
  '/stockHolidays',
  '/market-holidays',
  '/ticker',
  '/tickers',
  '/time',
  '/trades',
  '/trades/history',
  '/wallets'
]);

const DOCS_PREFIXES = ['/docs-help/', '/docs-guide/', '/docs-eu/', '/docs-jp/'];

const FORBIDDEN_HEADERS = ['x-api-key', 'x-signature', 'x-timestamp', 'x-window', 'authorization'];

// Returns null if allowed, otherwise a reason string.
function checkRequest(r) {
  if (r.method !== 'GET') return `non-GET request ${r.method} ${r.path}`;
  for (const h of FORBIDDEN_HEADERS) if (r.headers[h] !== undefined) return `credential header ${h} sent to ${r.path}`;
  if (r.path.startsWith('/api/v1/')) {
    const p = r.path.slice('/api/v1'.length);
    return API_PATHS.has(p) ? null : `API path not in allowlist: ${p}`;
  }
  if (r.path === '/docs-api/') return null;
  if (DOCS_PREFIXES.some((p) => r.path.startsWith(p)) && (/\/llms\.txt$/.test(r.path) || /\.md$/.test(r.path))) return null;
  return `unexpected upstream request ${r.method} ${r.path}`;
}

module.exports = { checkRequest, API_PATHS };
