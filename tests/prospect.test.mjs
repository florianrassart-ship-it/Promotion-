// Recherche par critères : entonnoir, exclusions, score, façade, recommandation, export.
import assert from 'node:assert/strict';
import * as P from '../web/js/prospect.js';
import { mockFetch, calls } from './fixtures/prospect_mock.mjs';
import '../web/js/calc.js';
const C = globalThis.TerralisCalc;
const ok = t => console.log('✓ ' + t);

// géométrie
const sq = (x, y, w, h) => [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]];
assert.equal(P.polyArea(sq(0, 0, 40, 50)), 2000);
assert.equal(P.polyArea([sq(0, 0, 100, 100)[0], sq(25, 25, 50, 50)[0].slice().reverse()]), 7500);
const pts = P.samplePoints(sq(0, 0, 40, 50)); assert.ok(pts.length >= 150);
assert.ok(Math.abs(P.share(pts, P.prep([{ geometry: { rings: sq(0, 0, 20, 50) }, attributes: {} }])) - 0.5) < 0.05, 'moitié de la parcelle à ±5 %');
// polygone à nombreux sommets : index par bandes identique au calcul direct
const big = [Array.from({ length: 400 }, (_, i) => { const a = i / 400 * 2 * Math.PI, r = 100 + 20 * Math.sin(7 * a); return [r * Math.cos(a), r * Math.sin(a)]; })]; big[0].push(big[0][0]);
const bp = P.prepOne(big); assert.ok(bp.bands);
for (let i = 0; i < 500; i++) { const x = Math.random() * 260 - 130, y = Math.random() * 260 - 130; assert.equal(P.inPrep(x, y, bp), P.inPoly(x, y, big)); }
const all = [sq(0, 0, 40, 50), sq(40, 0, 40, 50), sq(0, 50, 80, 40)].map(r => ({ rings: r, b: P.bbox(r) }));
assert.equal(P.facade(all[0], all, P.gridIndex(all)), 90);
ok('géométrie : surfaces (avec trou), échantillonnage, index des grands polygones, façade sur domaine non cadastré');

