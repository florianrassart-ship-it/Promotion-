// Tests « Préparer le comité » : dossier structuré, texte automatique, vérification des chiffres et sources,
// génération du .pptx (test 8 : le fichier s'ouvre, une page par section, chiffres et graphiques identiques au bilan),
// grille de décision, tornade, données du module Marché, choix des sections, aperçu.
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
const check = f => JSON.parse(execFileSync('python3', [new URL('./pptx_check.py', import.meta.url).pathname, f], { encoding: 'utf8' }));
const page = (out, titre) => out.texts.findIndex(t => t.includes(titre));
for (const [nom, dd] of [['reel', d], ['demo', dDemo]]) {
  const pres = T.pptx(PptxGenJS, dd, T.texteAuto(dd), { version: 'v1' });
  const buf = await pres.write({ outputType: 'nodebuffer' });
  const f = join(dir, nom + '.pptx'); writeFileSync(f, buf);
  const out = check(f);
  assert.deepEqual(pres.terralisSections, T.sectionsParDefaut(dd), 'sections par défaut');
  assert.ok(!pres.terralisSections.includes('demographie') && !pres.terralisSections.includes('concurrence'), 'sans données de marché : pas de page vide');
  assert.equal(out.slides, pres.terralisSections.length, 'une page par section');
  const L = dd.chiffres.prixMax.affiche, iB = page(out, 'Bilan promoteur et coût de revient');
  assert.ok(out.texts[1].includes(L), 'synthèse : prix max identique au bilan');
  assert.ok(iB > 0 && out.texts[iB].includes(L), 'bilan : prix max identique au calcul');
  assert.ok(out.texts[iB].includes(dd.chiffres.ca.affiche), 'bilan : CA identique');
  assert.equal(out.texts.every(t => t.includes('VALEURS DE DÉMONSTRATION')), dd.alertes.demo, 'bandeau rouge sur chaque page si et seulement si démo');
  assert.ok(out.texts.slice(1).every(t => /Sources :/.test(t)), 'sources en pied de chaque page');
  assert.ok(out.shapes[page(out, 'Le site')] >= 12, 'plan cadastral dessiné');
  // graphiques : valeurs identiques au dossier
  const gS = out.charts[page(out, 'Programme retenu face')][0];
  assert.deepEqual([...gS.series[0].valeurs].reverse(), T.graphes(dd).scenarios.valeurs, 'graphique des scénarios = bilans');
  const gT = out.charts[page(out, 'Sensibilité du prix du terrain')][0];
  assert.equal(gT.categories.length, 7, 'tornade : 7 paramètres');
  if (dd.bilan.L > 0) { const gC = out.charts[iB][0]; assert.equal(gC.series.find(x => x.nom === 'Terrain').valeurs.at(-1), dd.bilan.L, 'cascade : dernière barre = prix maximum'); }
  if (nom === 'reel') console.log('pptx :', f);
}

// --- tornade : chaque barre correspond à un recalcul du bilan ---
{
  const sc = input(hUser).sc, tor = d.tornade, pv = tor.items.find(x => x.libelle === 'Prix de vente');
  assert.equal(pv.bas, Calc.bilan(sc, 'ca', hUser, 0, -0.10).L, 'tornade : prix -10 %');
  assert.equal(pv.haut, Calc.bilan(sc, 'ca', hUser, 0, 0.10).L, 'tornade : prix +10 %');
  assert.ok(tor.items.every((x, i, a) => !i || a[i - 1].ecart >= x.ecart), 'tornade triée');
  const cas = T.graphes(d).cascade; if (cas) { const somme = cas.valeurs.slice(1).reduce((a, b) => a + b, 0); assert.ok(Math.abs(somme - cas.valeurs[0]) < 1, 'cascade : les postes somment au CA'); }
}

