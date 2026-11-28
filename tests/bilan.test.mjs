// Vérifie les quatre méthodes du bilan promoteur : la marge obtenue doit égaler la cible.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

vm.runInThisContext(readFileSync(new URL('../web/js/calc.js', import.meta.url), 'utf8'));
const C = globalThis.TerralisCalc, h = C.H0;
const p = { A: 2400, hab: 1, built: 0, front: 32 };
const S = C.scenarios(p, h);
for (const k of ['A', 'B', 'C']) assert.ok(S[k].n > 0, `scénario ${k}`);
assert.ok(S.D.na, 'D sans objet sur terrain nu');

const b = C.bilan(S.B, 'ca', h);
assert.ok(b.L > 0);
assert.ok(Math.abs(b.marge / b.ca - h.margeCA) < 1e-9, 'marge sur CA');
const c = C.bilan(S.B, 'cout', h);
assert.ok(Math.abs(c.marge / c.PR - h.margeCout) < 1e-9, 'marge sur coût');
const r = C.bilan(S.B, 'res', h);
assert.ok(Math.abs(r.marge - h.margeAbs) < 1e-6, 'marge en montant');
const e = C.bilan(S.B, 'roe', h);
assert.ok(Math.abs(e.marge / e.PR - h.roe * h.fondsPropres) < 1e-9, 'rentabilité des fonds propres');
// Sensibilité : +10 % de coûts fait baisser le prix maximum.
assert.ok(C.bilan(S.B, 'ca', h, 0.10, 0).L < b.L);
console.log('bilan : tous les tests passent');
