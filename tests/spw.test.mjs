// Tests du client SPW sur des réponses réelles enregistrées le 28/11/2026 (tests/fixtures/spw_recorded.json).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as spw from '../web/js/spw.js';

const rec = JSON.parse(readFileSync(new URL('./fixtures/spw_recorded.json', import.meta.url)));
spw.setBase('/api/spw/arcgis/rest/services');
const fx = async (u) => { const k = u.replace('/api/spw/arcgis/rest/services', ''); if (!(k in rec)) throw new Error('pas enregistré : ' + k.slice(0, 120)); return new Response(rec[k]); };

assert.ok(spw.isCapakey('92322D0015/00_000'));
assert.ok(!spw.isCapakey('92322D0015'));
assert.deepEqual(spw.parseAddress('Rue du Palais 5, Verviers'), { rue: 'Rue du Palais', numero: '5', localite: 'Verviers' });

const adr = await spw.searchAddress('Rue du Palais 5, Verviers', fx);
assert.equal(adr.length, 1);
const p = await spw.parcelAtPoint(adr[0].x, adr[0].y, fx);
assert.equal(p.attributes.CAPAKEY, '63079D0347/00F002');
const an = await spw.analyseParcel(p, fx);
assert.equal(an.erreurs.length, 0);
const items = spw.resume(an);
assert.equal(items[0].cat, 'possible');
assert.match(items[0].texte, /Habitat/);
assert.ok(items.some(i => /63079-GCU-0001-01/.test(i.texte)));

const namur = await spw.parcelByCapakey('92322D0015/00_000', fx);
const an2 = await spw.analyseParcel(namur, fx);
assert.equal(an2.surface_calculee_m2, 1420);

const fer = await spw.searchAddress('rue de fer 1, namur', fx);
assert.equal(fer[0].RUE_NM, 'Rue de Fer', 'la correspondance exacte doit venir en premier');
console.log('client SPW : tous les tests passent');
