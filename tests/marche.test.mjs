// Tests du module Marché (calculs purs) et de la préparation des fichiers Statbel.
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import * as M from '../web/js/marche.js';
import { run, simplify, typeBien, isWallon } from '../scripts/statbel.mjs';

// géométrie
const sq = [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]];
assert.deepEqual(M.centroid(sq).map(Math.round), [5, 5]);
assert.ok(M.inRings(5, 5, sq)); assert.ok(!M.inRings(15, 5, sq));
assert.ok(!M.inRings(5, 5, [...sq, [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]]), 'trou');
console.log('✓ centre, point dans polygone (avec trou)');

// préparation Statbel sur les fichiers témoins
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-'));
const r = run('tests/fixtures/statbel', out);
assert.equal(r.n, 2, 'seules les communes wallonnes sont gardées (Namur, La Bruyère)');
const c = JSON.parse(fs.readFileSync(path.join(out, 'communes/92094.json'), 'utf8'));
assert.equal(c.nom, 'Namur'); assert.equal(c.secteurs.length, 3);
assert.equal(c.prix.filter(p => p[1] === 'Q1').length, 0, 'trimestres écartés');
assert.ok(c.prix.every(p => p.length === 7));
assert.equal(c.population[2026].total, 3600); assert.equal(c.population[2016].total, 3000);
assert.equal(c.population[2026].ages['80+'], 100);
assert.deepEqual(c.terrains.at(-1), [2014, 53.04]);
assert.equal(c.sources.prix.periode, "jusqu'au 1er semestre 2026");
assert.ok(!JSON.stringify(c).includes('genere'), 'pas de date de génération dans les fichiers communaux');
assert.ok(JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8')).genere);
assert.equal(typeBien('Maisons avec 2 ou 3 façades (type fermé + type demi-fermé)'), 'maisons_2_3');
assert.ok(isWallon('25005') && isWallon('92094') && !isWallon('11001') && !isWallon('21004'));
assert.ok(simplify([[0, 0], [5, 0.1], [10, 0], [10, 10], [0, 10], [0, 0]], 1).length === 5);
console.log('✓ préparation Statbel : filtre wallon, prix semestriels, âges, 10 ans, terrains, secteurs');

// secteur du projet
const s = M.secteurDe(185300, 128600, c.secteurs); assert.equal(s && s.code, '92094A001');
assert.equal(M.secteurDe(0, 0, c.secteurs), null);
console.log('✓ secteur statistique trouvé par le centre des parcelles');

// prix
const p = M.resumePrix(c.prix);
assert.equal(p.appartements.annuel.p50, 205000); assert.equal(p.appartements.annuel.annee, 2025);
assert.equal(p.appartements.semestre.p50, 215000); assert.equal(p.appartements.semestre.annee, 2026);
assert.equal(p.appartements.evol1, null, 'pas de 2024 dans le témoin : pas d\'évolution inventée');
const faible = M.resumePrix([[2024, 'Y', 'appartements', 8, 1, 100, 2], [2025, 'Y', 'appartements', 9, 1, 110, 2]]);
assert.ok(faible.appartements.annuel.faible); assert.ok(Math.abs(faible.appartements.evol1 - 0.1) < 1e-9);
assert.equal(M.versM2(205000, 85), 2410);
const t = M.resumeTerrains(c.terrains); assert.equal(t.annee, 2014); assert.ok(Math.abs(t.evol1 - (53.04 / 54.36 - 1)) < 1e-9);
console.log('✓ prix médians, dernier semestre, échantillon faible (< 10 ventes), conversion €/m²');

// avis communaux
assert.deepEqual(M.programme('<p>Construction d\'un immeuble de 24 appartements et 3 commerces</p>, 24 appartements'), ['24 appartements', '3 commerces']);
assert.deepEqual(M.programme('Permis d\'urbanisme n° 4836 - rue 12'), []);
assert.equal(M.statutAvis({ title: 'Urbanisme - Annonce de projet' }), 'Annonce de projet');
assert.equal(M.statutAvis({ title: 'Avis d\'enquête publique - Gauquier' }), 'Enquête publique');
assert.ok(M.avisUrbanisme({ title: 'Avis d\'enquête publique', description: 'demande de permis d\'urbanisme pour la transformation d\'une habitation' }));
assert.ok(!M.avisUrbanisme({ title: 'Enquête publique : Espèces Exotiques Envahissantes (EEE)' }));
console.log('✓ avis communaux : programme lu tel qu\'écrit, statut, filtre urbanisme');

// échelles
const idx = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8')).communes;
assert.equal(idx['92094'].province, '90000'); assert.equal(idx['92094'].provinceNom, 'Province de Namur');
const a = M.agregerPop(['92094', '92035', '99999'], idx);
assert.equal(a.pop.total, 4000); assert.ok(Math.abs(a.pop.evol - (4000 / 3380 - 1)) < 1e-9); assert.equal(a.an, 2026); assert.equal(a.an0, 2016);
assert.deepEqual(M.agregerWalstat(['92094', '1'], { 92094: { x: '3' } }, ['x']), { x: 3 });
console.log('✓ agrégation des communes pour les rayons et la province');

// repli IWEPS WalStat quand les fichiers Statbel ne sont pas importés
const wsIdx = M.indexWalstat([
  { ins: 92094, entite: 'Namur', periode: '2026-01-01', population_totale: 1000, nombre_d_hommes_de_0_17_ans_dans_la_population_totale: '100', nombre_de_femmes_de_0_17_ans_dans_la_population_totale: '110', nombre_d_hommes_de_65_ans_dans_la_population_totale: '90', nombre_de_femmes_de_65_ans_dans_la_population_totale: '110' },
  { ins: 25005, entite: 'Beauvechain', periode: '2026-01-01', population_totale: 500 }], new Error('HTTP 404'));
assert.deepEqual(wsIdx.ages, M.AGES_WS); assert.equal(wsIdx.communes['92094'].province, '90000'); assert.equal(wsIdx.communes['25005'].provinceNom, 'Province du Brabant wallon');
const wa = M.agregerPop(['92094', '25005'], wsIdx.communes, wsIdx.ages);
assert.equal(wa.pop.total, 1500); assert.equal(wa.pop.ages['0-17'], 210); assert.equal(wa.pop.ages['65+'], 200); assert.equal(wa.pop.evol, null, 'une seule année : pas d\'évolution inventée');
const wp = M.communePrixWalstat('92094', [{ periode: '2023', prix_median_des_appartements: 230000, nombre_de_transactions_des_appartements: 412, premier_quartile_du_prix_des_appartements: 190000, troisieme_quartile_du_prix_des_appartements: 280000, prix_median_des_maisons_4_facades: null }]);
assert.deepEqual(wp.prix, [[2023, 'Y', 'appartements', 412, 190000, 230000, 280000]]); assert.ok(wp.repli); assert.deepEqual(wp.secteurs, []);
assert.equal(M.resumePrix(wp.prix).appartements.annuel.p50, 230000);
console.log('✓ repli IWEPS WalStat : population par âge, province, prix médians au même format');

// graphiques et bloc pour le comité
{
  const E = { rayon2: 10, an: 2026, an0: 2016, ages: M.AGES_WS, men: { an: 2025 }, typ: { an: 2024 }, rev: { an: 2023 }, echelles: [
    { lib: 'Namur', k: 'commune', ins: ['92094'], pop: { total: 1000, evol: 0.2, ages: { '0-17': 200, '18-24': 100, '25-49': 350, '50-64': 200, '65+': 150 } }, men: { menages: 500, personnes: 1000 }, typ: { isoles: 40, enfants: 30 }, rev: { officiel: 24000 } },
    { lib: 'Communes à 5 km', ins: ['92094', '92035'], pop: { total: 1400, evol: null, ages: { '0-17': 300, '18-24': 100, '25-49': 500, '50-64': 300, '65+': 200 } }, men: {}, typ: {}, rev: { min: 24000, max: 30000 } }] };
  const snap = M.instantane(E, {}, { commune: 'Namur', ins: '92094' }, [{ titre: 'IWEPS WalStat (Statbel), population par classes d\'âges', url: 'u', periode: '1er janvier 2026' }, { titre: 'IWEPS WalStat, ménages privés et collectifs', url: 'm' }, { titre: 'IWEPS WalStat, types de ménages', url: 't' }, { titre: 'IWEPS WalStat (Statbel), revenus nets imposables', url: 'r' }]);
  assert.equal(snap.echelles[0].ages['0-17'], 20); assert.equal(snap.echelles[0].taille, 2); assert.equal(snap.echelles[1].taille, null);
  const G = M.graphiquesDemo(snap);
  assert.deepEqual(G.map(g => g.id), ['ages', 'evol', 'menages', 'taille', 'revenus']);
  assert.deepEqual(G[4].series[0].valeurs, [24000, [24000, 30000]], 'zone : écart entre communes, pas de moyenne inventée');
  assert.ok(M.svgBarres(G[0]).startsWith('<svg'));
  const C = M.pourComite({ snap, prix: { lignes: [{ type: 'appartements', lib: 'Appartements', annee: 2023, n: 8, p25: 1, p50: 230000, p75: 3, faible: true }], source: { titre: 'IWEPS prix', url: 'p' } }, peb: { par: { 2024: { Appartement: 10 } }, source: { titre: 'PEB', url: 'x' } }, loc: { commune: 'Namur', ins: '92094' }, date: '2026-11-29' });
  const D = C.blocs.find(b => b.id === 'demographie');
  assert.equal(D.faits.find(f => f.cle === 'population').valeur, 1000); assert.ok(D.faits.every(f => f.source && f.source.libelle));
  assert.equal(D.graphiques.find(g => g.id === 'revenus').series[0].valeurs[1], null); assert.ok(/24 000 € à 30 000 €/.test(D.graphiques.find(g => g.id === 'revenus').note.replace(/\s/g, ' ')));
  assert.ok(C.blocs.find(b => b.id === 'prix').faits[0].libelle.includes('échantillon faible'));
  assert.equal(C.blocs.find(b => b.id === 'concurrence').faits[0].valeur, 10);
  assert.equal(M.pourComite({ snap: null, ech: 'HTTP 500', loc: { commune: 'X' } }).blocs[0].indisponible, 'HTTP 500');
  console.log('✓ graphiques démographiques et bloc « comité » sourcé (op.marche)');
}
