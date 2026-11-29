// Veille (cahier § 8) : empreinte, différences « avant → après », alerte unique par changement, échéances.
import assert from 'assert/strict';
import { empreinte, diff, titre, cle } from '../web/js/veille.js';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
globalThis.localStorage = { s: {}, getItem(k) { return this.s[k] ?? null; }, setItem(k, v) { this.s[k] = String(v); }, removeItem(k) { delete this.s[k]; } };
require('../web/js/db.js'); const DB = globalThis.TerralisDB;

const an = (pds, lot = []) => ({ surface_calculee_m2: 1771, couches: { pds: { objets: pds.map(d => ({ DESCRIPTION: d })) }, alea: { objets: [] }, bdes: { objets: [] }, lot: { objets: lot }, sol: { objets: [] } } });
const e1 = empreinte(an(['Zone d’habitat'])), e2 = empreinte(an(['Zone d’aménagement communal concerté']));
const d = diff(e1, e2);
assert.deepEqual(d, [{ attr: 'affectation', libelle: 'Affectation au plan de secteur', avant: 'Zone d’habitat', apres: 'Zone d’aménagement communal concerté' }]);
assert.equal(diff(e1, empreinte(an(['Zone d’habitat']))).length, 0, 'rien ne change');
const e3 = empreinte(an(['Zone d’habitat'], [{ CODECARTO: 'PU-123', LIBELLE: 'Les Prés' }]));
assert.equal(titre('B14X15', diff(e1, e3)), 'Nouveau permis d’urbanisation sur B14X15');
const sansPds = empreinte({ couches: { alea: { objets: [] } } }); assert.equal(diff(e1, sansPds).length, 0, 'couche en erreur : pas de faux changement');
const e4 = empreinte({ ...an(['Zone d’habitat']), surface_calculee_m2: 1780 }); assert.equal(diff(e1, e4).length, 0, 'surface : écart < 1 % ignoré');

DB.suivre('92322D0020/00_000', { raison: 'ZACC à surveiller', duree: 3, commune: 'Namur' });
const s = DB.suivie('92322D0020/00_000'); assert.equal(s.echeance > s.depuis, true);
const a1 = DB.alerter({ type: 'changement', cle: cle('K', d), capakey: '92322D0020/00_000', titre: 'x', detail: d });
const a2 = DB.alerter({ type: 'changement', cle: cle('K', d), capakey: '92322D0020/00_000', titre: 'x', detail: d });
assert.ok(a1); assert.equal(a2, null, 'une seule alerte par changement'); assert.equal(DB.nonLues(), 1);
assert.equal(DB.echeancesVeille(s.depuis).length, 0); assert.equal(DB.echeancesVeille(s.echeance).length, 1); assert.equal(DB.echeancesVeille(s.echeance).length, 0, 'échéance : une seule alerte');
DB.prolonger('92322D0020/00_000', 6); assert.equal(DB.suivie('92322D0020/00_000').duree, 9);
DB.marquerLues([a1.id]); assert.equal(DB.nonLues(), 1);
console.log('veille : tous les tests passent');
