// Tests du stockage des dossiers : persistance, opportunités multi-parcelles, opérations, historique, simulations, négociation.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

vm.runInThisContext(readFileSync(new URL('../web/js/db.js', import.meta.url), 'utf8'));
const DB = globalThis.TerralisDB;
let disk = null; const backend = { read: () => disk, write: s => { disk = s; } };
DB.useBackend(backend);

const p1 = { capakey: '92322D0015/00_000', commune: 'Namur', surface: 1420, source: 'SPW CADMAP 2025', date: '2026-11-28' };
const p2 = { capakey: '92322D0019/00_000', commune: 'Namur', surface: 800, source: 'SPW CADMAP 2025', date: '2026-11-28' };
const p3 = { capakey: '92039A0108/00K000', commune: 'Namur', surface: 2500, source: 'SPW CADMAP 2025', date: '2026-11-28' };

// Test 1 : enregistrer une parcelle comme opportunité.
const o = DB.createOpportunite({ parcelles: [p1] });
assert.equal(o.statut, 'nouvelle');
assert.equal(DB.oppsOfParcelle(p1.capakey).length, 1);

// Test 2 : quitter et revenir (nouvelle lecture depuis le stockage).
DB.useBackend(backend);
assert.equal(Object.keys(DB.load().opportunites).length, 1, 'opportunité retrouvée après rechargement');
assert.equal(DB.parcelle(p1.capakey).surface, 1420);

// Test 3 et 4 : créer une opération et y ajouter plusieurs parcelles.
const op = DB.createOperation({ nom: 'Jambes Myosotis', opportunites: [o.id] });
DB.addParcellesToOpportunite(o.id, [p2]);
const o2 = DB.createOpportunite({ parcelles: [p3] });
DB.addOpportuniteToOperation(op.id, o2.id);
assert.deepEqual(DB.operationParcelles(op.id).sort(), [p1.capakey, p2.capakey, p3.capakey].sort());
assert.equal(DB.load().opportunites[o.id].statut, 'convertie');
assert.equal(DB.load().opportunites[o.id].surface, 2220);

// Avancement = éléments réellement accomplis. « Parcelles sélectionnées » se coche seule (le projet a des parcelles).
assert.equal(DB.progress(DB.load().operations[op.id]).done, 1);
assert.equal(DB.etapeOf(DB.load().operations[op.id]).t, 'Prospection');
DB.setCheck(op.id, 'prospection', 1, true);
DB.setJalon(op.id, 'prospection', true);
const pr = DB.progress(DB.load().operations[op.id]);
assert.equal(pr.done, 3);
assert.equal(DB.etapeOf(DB.load().operations[op.id]).t, 'Qualification', 'étape = première phase non terminée');
assert.equal(DB.load().operations[op.id].phases[0].statut, 'terminee');

// Test 6 : enregistrer une simulation et retrouver la précédente.
DB.saveSimulation(op.id, { scenario: 'B', methode: 'ca', hypotheses: { prixAppart: 3800 }, resultat: { L: 1000000 } });
DB.saveSimulation(op.id, { scenario: 'B', methode: 'ca', hypotheses: { prixAppart: 4000 }, resultat: { L: 1300000 } });
const sims = DB.load().operations[op.id].simulations;
assert.equal(DB.isDone(DB.load().operations[op.id], { t: 'Bilan promoteur enregistré', fait: false }), true, 'case liée à une simulation enregistrée');
assert.equal(sims.length, 2);
assert.equal(sims[1].hypotheses.prixAppart, 3800, 'la version 1 reste intacte');
assert.equal(sims[0].version, 2);

// Test 7 : enregistrer une offre d'achat et retrouver l'historique.
DB.addNegoEvent(op.id, { date: '2026-12-01', type: 'offre', montant: 900000, par: 'Nous' });
DB.addNegoEvent(op.id, { date: '2026-12-05', type: 'contre_offre', montant: 1050000, par: 'Vendeur' });
DB.useBackend(backend);
const ev = DB.load().operations[op.id].negociation.evenements;
assert.deepEqual(ev.map(e => e.montant), [900000, 1050000]);
assert.ok(DB.load().operations[op.id].historique.some(h => /Offre/.test(h.action)));

// Tâches et journal.
const t = DB.addTache(op.id, { titre: 'Demander les renseignements urbanistiques', phase: 'qualification', echeance: '2026-12-10' });
DB.setTache(op.id, t.id, { fait: true });
assert.equal(DB.progress(DB.load().operations[op.id]).done, 6, '3 + bilan enregistré + offre transmise (automatiques) + tâche');
assert.ok(DB.load().journal.length > 5);

// Export / import.
const dump = DB.exportJSON();
DB._reset(); assert.equal(Object.keys(DB.load().operations).length, 0);
DB.importJSON(dump); assert.equal(Object.keys(DB.load().operations).length, 1);
assert.throws(() => DB.importJSON('{"x":1}'));
console.log('dossiers : tous les tests passent');
