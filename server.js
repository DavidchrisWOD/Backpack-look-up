'use strict';

/**
 * Backpack Lookup - remote (HTTP-hosted) MCP server.
 * Public market data ONLY. Backpack Exchange requires a signed,
 * per-account API key for any account/balance/order/position data,
 * so unlike Pacifica there is no "look up any customer's wallet"
 * capability here - this server sticks to what's genuinely public.
 *
 * Tools:
 *  - bp_get_markets          all markets, symbols, filters, market type
 *  - bp_get_ticker           24h ticker stats for one symbol or all
 *  - bp_get_klines           candles - priceType Last/Index/Mark, so this
 *                            single tool covers both chart price AND mark
 *                            price (Pacifica needed two separate tools)
 *  - bp_get_mark_prices      current mark price, index price, funding rate
 *  - bp_get_depth            order book depth for a symbol
 *  - bp_get_recent_trades    most recent public trades for a symbol
 *  - bp_get_historical_trades  paginated historical public trades
 *  - bp_get_funding_rates    funding rate history for a perp symbol
 *  - bp_get_system_status    exchange system status
 *  - bp_get_securities       Backpack Securities: tradable tokenized stocks, sessions, constraints
 *  - bp_get_market_sessions  stock market session hours (stocks trade on a schedule, unlike crypto)
 *  - bp_get_market_holidays  stock market closures / shortened-hours days
 *  - bp_get_assets                     supported assets, deposit/withdraw details
 *  - bp_get_collateral                 collateral weight/haircut per asset
 *  - bp_get_borrow_lend_markets        lending market rates/utilization
 *  - bp_get_borrow_lend_markets_history historical lending rates
 *  - bp_get_market                     single-symbol market detail
 *  - bp_get_open_interest              open interest per market
 *  - bp_get_ping                       raw API connectivity check
 *  - bp_get_time                       server time (for clock-drift/signature troubleshooting)
 *  - bp_get_wallets                    supported deposit/withdrawal chains
 *
 * Read-only. Only calls Backpack's public REST API. No API keys,
 * no signing, nothing account-specific or sensitive.
 */

const express = require('express');
const https = require('https');
const { z } = require('zod');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');

const BASE_URL = 'https://api.backpack.exchange/api/v1';

function fetchJson(path) {
  return new Promise((resolve, reject) => {
    https
      .get(BASE_URL + path, { headers: { Accept: 'application/json' } }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(new Error('Backpack API returned unexpected data: ' + data.slice(0, 300)));
          }
        });
      })
      .on('error', reject);
  });
}

// Backpack's kline endpoint wants UTC seconds (not ms). Accepts a plain
// integer (assumed to already be seconds) or an ISO-8601 string like
// "2026-08-12T12:30:00Z", which gets converted to seconds.
function parseTimeToSeconds(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'number') return Math.trunc(value);
  const trimmed = String(value).trim();
  if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10);
  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) {
    throw new Error(`Could not parse time value "${value}". Use a UTC-seconds epoch or an ISO-8601 string (e.g. "2026-08-12T12:30:00Z").`);
  }
  return Math.trunc(parsedMs / 1000);
}

const KLINE_INTERVALS = ['1s', '1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1month'];

