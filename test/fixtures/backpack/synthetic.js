'use strict';

// SYNTHETIC FIXTURES. Public-market-shaped data only; no account data exists for
// Backpack Lookup.
//
// Shapes follow Backpack's public REST API. Numbers are invented, round values.
// Times are fixed in the past (from 2026-12-01T00:00:00Z) so snapshots stay stable.
// The documentation text is written for these tests (not copied from Backpack's
// sites).

const T0 = Date.parse('2026-12-01T00:00:00Z');
const T0_S = T0 / 1000;

const markets = [
  { symbol: 'SOL_USDC', baseSymbol: 'SOL', quoteSymbol: 'USDC', marketType: 'SPOT', orderBookState: 'Open', filters: { price: { tickSize: '0.01' }, quantity: { stepSize: '0.01', minQuantity: '0.01' } } },
  { symbol: 'SOL_USDC_PERP', baseSymbol: 'SOL', quoteSymbol: 'USDC', marketType: 'PERP', orderBookState: 'Open', filters: { price: { tickSize: '0.01' }, quantity: { stepSize: '0.01', minQuantity: '0.01' } } }
];

const ticker = { symbol: 'SOL_USDC', firstPrice: '148.00', lastPrice: '150.20', priceChange: '2.20', priceChangePercent: '0.0149', high: '151.00', low: '147.50', volume: '120000', quoteVolume: '18000000', trades: '50000' };

// Keyed by path after /api/v1. A value is a body sent as JSON; { __reply: {...} } for a
// raw reply (status, headers, body); or a function (req) => reply.
const api = {
  '/markets': (req) => ({ json: req.query.marketType ? markets.filter((m) => [].concat(req.query.marketType).includes(m.marketType)) : markets }),
  '/market': (req) => {
    const m = markets.find((x) => x.symbol === req.query.symbol);
    return m ? { json: m } : { status: 400, json: { code: 'INVALID_CLIENT_REQUEST', message: 'Market not found' } };
  },
  '/ticker': { ...ticker },
  '/tickers': [ticker, { ...ticker, symbol: 'SOL_USDC_PERP', lastPrice: '150.25' }],
  '/klines': [{ start: '2026-12-01 00:00:00', end: '2026-12-01 01:00:00', open: '150.00', high: '150.80', low: '149.60', close: '150.20', volume: '5000', quoteVolume: '751000', trades: '1200' }],
  '/markPrices': [{ symbol: 'SOL_USDC_PERP', markPrice: '150.25', indexPrice: '150.21', fundingRate: '0.0000125', nextFundingTimestamp: T0 + 3600000 }],
  '/depth': { asks: [['150.30', '10.5']], bids: [['150.20', '12.0']], lastUpdateId: '1000', timestamp: T0 },
  '/trades': [{ id: 1, price: '150.20', quantity: '1.5', quoteQuantity: '225.30', timestamp: T0, isBuyerMaker: false }],
  '/trades/history': [{ id: 0, price: '149.90', quantity: '0.5', quoteQuantity: '74.95', timestamp: T0 - 60000, isBuyerMaker: true }],
  '/fundingRates': [{ symbol: 'SOL_USDC_PERP', intervalEndTimestamp: '2026-12-01T01:00:00', fundingRate: '0.0000125' }],
  '/status': { status: 'Ok', message: null },
  '/securities': [{ symbol: 'AAPL.US', name: 'Synthetic Apple share token', sessions: ['Regular'], tradable: true }],
  // The documented new path fails with a non-JSON 404 here, so the server falls back to
  // the old path. This exercises fetchJsonFirst().
  '/stockSessions': { __reply: { status: 404, headers: { 'content-type': 'text/plain' }, body: 'Not Found' } },
  '/market-sessions': [{ name: 'Regular', open: '14:30', close: '21:00', timezone: 'UTC' }],
  '/stockHolidays': [{ date: '2026-12-25', name: 'Christmas Day', closed: true }],
  '/assets': [{ symbol: 'SOL', tokens: [{ blockchain: 'Solana', depositEnabled: true, withdrawEnabled: true, minimumWithdrawal: '0.01', withdrawalFee: '0.001' }] }],
  '/collateral': [{ symbol: 'SOL', imfFunction: { type: 'sqrt', base: '0.02', factor: '0.0001' }, haircutFunction: { weight: '0.9' } }],
  '/borrowLend/markets': [{ symbol: 'USDC', borrowInterestRate: '0.08', lendInterestRate: '0.05', utilization: '0.62' }],
  '/borrowLend/markets/history': [{ symbol: 'USDC', borrowInterestRate: '0.08', lendInterestRate: '0.05', timestamp: '2026-12-01T00:00:00' }],
  '/borrowLend/apy': [{ symbol: 'USDC', borrowApy: '0.083', lendApy: '0.051', stakingRate: '0.04', dilutionFactor: '1' }],
  '/openInterest': [{ symbol: 'SOL_USDC_PERP', openInterest: '82000', timestamp: T0 }],
  // Backpack's /ping answers with plain text. Today's server fails on it (BP-1 fixes this).
  '/ping': { __reply: { status: 200, headers: { 'content-type': 'text/plain' }, body: 'pong' } },
  '/time': T0,
  '/wallets': [{ blockchain: 'Solana', depositEnabled: true, withdrawEnabled: true }],
  '/stockIndicativeQuote': { symbol: 'AAPL.US', side: 'Bid', quantity: '1', price: '230.10', estimate: true },
  '/stocks/corporateActions': [{ symbol: 'MU.US', type: 'split', ratio: '2:1', effectiveDate: '2026-12-10', steps: ['Trading paused', 'Balances adjusted'] }]
};