// recherche complète sur la commune d'essai
const steps = [];
const res = await P.rechercher({ ins: '99999', surfMin: 1000, batiMax: 15 }, { fetchFn: mockFetch, Calc: C, H: C.H0, onStep: (t, p) => steps.push(p) });
assert.deepEqual(res.entonnoir, { commune: 11, surface: 5, zone: 4, verifiees: 4, retenues: 2 });
const by = k => res.resultats.find(r => r.k === `99999A000${k}/00A000`);
assert.ok(!by(4) && !by(5), 'P4 (surface) et P5 (zone) écartées avant la vérification');
assert.deepEqual(by(1).exclu, []); assert.deepEqual(by(6).exclu, []);
assert.match(by(2).exclu.join(), /part bâtie (3[6-9]|4[0-4]) %/, 'bâtiment sur 40 % (échantillonnage)'); assert.match(by(3).exclu.join(), /aléa d'inondation élevé/);
assert.equal(res.resultats[0].k, '99999A0001/00A000', 'meilleur terrain en tête');
assert.ok(res.resultats.slice(0, 2).every(r => !r.exclu.length) && res.resultats.slice(2).every(r => r.exclu.length), 'exclues en fin de liste');
ok('entonnoir : 11 parcelles → 5 par la surface → 4 par la zone → 2 retenues ; exclusions motivées (bâti 40 %, aléa élevé)');

const r1 = by(1), r6 = by(6);
assert.equal(r1.A, 3000); assert.equal(r1.zSel, 1); assert.equal(r1.bratio, 0); assert.equal(r1.front, 110, 'façade = rue au sud (60 m) + bord ouest non cadastré (50 m)');
assert.equal(r1.bdes, 0); assert.deepEqual(r1.lot, []); assert.equal(r1.aleaE, 0);
assert.equal(r6.bdes, 1); assert.equal(r6.lot[0].code, '99999-LTS-0001-00'); assert.equal(by(2).nbld, 1); assert.ok(Math.abs(by(3).aleaE - 0.5) < 0.05);
// score : même barème que la zone test
assert.equal(r1.score, 30 + 15 + 20 + 10); assert.deepEqual(r1.parts.map(p => p[1]), [30, 15, 20, 10]);
assert.equal(r6.score, 30 + 8 + 20 + 10 - 10); assert.equal(r1.potentiel, 'Fort');
ok('données par terrain : surface, zone, bâti, façade, BDES, permis d\'urbanisation ; score détaillé (barème de la zone test)');

// recommandation
assert.ok(r1.rec.ok); assert.ok(r1.rec.densite <= 35, 'densité maximale respectée'); assert.ok(r1.rec.L > 0);
const sc = C.scenarios({ A: 3000, hab: 1, built: 0, front: 60 }, C.H0); const best = Object.entries(sc).filter(([, v]) => v.n).map(([k, v]) => [k, C.bilan(v, 'ca', C.H0)]).filter(([, b]) => b.L > 0);
const rec0 = P.recommande(r1, C, C.H0, ['A', 'B', 'C', 'D'], null); const top = best.sort((a, b) => b[1].L - a[1].L)[0];
assert.equal(rec0.k, top[0], 'sans plafond : programme au prix de terrain le plus élevé'); assert.equal(Math.round(rec0.L), Math.round(top[1].L));
const recB = P.recommande({ A: 19029, hab: 1, built: 0, front: 271 }, C, C.H0, ['B'], 35); assert.ok(recB.ok && recB.densite <= 35 && /ramené/.test(recB.notes[0]), 'immeuble ramené à la densité maximale');
assert.equal(P.recommande({ A: 3000, hab: 0 }, C, C.H0).ok, false);
assert.equal(P.recommande(r1, C, C.H0, ['D']).ok, false, 'transformation impossible sans bâti');
ok('recommandation : programme au meilleur prix de terrain, plafond de densité, motifs quand rien n\'est possible');

// couche en panne : « À confirmer », jamais de valeur inventée
const broken = async u => /ALEA_INOND|LOT\/MapServer/.test(u) ? { ok: false, status: 503, json: async () => ({}) } : mockFetch(u);
const rb = await P.rechercher({ ins: '99999' }, { fetchFn: broken, Calc: C, H: C.H0 });
const b1 = rb.resultats.find(r => r.k === '99999A0001/00A000');
assert.equal(b1.aleaE, null); assert.equal(b1.lot, null); assert.ok(b1.aConfirmer.includes('inondation') && b1.aConfirmer.includes('permis d\'urbanisation'));
assert.ok(rb.avertissements.some(a => /Permis d'urbanisation.*indisponible/.test(a)));
assert.ok(P.csv(rb).includes('À confirmer'));
ok('service indisponible : critère signalé « À confirmer » et averti, aucune valeur par défaut');

// limite de vérification détaillée
const rl = await P.rechercher({ ins: '99999', maxDetail: 2 }, { fetchFn: mockFetch, Calc: C, H: C.H0 });
assert.equal(rl.entonnoir.verifiees, 2); assert.match(rl.avertissements[0], /seules les 2 plus grandes/);
ok('limite de vérification : les plus grandes d\'abord, avertissement explicite');

// export, verdict, communes
const csv = P.csv(res).split('\n'); assert.equal(csv.length, 5); assert.match(csv[0], /^Rang;CaPaKey/); assert.match(csv[1], /^1;99999A0001\/00A000/);
assert.equal(P.verdict([{ cat: 'derogation' }]).t, 'Contrainte forte à lever');
assert.equal(P.verdict([{ cat: 'confirmer' }, { cat: 'confirmer' }]).t, 'À approfondir avec la commune');
assert.equal(P.verdict([{ cat: 'possible' }]).t, 'Rien de bloquant détecté');
assert.equal(P.verdict([], [{ couche: 'pds' }]).t, 'Analyse incomplète');
const cs = await P.communes(mockFetch); assert.equal(cs[0].nom, 'Commune d\'essai'); assert.equal(cs[1].n, 18618);
assert.ok(calls.every(c => c.startsWith('/api/spw/arcgis/rest/services/')), 'tout passe par le relais');
ok('export CSV, verdict après analyse complète, liste des communes, appels via le relais /api/spw');
