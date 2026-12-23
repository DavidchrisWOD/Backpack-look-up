'use strict';

// Fake-upstream routes serving the synthetic Backpack fixtures. The paths match
// test/helpers/server-env.js:
//   /api/v1/*                     Backpack public REST API (GET)
//   /docs-help, /docs-guide, /docs-jp   GitBook-style sites (llms.txt + .md pages)
//   /docs-eu                      absent on purpose (source failure)
//   /docs-api/                    Redoc-style API reference page

const fx = require('./synthetic');

function apiRoute() {
  return {
    method: 'GET',
    path: /^\/api\/v1\//,
    reply: (req) => {
      const p = req.path.slice('/api/v1'.length);
      if (!Object.prototype.hasOwnProperty.call(fx.api, p)) return { json: [] };
      const v = fx.api[p];
      if (typeof v === 'function') return v(req);
      if (v && typeof v === 'object' && v.__reply) return v.__reply;
      return { json: v };
    }
  };
}

function docsRoutes() {
  const routes = [];
  for (const [prefix, site] of Object.entries(fx.docsSites)) {
    routes.push({
      method: 'GET',
      path: `${prefix}/llms.txt`,
      reply: (req) => ({ headers: { 'content-type': 'text/plain' }, body: fx.gitbookLlms(`http://${req.headers.host}`, prefix, site.pages) })
    });
    routes.push({
      method: 'GET',
      path: new RegExp(`^${prefix}/.+\\.md$`),
      reply: (req) => {
        const slug = req.path.slice(prefix.length + 1).replace(/\.md$/, '');
        const text = site.text[slug];
        return text ? { headers: { 'content-type': 'text/markdown; charset=utf-8' }, body: text } : { status: 404, body: 'not found' };
      }
    });
  }
  routes.push({ method: 'GET', path: '/docs-api/', reply: () => ({ headers: { 'content-type': 'text/html' }, body: fx.redocHtml }) });
  return routes;
}

function allRoutes() {
  return [apiRoute(), ...docsRoutes()];
}

module.exports = { allRoutes, apiRoute, docsRoutes };