// Documentation sites (synthetic text). `origin` is the fake's own origin, because
// GitBook llms.txt links must point at the same host as the llms.txt itself.
function gitbookLlms(origin, prefix, pages) {
  const lines = ['# Synthetic help centre', ''];
  for (const [slug, title, desc] of pages) lines.push(`- [${title}](${origin}${prefix}/${slug}): ${desc}`);
  return lines.join('\n') + '\n';
}

const docsSites = {
  '/docs-help': {
    pages: [
      ['withdrawals', 'Withdrawals', 'How withdrawals work'],
      ['account/verification', 'Account verification', 'Identity verification levels']
    ],
    text: {
      withdrawals: '# Withdrawals\n\nSynthetic test page. A withdrawal fee applies per network. Withdrawals need a verified account.',
      'account/verification': '# Account verification\n\nSynthetic test page. Verification levels set the daily withdrawal limit.'
    }
  },
  '/docs-guide': {
    pages: [['perpetuals/liquidation', 'Liquidation', 'How liquidation works']],
    text: { 'perpetuals/liquidation': '# Liquidation\n\nSynthetic test page. A liquidation fee is charged when margin falls below the maintenance requirement.' }
  },
  '/docs-jp': {
    pages: [['withdrawals', '出金', '出金について']],
    text: { withdrawals: '# 出金\n\n合成テストページ。出金手数料はネットワークごとに異なります。' }
  }
  // '/docs-eu' is deliberately absent: that source fails (404), to record partial coverage.
};

const redocHtml = [
  '<!DOCTYPE html><html><head><title>Synthetic API reference</title><style>.x{}</style></head><body>',
  '<div id="tag/Markets"><h1>Markets</h1><p>Public market data endpoints.</p></div>',
  '<div id="tag/Markets/operation/get_markets"><h2>Get markets.</h2><p>Retrieves all the markets that are supported by the exchange.</p>',
  '<h5>query Parameters</h5><p>marketType: filter by market type.</p>',
  '<h3>Responses</h3><p>200 Success.</p></div>',
  '<div id="tag/System/operation/get_ping"><h2>Ping.</h2><p>Returns pong.</p></div>',
  '</body></html>'
].join('\n');

module.exports = { T0, T0_S, api, docsSites, gitbookLlms, redocHtml };