function buildServer() {
  const server = new McpServer({ name: 'backpack-lookup', version: '1.0.0' });

  server.registerTool(
    'bp_get_markets',
    {
      title: 'Get Backpack markets',
      description:
        'List all markets supported by Backpack Exchange (spot, perp, and other types), with symbols, base/quote assets, and trading filters (tick size, min/max quantity, etc). Use this to confirm a symbol exists or check its trading rules.',
      inputSchema: {
        marketType: z
          .array(z.enum(['SPOT', 'PERP', 'IPERP', 'DATED', 'PREDICTION', 'RFQ']))
          .optional()
          .describe('Filter by market type(s). Defaults to spot and perp if omitted.')
      }
    },
    async ({ marketType }) => {
      try {
        let path = '/markets';
        if (marketType && marketType.length) {
          path += '?' + marketType.map((t) => `marketType=${encodeURIComponent(t)}`).join('&');
        }
        const data = await fetchJson(path);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_ticker',
    {
      title: 'Get Backpack ticker',
      description:
        'Get 24h ticker stats (last price, high, low, volume, price change) for a single market symbol, or for every market if no symbol is given.',
      inputSchema: {
        symbol: z.string().optional().describe('Market symbol, e.g. SOL_USDC. Omit to get tickers for every market.')
      }
    },
    async ({ symbol }) => {
      try {
        const path = symbol ? `/ticker?symbol=${encodeURIComponent(symbol)}` : '/tickers';
        const data = await fetchJson(path);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_klines',
    {
      title: 'Get Backpack candles (klines)',
      description:
        'Get historical candles for a market and time window. priceType controls what the candle is built from: "Last" (traded price, the chart customers see), "Mark" (mark price - what actually triggers liquidations/SL/TP, use this to verify a liquidation or stop order independently), or "Index". Times are UTC seconds or an ISO-8601 string.',
      inputSchema: {
        symbol: z.string().describe('Market symbol, e.g. SOL_USDC_PERP'),
        interval: z.enum(KLINE_INTERVALS).describe('Candle interval. Use 1m or 1s for precise trigger-time investigation.'),
        startTime: z.union([z.number(), z.string()]).describe('Start of window: UTC seconds epoch or ISO-8601 string'),
        endTime: z.union([z.number(), z.string()]).optional().describe('End of window: UTC seconds epoch or ISO-8601 string (defaults to now)'),
        priceType: z.enum(['Last', 'Index', 'Mark']).optional().describe('Defaults to Last (traded price). Use Mark to check liquidation/SL trigger price.')
      }
    },
    async ({ symbol, interval, startTime, endTime, priceType }) => {
      try {
        const startSec = parseTimeToSeconds(startTime);
        const endSec = parseTimeToSeconds(endTime);
        let path = `/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&startTime=${startSec}`;
        if (endSec !== undefined) path += `&endTime=${endSec}`;
        if (priceType) path += `&priceType=${encodeURIComponent(priceType)}`;
        const data = await fetchJson(path);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_mark_prices',
    {
      title: 'Get Backpack mark prices',
      description:
        'Get current mark price, index price, and funding rate for futures/perp markets (or one specific symbol). This is the live snapshot; use bp_get_klines with priceType=Mark for historical mark price at a specific past time.',
      inputSchema: {
        symbol: z.string().optional().describe('Market symbol. Omit to get all.'),
        marketType: z.enum(['SPOT', 'PERP', 'IPERP', 'DATED', 'PREDICTION', 'RFQ']).optional().describe('Defaults to PERP.')
      }
    },
    async ({ symbol, marketType }) => {
      try {
        const params = [];
        if (symbol) params.push(`symbol=${encodeURIComponent(symbol)}`);
        if (marketType) params.push(`marketType=${encodeURIComponent(marketType)}`);
        const path = '/markPrices' + (params.length ? '?' + params.join('&') : '');
        const data = await fetchJson(path);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_depth',
    {
      title: 'Get Backpack order book depth',
      description:
        'Get the current order book (bids/asks) for a market symbol. Useful for checking liquidity/slippage questions - e.g. whether a thin book explains a worse-than-expected fill price.',
      inputSchema: {
        symbol: z.string().describe('Market symbol, e.g. SOL_USDC'),
        limit: z.enum(['5', '10', '20', '50', '100', '500', '1000']).optional().describe('Price levels per side. Defaults to a large window if omitted.')
      }
    },
    async ({ symbol, limit }) => {
      try {
        let path = `/depth?symbol=${encodeURIComponent(symbol)}`;
        if (limit) path += `&limit=${limit}`;
        const data = await fetchJson(path);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_recent_trades',
    {
      title: 'Get Backpack recent public trades',
      description:
        'Get the most recent public trades for a market symbol (not account-specific - this is the venue-wide trade tape). Max 1000 trades; use bp_get_historical_trades to page further back.',
      inputSchema: {
        symbol: z.string().describe('Market symbol to query trades for.'),
        limit: z.number().int().min(1).max(1000).optional().describe('Number of trades to return (default 100, max 1000).')
      }
    },
    async ({ symbol, limit }) => {
      try {
        let path = `/trades?symbol=${encodeURIComponent(symbol)}`;
        if (limit) path += `&limit=${limit}`;
        const data = await fetchJson(path);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_historical_trades',
    {
      title: 'Get Backpack historical public trades',
      description:
        'Get paginated historical public trades for a market symbol (not account-specific). offset + limit must not exceed 10000.',
      inputSchema: {
        symbol: z.string().describe('Market symbol to query trades for.'),
        limit: z.number().int().min(1).max(1000).optional().describe('Number of trades to return (default 100, max 1000).'),
        offset: z.number().int().min(0).optional().describe('Pagination offset (default 0).')
      }
    },
    async ({ symbol, limit, offset }) => {
      try {
        let path = `/trades/history?symbol=${encodeURIComponent(symbol)}`;
        if (limit) path += `&limit=${limit}`;
        if (offset) path += `&offset=${offset}`;
        const data = await fetchJson(path);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_funding_rates',
    {
      title: 'Get Backpack funding rate history',
      description: 'Get historical funding interval rates for a perp market symbol.',
      inputSchema: {
        symbol: z.string().describe('Market symbol to query.'),
        limit: z.number().int().min(1).max(10000).optional().describe('Number to return (default 100, max 10000).'),
        offset: z.number().int().min(0).optional().describe('Pagination offset (default 0).')
      }
    },
    async ({ symbol, limit, offset }) => {
      try {
        let path = `/fundingRates?symbol=${encodeURIComponent(symbol)}`;
        if (limit) path += `&limit=${limit}`;
        if (offset) path += `&offset=${offset}`;
        const data = await fetchJson(path);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_system_status',
    {
      title: 'Get Backpack system status',
      description: 'Check whether the Backpack Exchange system is currently operating normally. Useful first check for "is the exchange down" tickets.',
      inputSchema: {}
    },
    async () => {
      try {
        const data = await fetchJson('/status');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_securities',
    {
      title: 'Get Backpack tradable securities',
      description:
        'List tradable securities on Backpack Securities (tokenized stocks, e.g. AAPL, MSFT, SPY) - which market sessions each trades in, and quantity constraints per session. Stock RFQ symbols have the form <SECURITY>_USDC_RFQ (e.g. AAPL.US_USDC_RFQ) and are NOT returned by bp_get_markets; some listed stocks additionally have a spot order-book market (rwaMarketType STOCK in bp_get_markets) that trades outside RFQ market-session hours.',
      inputSchema: {}
    },
    async () => {
      try {
        const data = await fetchJson('/securities');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_market_sessions',
    {
      title: 'Get Backpack stock market sessions',
      description:
        'List market session definitions (name, start/end time, timezone, weekdays) that Backpack Securities (tokenized stocks) trade in. Use bp_get_securities to see which sessions a specific security trades in. Useful for "why can\'t I trade this stock right now" tickets - unlike crypto markets, stocks only trade during defined session hours.',
      inputSchema: {}
    },
    async () => {
      try {
        const data = await fetchJson('/market-sessions');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_market_holidays',
    {
      title: 'Get Backpack stock market holidays',
      description:
        'List market closures and shortened-hours days for Backpack Securities (tokenized stocks). A holiday with no start/end time is a full-day closure; otherwise the market is closed between the given start and end time (local to the timezone) on that date. Check this before telling a customer a stock order "should have" filled.',
      inputSchema: {}
    },
    async () => {
      try {
        const data = await fetchJson('/market-holidays');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_assets',
    {
      title: 'Get Backpack supported assets',
      description:
        'List all assets supported by Backpack Exchange, including deposit/withdrawal details (supported networks, minimums, fees). Use for "is X asset supported" and deposit/withdrawal questions.',
      inputSchema: {}
    },
    async () => {
      try {
        const data = await fetchJson('/assets');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_collateral',
    {
      title: 'Get Backpack collateral weights',
      description:
        'Get collateral weight/haircut information per asset, used for cross-collateral margin calculations. Relevant for margin/liquidation disputes involving non-USDC collateral.',
      inputSchema: {}
    },
    async () => {
      try {
        const data = await fetchJson('/collateral');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_borrow_lend_markets',
    {
      title: 'Get Backpack borrow/lend markets',
      description: 'List Backpack\'s borrow/lend markets with current rates and utilization.',
      inputSchema: {}
    },
    async () => {
      try {
        const data = await fetchJson('/borrowLend/markets');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_borrow_lend_markets_history',
    {
      title: 'Get Backpack borrow/lend market rate history',
      description: 'Get historical borrow/lend rates for Backpack\'s lending markets.',
      inputSchema: {
        symbol: z.string().optional().describe('Asset/market symbol to filter by. Omit for all.'),
        interval: z.string().optional().describe('Time interval for the history, e.g. 1d.')
      }
    },
    async ({ symbol, interval }) => {
      try {
        const params = [];
        if (symbol) params.push(`symbol=${encodeURIComponent(symbol)}`);
        if (interval) params.push(`interval=${encodeURIComponent(interval)}`);
        const path = '/borrowLend/markets/history' + (params.length ? '?' + params.join('&') : '');
        const data = await fetchJson(path);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_market',
    {
      title: 'Get Backpack single market detail',
      description: 'Get full detail for one specific market by symbol (faster/more targeted than bp_get_markets when you already know the symbol).',
      inputSchema: {
        symbol: z.string().describe('Market symbol, e.g. SOL_USDC')
      }
    },
    async ({ symbol }) => {
      try {
        const data = await fetchJson(`/market?symbol=${encodeURIComponent(symbol)}`);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_open_interest',
    {
      title: 'Get Backpack open interest',
      description: 'Get current open interest for a market symbol, or all markets if omitted. Useful for gauging market conditions and position crowding.',
      inputSchema: {
        symbol: z.string().optional().describe('Market symbol. Omit for all.')
      }
    },
    async ({ symbol }) => {
      try {
        const path = '/openInterest' + (symbol ? `?symbol=${encodeURIComponent(symbol)}` : '');
        const data = await fetchJson(path);
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_ping',
    {
      title: 'Ping Backpack API',
      description: 'Basic raw connectivity check to the Backpack API (distinct from bp_get_system_status, which reflects trading-engine status).',
      inputSchema: {}
    },
    async () => {
      try {
        const data = await fetchJson('/ping');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_time',
    {
      title: 'Get Backpack server time',
      description:
        'Get Backpack\'s current server time. Use this to independently check for clock drift when troubleshooting "invalid signature" API issues - a customer\'s local timestamp being outside the signing window is one of the most common causes.',
      inputSchema: {}
    },
    async () => {
      try {
        const data = await fetchJson('/time');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  server.registerTool(
    'bp_get_wallets',
    {
      title: 'Get Backpack supported wallets/chains',
      description: 'Get information on supported deposit/withdrawal blockchain networks.',
      inputSchema: {}
    },
    async () => {
      try {
        const data = await fetchJson('/wallets');
        return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
      } catch (err) {
        return { content: [{ type: 'text', text: 'Error: ' + err.message }], isError: true };
      }
    }
  );

  return server;
}

const app = express();
app.use(express.json());

app.post('/mcp', async (req, res) => {
  try {
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP request error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null
      });
    }
  }
});

app.get('/mcp', (req, res) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed. This server only supports POST for stateless requests.' },
    id: null
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Backpack lookup MCP server listening on port ${PORT}`);
});
