// Test de la fonction serveur /api/comite avec une API Claude simulée (aucun appel réel, aucune clé réelle).
import assert from 'node:assert/strict';
import { handle } from '../functions/api/comite.js';

const T = globalThis.TerralisComite, Calc = globalThis.TerralisCalc;
const site = { A: 2000, hab: 1, built: 0, front: 30 };
const h = Object.assign({}, Calc.H0);
const S = Calc.scenarios(site, h); const sc = S.A; const b = Calc.bilan(sc, 'ca', h);
const dossier = T.dossier({
  cible: { type: 'opportunite', id: 'o1' }, nom: 'Essai', date: '2026-11-28', extraction: '2026-11-28',
  parcelles: [{ capakey: '92322D0015/00_000', surface: 2000, commune: 'Namur' }],
  urbanisme: [{ capakey: '92322D0015/00_000', c1: [{ texte: 'Zone d\'habitat', source: { libelle: 'Plan de secteur, SPW', url: 'https://x' } }], c2: [], c3: [], c4: [] }],
  simulation: { label: 'V1', date: '2026-11-28', scenario: 'A', scenarioNom: sc.nom, methode: 'ca', hypotheses: h, programme: { n: sc.n, unit: sc.unit }, resultat: { ca: b.ca, C: b.C, L: b.L, PR: b.PR, marge: b.marge } },
  sc, plan: { site: [[[0, 0], [1, 0], [1, 1]]] },
});
const env = { ANTHROPIC_API_KEY: 'sk-test-factice', TERRALIS_CODE_ACCES: 'code-test' };
const req = (body, code = 'code-test') => new Request('https://terralis.test/api/comite', { method: 'POST', headers: { 'content-type': 'application/json', 'x-terralis-code': code }, body: JSON.stringify(body) });

// Réponse simulée de l'API : un texte qui invente un chiffre, pour vérifier le contrôle côté serveur.
const auto = T.texteAuto(dossier);
const sortie = Object.assign({ verdict: 'indetermine', risques: [{ texte: 'Valeurs de démonstration', sources: ['S3'], probabilite: 'eleve', impact: 'eleve', parade: 'Saisir les ratios' }] },
  Object.fromEntries(T.CHAMPS.map(([k, , m]) => [k, m === 1 ? { texte: auto.champs[k].texte, sources: auto.champs[k].sources } : auto.champs[k].map(x => ({ texte: x.texte, sources: x.sources }))])));
sortie.messages_cles = [{ texte: 'Les prix du quartier atteignent 3 999 €/m².', sources: ['S1'] }];
let envoye = null;
const fakeFetch = async (url, init) => {
  envoye = { url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) };
  return new Response(JSON.stringify({ id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', stop_sequence: null,
    content: [{ type: 'text', text: JSON.stringify(sortie) }], usage: { input_tokens: 1000, output_tokens: 500 } }), { status: 200, headers: { 'content-type': 'application/json' } });
};

// sans clé : 503 explicite ; mauvais code : 401
assert.equal((await handle(req({ dossier }), {}, { fetch: fakeFetch })).status, 503);
assert.equal((await handle(req({ dossier }, 'faux'), env, { fetch: fakeFetch })).status, 401);
assert.equal((await handle(req({ x: 1 }), env, { fetch: fakeFetch })).status, 400);

const res = await handle(req({ dossier }), env, { fetch: fakeFetch });
assert.equal(res.status, 200);
const out = await res.json();
// requête envoyée à Claude
assert.match(envoye.url, /\/v1\/messages/);
assert.equal(envoye.body.model, 'claude-opus-5-5');
assert.equal(envoye.body.fallbacks, 'default');
assert.match(envoye.headers.get('anthropic-beta'), /server-side-fallback-2026-07-01/);
assert.equal(envoye.body.output_config.format.type, 'json_schema');
assert.deepEqual(envoye.body.output_config.format.schema, JSON.parse(JSON.stringify(T.SCHEMA)));
assert.ok(envoye.headers.get('x-api-key') === 'sk-test-factice' || envoye.headers.get('authorization') === 'Bearer sk-test-factice', 'clé transmise');
assert.match(envoye.url, /^https:\/\/api\.anthropic\.com\//);
assert.ok(!envoye.body.messages[0].content.includes('"plan"'), 'géométrie non envoyée');
assert.ok(!('thinking' in envoye.body) && !('temperature' in envoye.body));
// réponse : textes marqués IA, chiffre inventé signalé
assert.equal(out.texte.champs.messages_cles[0].origine, 'ia');
assert.ok(out.problemes.some(p => p.champ === 'messages_cles' && /3 999/.test(p.detail)), 'chiffre inventé signalé par le serveur');
assert.equal(out.modele, 'claude-opus-5-5');

// refus du modèle
const refus = async () => new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'refusal', stop_sequence: null, content: [], usage: { input_tokens: 1, output_tokens: 0 } }), { status: 200, headers: { 'content-type': 'application/json' } });
assert.equal((await handle(req({ dossier }), env, { fetch: refus })).status, 422);
// quota
const q = async () => new Response(JSON.stringify({ type: 'error', error: { type: 'rate_limit_error', message: 'x' } }), { status: 429, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } });
assert.equal((await handle(req({ dossier }), env, { fetch: q })).status, 429);
console.log('API comité : tous les tests passent');
