// Point d'entrée Cloudflare Workers (déploiement « Workers Builds » relié à GitHub).
// Les fichiers du site (dossier web/) sont servis comme ressources statiques ; seules les adresses /api/* arrivent ici.
// Les deux fonctions sont les mêmes que pour Cloudflare Pages (dossier functions/), sans copie de code.
import { onRequest as relaisSpw } from '../functions/api/spw/[[path]].js';
import { handle as comite } from '../functions/api/comite.js';

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/spw/')) return relaisSpw({ request, env, waitUntil: p => ctx.waitUntil(p) });
    if (pathname === '/api/comite') {
      if (request.method !== 'POST') return new Response('Méthode non autorisée', { status: 405 });
      return comite(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