// --- grille de décision : déterministe, statuts attendus ---
{
  const g = d.grille.criteres, by = k => g.find(x => x.cle === k);
  assert.equal(by('hyp').statut, 'ok'); assert.equal(dDemo.grille.criteres.find(x => x.cle === 'hyp').statut, 'ko', 'démo : critère non satisfait');
  assert.equal(by('urba').statut, 'attention', 'ZACC : à surveiller');
  assert.equal(by('marche').statut, 'na', 'marché non joint : non documenté');
  const ia2 = T.depuisIA(Object.assign(Object.fromEntries(T.CHAMPS.map(([k, , m]) => [k, m === 1 ? { texte: 'ok', sources: ['S1'] } : []])), { verdict: 'favorable', risques: [] }));
  assert.ok(T.verifier(ia2, dDemo).some(p => p.type === 'grille'), 'feu vert de l\'IA refusé si un critère est non satisfait');
}

// --- avec les données du module Marché (format de pourComite) ---
{
  const inp = input(hUser, { prixDemande: 250000 }); inp.marche = JSON.parse(read('./fixtures/marche_comite.json'));
  const dm = T.dossier(inp);
  assert.ok(dm.chiffres.m_demographie_population && dm.chiffres.m_demographie_population.valeur === 113500, 'faits du marché repris dans les chiffres');
  assert.ok(dm.sources.some(s => /population par âge/.test(s.libelle)), 'sources du marché ajoutées');
  assert.equal(dm.grille.criteres.find(x => x.cle === 'marche').statut, 'ok');
  assert.ok(!dm.manques.some(m => /marché/.test(m)), 'marché joint : plus dans les manques');
  const tm = T.texteAuto(dm);
  assert.ok(/113 500/.test(tm.champs.lecture_demographie.texte), 'lecture démographie automatique');
  const asIA = JSON.parse(JSON.stringify(tm), (k, v) => (k === 'origine' ? 'ia' : v)); asIA.verdictOrigine = 'utilisateur';
  assert.deepEqual(T.verifier(asIA, dm).filter(p => p.type === 'chiffre'), [], 'chiffres du marché autorisés');
  const pres = T.pptx(PptxGenJS, dm, tm, { version: 'v2' });
  for (const k of ['demographie', 'marche', 'concurrence']) assert.ok(pres.terralisSections.includes(k), 'section ' + k);
  const f = join(dir, 'marche.pptx'); writeFileSync(f, await pres.write({ outputType: 'nodebuffer' }));
  const out = check(f), iD = page(out, 'Démographie et territoire');
  assert.ok(iD > 0 && out.charts[iD].length === 3, 'démographie : 3 graphiques');
  const ages = out.charts.flat().find(c => c.series.length === 5);
  assert.deepEqual(ages.series[0].valeurs, inp.marche.blocs[0].graphiques[0].series[0].valeurs, 'graphique des âges = données publiques');
  assert.ok(out.texts[page(out, 'Démographie et territoire (suite)')], 'graphiques restants sur une page de suite');
  assert.ok(out.texts[page(out, 'Concurrence et projets proches')].includes('rue de Fer'), 'liste de la concurrence');
  // sections choisies par l'utilisateur
  const p2 = T.pptx(PptxGenJS, dm, tm, { sections: ['garde', 'synthese', 'bilan'] });
  assert.deepEqual(p2.terralisSections, ['garde', 'synthese', 'bilan']);
  // ancienne version enregistrée (dossier v1, textes sans les nouveaux champs) : l'export fonctionne encore
  const vieux = JSON.parse(JSON.stringify(d)); delete vieux.grille; delete vieux.tornade; delete vieux.marche;
  const vt = T.texteAuto(d); delete vt.champs.questions_comite; delete vt.champs.lecture_demographie;
  await T.pptx(PptxGenJS, vieux, vt, {}).write({ outputType: 'nodebuffer' });
  // aperçu : une miniature par section
  const A = T.apercu(dm, tm); assert.ok(T.SECTIONS.every(([k]) => typeof A[k] === 'string'), 'aperçu complet');
  assert.ok(/<svg/.test(A.demographie) && /<svg/.test(A.bilan + A.programme), 'aperçu avec graphiques');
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
