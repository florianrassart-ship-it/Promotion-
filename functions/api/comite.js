/* Terralis · rédaction des textes « Préparer le comité » par Claude (fonction Cloudflare Pages, POST /api/comite).
   Claude ne reçoit que le dossier structuré (sans géométrie) et ne rend que du texte, au format SCHEMA,
   en citant les sources du dossier. Le serveur vérifie ensuite chiffres et sources (TerralisComite.verifier).
   Secrets Cloudflare requis : ANTHROPIC_API_KEY, TERRALIS_CODE_ACCES (code demandé à l'utilisateur, en attendant les comptes). */
import Anthropic from '@anthropic-ai/sdk';
import '../../web/js/calc.js';
import '../../web/js/comite.js';

const T = globalThis.TerralisComite;
const MAX_OCTETS = 300_000;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export async function handle(request, env, deps = {}) {
  if (request.method !== 'POST') return json({ error: 'methode', message: 'POST uniquement.' }, 405);
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'non_configure', message: 'Rédaction par IA non configurée sur ce serveur (clé API absente).' }, 503);
  if (!env.TERRALIS_CODE_ACCES || request.headers.get('x-terralis-code') !== env.TERRALIS_CODE_ACCES) return json({ error: 'acces_refuse', message: 'Code d\'accès manquant ou incorrect.' }, 401);
  const raw = await request.text();
  if (raw.length > MAX_OCTETS) return json({ error: 'trop_gros', message: 'Dossier trop volumineux.' }, 413);
  let dossier;
  try { dossier = JSON.parse(raw).dossier; } catch (e) { return json({ error: 'json', message: 'Corps JSON invalide.' }, 400); }
  if (!dossier || !Array.isArray(dossier.sources) || !dossier.chiffres || !dossier.urbanisme) return json({ error: 'dossier', message: 'Dossier incomplet.' }, 400);

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: 'https://api.anthropic.com', fetch: deps.fetch, maxRetries: 1 });
  let r;
  try {
    r = await client.beta.messages.create({
      model: T.MODELE,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'high', format: { type: 'json_schema', schema: T.SCHEMA } },
      system: T.SYSTEM,
      messages: [{ role: 'user', content: T.promptUtilisateur(dossier) }],
    });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'quota', message: 'Limite de requêtes atteinte, réessayez dans une minute.' }, 429);
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return json({ error: 'cle', message: 'Clé API refusée par Anthropic.' }, 502);
    if (e instanceof Anthropic.APIStatusError) return json({ error: 'api', message: `Erreur de l'API Claude (${e.status}).` }, 502);
    if (e instanceof Anthropic.APIConnectionError) return json({ error: 'reseau', message: 'API Claude injoignable.' }, 502);
    throw e;
  }
  if (r.stop_reason === 'refusal') return json({ error: 'refus', message: 'La rédaction a été refusée par le modèle.' }, 422);
  if (r.stop_reason === 'max_tokens') return json({ error: 'tronque', message: 'Réponse tronquée, réessayez.' }, 502);
  const txt = r.content.filter(b => b.type === 'text').map(b => b.text).join('');
  let out;
  try { out = JSON.parse(txt); } catch (e) { return json({ error: 'format', message: 'Réponse illisible.' }, 502); }
  const texte = T.depuisIA(out);
  return json({ texte, problemes: T.verifier(texte, dossier), modele: r.model, usage: { entree: r.usage.input_tokens, sortie: r.usage.output_tokens } });
}

export const onRequestPost = ({ request, env }) => handle(request, env);
