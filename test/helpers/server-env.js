'use strict';

// Backpack Lookup: every upstream the server can contact, redirected to the fake.
//
// BACKPACK_API_BASE was added in this PR (behaviour-neutral when unset).
// BP_DOCS_SOURCES already existed. The source ids and kinds deliberately match the
// production defaults (server.js DEFAULT_DOC_SOURCES), because the docs tools' input
// schemas list those ids. Only the URLs point at the fake.

function serverEnv(fakeUrl) {
  const sources = [
    { id: 'help', kind: 'gitbook', region: 'Global', llms: `${fakeUrl}/docs-help/llms.txt` },
    { id: 'guide', kind: 'gitbook', region: 'Global', llms: `${fakeUrl}/docs-guide/llms.txt` },
    { id: 'eu', kind: 'gitbook', region: 'EU', llms: `${fakeUrl}/docs-eu/llms.txt` },
    { id: 'jp', kind: 'gitbook', region: 'JP', llms: `${fakeUrl}/docs-jp/llms.txt` },
    { id: 'api', kind: 'redoc', region: 'Global', url: `${fakeUrl}/docs-api/` }
  ];
  return {
    BACKPACK_API_BASE: `${fakeUrl}/api/v1`,
    BP_DOCS_SOURCES: JSON.stringify(sources)
  };
}

module.exports = { serverEnv };
