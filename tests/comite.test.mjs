// Tests « Préparer le comité » : dossier structuré, texte automatique, vérification des chiffres et sources,
// génération du .pptx (test 8 : le fichier s'ouvre, 13 pages, chiffres identiques au bilan).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
vm.runInThisContext(read('../web/js/calc.js'));
vm.runInThisContext(read('../web/js/comite.js'));
const T = globalThis.TerralisComite, Calc = globalThis.TerralisCalc;
const PptxGenJS = createRequire(import.meta.url)('pptxgenjs');
const D = JSON.parse(read('../web/data.json'));

// Deux parcelles réelles de la zone test (données SPW figées dans data.json).
const dec = (e, s) => { const o = []; let x = 0, y = 0; for (let i = 0; i < e.length; i += 2) { x += e[i]; y += e[i + 1]; o.push([x / s, y / s]); } return o; };
const rows = D.P.slice(0, 2);
const ps = rows.map(r => ({ k: r[0], A: r[1], built: r[2], z: r[4], adr: r[11], front: r[13], rings: r[17].map(e => dec(e, 2)) }));
const A = ps.reduce((t, p) => t + p.A, 0);
const site = { A, hab: ps.reduce((t, p) => t + p.A * (p.z['H01|Habitat'] || 0), 0) / A, built: ps.reduce((t, p) => t + p.built, 0), front: ps.reduce((t, p) => t + p.front, 0) };

function input(h, nego = {}) {
  const S = Calc.scenarios(site, h); const sc = S.B; const b = Calc.bilan(sc, 'ca', h);
  return {
    cible: { type: 'operation', id: 'op_test' }, nom: 'Test comité', societe: 'Société test', date: '2026-11-28', extraction: D.m.ex,
    decision: 'Autorisation d\'offrir sous conditions suspensives',
    parcelles: ps.map(p => ({ capakey: p.k, libelle: p.k, commune: 'Namur', surface: Math.round(p.A), adresse: p.adr[0] || '', zone: 'Habitat', date: D.m.ex })),
    urbanisme: [{ capakey: ps[0].k, c1: [{ texte: 'Affectation <b>zone d\'habitat</b> (CoDT, art. D.II.24).', source: { libelle: 'Plan de secteur, SPW', url: 'https://wallex.wallonie.be/x' } }], c2: [], c3: [{ texte: '20 % en ZACC', source: { libelle: 'Plan de secteur, SPW', url: 'https://wallex.wallonie.be/x' } }], c4: [{ texte: 'Permis d\'urbanisation 92094-LOT-0123-01 : prescriptions à lire.', source: { libelle: 'Couche Lotissements, SPW', url: 'https://x/lot' } }] }],
    simulation: { label: 'Version 1', date: '2026-11-28T20:00:00Z', scenario: 'B', scenarioNom: sc.nom, methode: 'ca', dC: 0, dP: 0, hypotheses: h, programme: { n: sc.n, unit: sc.unit, sbp: Math.round(sc.sbp), shab: Math.round(sc.shab) }, resultat: { ca: b.ca, C: b.C, L: b.L, PR: b.PR, marge: b.marge, acq: b.acq } },
    sc, scenarios: Object.fromEntries(Object.entries(S).map(([k, v]) => [k, { nom: v.nom, n: v.n, unit: v.unit, na: v.na, L: v.n ? Calc.bilan(v, 'ca', h).L : null }])),
    negociation: Object.assign({ prixDemande: null, prixCible: null, prixMax: null, conditions: '', evenements: [] }, nego),
    phases: [{ titre: 'Prospection', statut: 'terminee', jalon: 'Décision de qualifier', jalonAtteint: true }, { titre: 'Qualification', statut: 'en_cours', echeance: '2026-12-15', jalon: 'Terrain qualifié' }],
    taches: [{ titre: 'Demander le CU2', echeance: '2026-12-10' }], notes: ['Visite prévue'],
    plan: { site: ps.flatMap(p => p.rings), voisins: D.P.slice(2, 12).map(r => dec(r[17][0], 2)) },
  };
}

// --- valeurs de démonstration ---
const dDemo = T.dossier(input(Object.assign({}, Calc.H0)));
assert.equal(dDemo.alertes.demo, true, 'H0 est signalé comme démonstration');
assert.ok(dDemo.alertes.clesDemo.includes('Coût construction appartements (HTVA)'));
const hUser = Object.assign({}, Calc.H0, { coutAppart: 1720, prixAppart: 3650, coutPark: 22000, prixPark: 27000, coutDemo: 95, hon: .09, etudes: .02, assur: .012, impr: .05, admin: .012, comm: .025, taux: .05, duree: 30 });
const d = T.dossier(input(hUser, { prixDemande: 250000, evenements: [{ type: 'offre', date: '2026-11-20', montant: 210000 }] }));
assert.equal(d.alertes.demo, false, 'hypothèses saisies : pas de bandeau');

