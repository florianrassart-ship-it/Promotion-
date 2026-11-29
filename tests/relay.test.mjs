// Test du relais SPW sans réseau : fetch et cache simulés.
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/spw/[[path]].js';

const calls = [];
globalThis.fetch = async (url) => { calls.push(url); return new Response('{"features":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } }); };
const store = new Map();
globalThis.caches = { default: { match: async (r) => store.get(r.url), put: async (r, res) => { store.set(r.url, res); } } };
const ctx = (url, method = 'GET') => ({ request: new Request(url, { method }), waitUntil: p => p });

const ok = await onRequest(ctx('https://terralis.pages.dev/api/spw/arcgis/rest/services/AMENAGEMENT_TERRITOIRE/PDS/MapServer/22/query?where=1%3D1&f=json'));
assert.equal(ok.status, 200);
assert.equal(ok.headers.get('Access-Control-Allow-Origin'), '*');
assert.equal(calls[0], 'https://geoservices.wallonie.be/arcgis/rest/services/AMENAGEMENT_TERRITOIRE/PDS/MapServer/22/query?where=1%3D1&f=json');
await new Promise(r => setTimeout(r, 0));
await onRequest(ctx('https://terralis.pages.dev/api/spw/arcgis/rest/services/AMENAGEMENT_TERRITOIRE/PDS/MapServer/22/query?where=1%3D1&f=json'));
assert.equal(calls.length, 1, 'la deuxième requête doit venir du cache');

for (const good of ['/api/spw/arcgis/rest/services/IMAGERIE/ORTHO_LAST/MapServer/export?bbox=1,2,3,4&f=image', '/api/spw/arcgis/rest/services/Utilities/Geometry/GeometryServer/project?geometries=x&f=json']) {
  assert.equal((await onRequest(ctx('https://terralis.pages.dev' + good))).status, 200, good);
}
for (const bad of ['/api/spw/arcgis/rest/services/Utilities/Geometry/GeometryServer/buffer', '/api/spw/arcgis/admin/services', '/api/spw/arcgis/rest/services/X/MapServer/0/../../../admin', '/api/spw/https://evil.example/']) {
  const r = await onRequest(ctx('https://terralis.pages.dev' + bad));
  assert.equal(r.status, 403, bad);
}
assert.equal((await onRequest(ctx('https://terralis.pages.dev/api/spw/arcgis/rest/services/A/MapServer/0/query', 'POST'))).status, 405);
assert.equal((await onRequest(ctx('https://terralis.pages.dev/api/spw/arcgis/rest/services/A/MapServer/0/query', 'OPTIONS'))).status, 204);
console.log('relais : tous les tests passent');
