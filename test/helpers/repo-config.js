'use strict';

// Repository-specific expectations used by the shared contract tests.

module.exports = {
  name: 'Backpack Lookup',

  // Files that make up the server's own code (scanned by the dependency and source checks).
  sourceFiles: ['server.js'],

  // Modules the server's own code may require. Relative paths ('./lib/...') are always allowed.
  allowedRequires: ['express', 'zod', 'http', 'https', 'url', 'crypto', 'node:http', 'node:https', 'node:url', 'node:crypto'],
  allowedRequirePrefixes: ['@modelcontextprotocol/sdk/'],

  // Backpack Lookup sends GET requests only: no function may send any other method.
  nonGetAllowedInFunction: null,

  // Backpack's authenticated (signed) API families. This server must never call them.
  forbiddenEndpoints: ['/api/v1/order', '/api/v1/orders', '/api/v1/capital', '/api/v1/account', '/wapi/v1/order', '/wapi/v1/capital'],
  forbiddenTokens: ['/wapi/', 'X-API-Key', 'X-Signature', 'X-Window', 'X-Timestamp']
};