// --- dossier : chaque chiffre a une source existante ---
const ids = new Set(d.sources.map(s => s.id));
for (const [k, c] of Object.entries(d.chiffres)) assert.ok(ids.has(c.source), `source du chiffre ${k}`);
for (const f of d.urbanisme.c1.concat(d.urbanisme.c3, d.urbanisme.c4)) assert.ok(ids.has(f.source));
assert.ok(!('plan' in T.pourIA(d)), 'la géométrie n\'est pas envoyée à l\'IA');
assert.equal(d.chiffres.prixMax.valeur, Calc.bilan(input(hUser).sc, 'ca', hUser).L, 'prix max = bilan');
assert.ok(d.negociation.conditions.some(c => /schéma d'orientation local/.test(c.texte)), 'ZACC : condition SOL proposée');

// --- sensibilité : au seuil, le prix maximum égale le prix demandé ---
const z = d.sensibilite; assert.ok(z.seuilPrix != null && z.seuilCout != null);
assert.ok(Math.abs(Calc.bilan(input(hUser).sc, 'ca', hUser, 0, z.seuilPrix).L - 250000) < 1, 'seuil prix');
assert.ok(Math.abs(Calc.bilan(input(hUser).sc, 'ca', hUser, z.seuilCout, 0).L - 250000) < 1, 'seuil coûts');

// --- texte automatique : ne contient que des chiffres et des sources du dossier ---
for (const dd of [d, dDemo]) {
  const auto = T.texteAuto(dd);
  const asIA = JSON.parse(JSON.stringify(auto), (k, v) => (k === 'origine' ? 'ia' : v));
  asIA.verdictOrigine = 'utilisateur';
  const pb = T.verifier(asIA, dd).filter(p => p.type === 'chiffre' || (p.type === 'source' && /inconnue/.test(p.detail)));
  assert.deepEqual(pb, [], 'texte auto sans chiffre ni source étrangers : ' + JSON.stringify(pb));
}

// --- vérification d'un texte de l'IA ---
const ia = T.depuisIA(Object.assign(Object.fromEntries(T.CHAMPS.map(([k, , m]) => [k, m === 1 ? { texte: 'ok', sources: ['S1'] } : []])), {
  verdict: 'favorable',
  messages_cles: [{ texte: `Prix maximum ${d.chiffres.prixMax.affiche}.`, sources: ['S1'] }, { texte: 'Le marché local se vend à 4 200 €/m².', sources: ['S1'] }, { texte: 'Texte', sources: ['S99'] }],
  risques: [{ texte: 'ZACC', sources: [], probabilite: 'moyen', impact: 'eleve', parade: 'SOL' }],
}));
const pb = T.verifier(ia, d);
assert.ok(!pb.some(p => p.champ === 'messages_cles' && p.i === 0), 'chiffre recopié du dossier accepté');
assert.ok(pb.some(p => p.champ === 'messages_cles' && p.i === 1 && p.type === 'chiffre' && /4 200/.test(p.detail)), 'chiffre inventé détecté');
assert.ok(pb.some(p => p.champ === 'messages_cles' && p.i === 2 && /S99/.test(p.detail)), 'source inconnue détectée');
assert.ok(pb.some(p => p.champ === 'risques' && /Aucune source/.test(p.detail)), 'texte sans source détecté');
ia.champs.messages_cles[1].origine = 'utilisateur';
assert.ok(!T.verifier(ia, d).some(p => p.champ === 'messages_cles' && p.i === 1), 'texte corrigé par l\'utilisateur : assumé');
assert.ok(T.verifier(Object.assign(T.texteAuto(dDemo), { verdict: 'favorable' }), dDemo).some(p => p.type === 'demo'), 'démo : verdict favorable de l\'IA refusé');

// --- schéma structuré : conforme aux exigences (additionalProperties false, required complet) ---
const walk = s => { if (s.type === 'object') { assert.equal(s.additionalProperties, false); assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort()); Object.values(s.properties).forEach(walk); } if (s.type === 'array') walk(s.items); };
walk(T.SCHEMA);

// --- test 8 : génération du PowerPoint ---
const dir = mkdtempSync(join(tmpdir(), 'comite-'));
for (const [nom, dd] of [['reel', d], ['demo', dDemo]]) {
  const pres = T.pptx(PptxGenJS, dd, T.texteAuto(dd), { version: 'v1' });
  const buf = await pres.write({ outputType: 'nodebuffer' });
  const f = join(dir, nom + '.pptx'); writeFileSync(f, buf);
  const out = JSON.parse(execFileSync('python3', [new URL('./pptx_check.py', import.meta.url).pathname, f], { encoding: 'utf8' }));
  assert.equal(out.slides, 13, '13 pages');
  const L = dd.chiffres.prixMax.affiche;
  assert.ok(out.texts[1].includes(L), 'synthèse : prix max identique au bilan');
  assert.ok(out.texts[7].includes(L), 'bilan : prix max identique au calcul');
  assert.ok(out.texts[7].includes(dd.chiffres.ca.affiche), 'bilan : CA identique');
  assert.equal(out.texts.every(t => t.includes('VALEURS DE DÉMONSTRATION')), dd.alertes.demo, 'bandeau rouge sur chaque page si et seulement si démo');
  assert.ok(out.texts.slice(1).every(t => /Sources :/.test(t)), 'sources en pied de chaque page');
  assert.ok(out.shapes[2] >= 12, 'plan cadastral dessiné');
  if (nom === 'reel') console.log('pptx :', f);
}

// Constat identique sur deux parcelles : une seule ligne, avec les deux parcelles (cahier § 29, correction 9).
{
  const inp = input(Object.assign({}, Calc.H0)); const c4 = { texte: 'Gabarit à obtenir auprès de la commune.', source: null };
  inp.urbanisme = [{ capakey: ps[0].k, c1: [], c2: [], c3: [], c4: [c4] }, { capakey: ps[1].k, c1: [], c2: [], c3: [], c4: [c4] }];
  const dd = T.dossier(inp);
  assert.equal(dd.urbanisme.c4.length, 1, 'constat regroupé');
  assert.equal(dd.urbanisme.c4[0].texte, `${ps[0].k} et ${ps[1].k} : Gabarit à obtenir auprès de la commune.`);
  assert.equal(T.texteAuto(dd).champs.questions_commune.length, 1, 'question non répétée');
}
console.log('comité : tous les tests passent');
