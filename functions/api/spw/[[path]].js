// Relais Cloudflare Pages Function vers les services ArcGIS REST du SPW.
// Raison : geoservices.wallonie.be n'envoie pas d'en-tête CORS, un navigateur ne peut donc pas l'appeler directement.
// Sécurité : GET uniquement, liste blanche de chemins (lecture des services publics), cache 24 h.

const UPSTREAM = 'https://geoservices.wallonie.be';
// Lecture : requêtes et images (export, pour la vue aérienne enregistrée en galerie) ; projection de points (GPS des photos).
const ALLOWED = /^\/arcgis\/rest\/services\/(?:[A-Za-z0-9_]+(\/[A-Za-z0-9_]+)?\/MapServer(\/\d+)?(\/query)?|[A-Za-z0-9_]+(\/[A-Za-z0-9_]+)?\/MapServer\/export|Utilities\/Geometry\/GeometryServer\/project)$/;
const TTL = 86400;

export function cors(h = new Headers()) {
  h.set('Access-Control-Allow-Origin', '*');
  h.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
  return h;
}

export async function onRequest({ request, waitUntil }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors() });
  if (request.method !== 'GET') return new Response('Méthode non autorisée', { status: 405, headers: cors() });
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/spw/, '');
  if (!ALLOWED.test(path)) return new Response('Chemin non autorisé', { status: 403, headers: cors() });
  const target = UPSTREAM + path + url.search;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(target, { method: 'GET' });
  if (cache) { const hit = await cache.match(key); if (hit) return hit; }
  const up = await fetch(target, { headers: { 'Accept': /\/export$/.test(path) ? 'image/*' : 'application/json' }, cf: { cacheTtl: TTL } });
  const h = cors(new Headers({ 'Content-Type': up.headers.get('Content-Type') || 'application/json' }));
  h.set('Cache-Control', up.ok ? `public, max-age=${TTL}` : 'no-store');
  h.set('X-Source', 'SPW geoservices.wallonie.be');
  const res = new Response(up.body, { status: up.status, headers: h });
  if (cache && up.ok) waitUntil(cache.put(key, res.clone()));
  return res;
}
