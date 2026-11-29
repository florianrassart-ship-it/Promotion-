import assert from 'assert/strict';
import { parse, normCapa } from '../web/js/importcsv.js';
assert.equal(normCapa('92322 d 0030/00 _000'), '92322D0030/00_000');
let r = parse('CaPaKey;Note\n92322D0030/00_000;apporteur X\n92322D0020/00_000;\n');
assert.equal(r.lignes.length, 2); assert.equal(r.lignes[0].capakey, '92322D0030/00_000'); assert.equal(r.lignes[0].note, 'apporteur X'); assert.equal(r.lignes[0].n, 2);
r = parse('92322D0030/00_000\n92322D0020/00_000'); assert.deepEqual(r.lignes.map(l => l.capakey), ['92322D0030/00_000', '92322D0020/00_000']);
r = parse('Rue,Numéro,Code postal,Commune\n"Rue de Fer",25,5000,Namur\n'); assert.equal(r.lignes[0].adresse, 'Rue de Fer 25, 5000 Namur'); assert.equal(r.lignes[0].capakey, null);
r = parse('Adresse\tRemarque\nRue de Fer 25, 5000 Namur\tvu sur place'); assert.equal(r.lignes[0].adresse, 'Rue de Fer 25, 5000 Namur'); assert.equal(r.lignes[0].note, 'vu sur place');
console.log('import CSV : tous les tests passent');
