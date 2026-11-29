// Parcours « Préparer le comité » dans un vrai navigateur : simulation enregistrée, écran de relecture, rédaction (API simulée),
// blocage sur chiffre inventé, correction, export .pptx, version enregistrée.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/comite.cjs [dossier_captures]
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict'), vm = require('vm');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '../../web');
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js/calc.js'), 'utf8'));
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js/comite.js'), 'utf8'));
const T = globalThis.TerralisComite;
const OUT = process.argv[2] || null;
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
let mode = 'non_configure', recu = null;
const srv = http.createServer((q, r) => {
  if (q.url.startsWith('/api/comite')) {
    let body = ''; q.on('data', c => body += c); q.on('end', () => {
      recu = { code: q.headers['x-terralis-code'], body: JSON.parse(body) };
      if (mode === 'non_configure') { r.writeHead(503, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ error: 'non_configure', message: 'Rédaction par IA non configurée sur ce serveur (clé API absente).' })); }
      const d = recu.body.dossier; const a = T.texteAuto(d);
      const texte = JSON.parse(JSON.stringify(a), (k, v) => (k === 'origine' ? 'ia' : v));
      for (const [k, x] of Object.entries(texte.champs)) { if (Array.isArray(x)) texte.champs[k] = x.filter(c => c.sources.length); else if (!x.sources.length) x.sources = ['S1']; }
      texte.risques = texte.risques.filter(c => c.sources.length);
      texte.champs.messages_cles[0] = { texte: 'Le marché local se vend à 4 321 €/m².', sources: ['S1'], origine: 'ia' };
      r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ texte, problemes: T.verifier(texte, d), modele: 'claude-opus-5-5' }));
    }); return;
  }
  const f = path.join(ROOT, q.url.split('?')[0].split('#')[0].replace(/^\/$/, '/index.html'));
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); });
}).listen(8768);
const U = 'http://localhost:8768/';
const step = t => console.log('✓ ' + t);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const shot = async n => { if (OUT) await p.screenshot({ path: path.join(OUT, n + '.png'), fullPage: true }); };
  await p.goto(U + '#tableau', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  const D = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json')));
  const ids = await p.evaluate(ks => { const DB = window.TerralisDB; const o = DB.createOpportunite({ parcelles: ks.map(k => ({ capakey: k, libelle: k, commune: 'Namur', surface: 1000, origine: 'zone-test', date: '2026-11-28' })) }); const op = DB.createOperation({ nom: 'Essai comité', opportunites: [o.id] }); return { o: o.id, op: op.id }; }, [D.P[0][0], D.P[1][0]]);

  // simulation enregistrée par le parcours normal
  await p.goto(U + `#op/${ids.op}/bilan`); await p.click('#fBil'); await p.waitForSelector('#bilanV button:has-text("Enregistrer dans un projet")');
  await p.click('#bilanV button:has-text("Enregistrer dans un projet")'); await p.click('#sOk');
  const nSim = await p.evaluate(id => window.TerralisDB.load().operations[id].simulations.length, ids.op); assert.equal(nSim, 1); step('simulation enregistrée dans l\'opération');

  await p.goto(U + `#op/${ids.op}/presentation`); await p.waitForSelector('#cmIA');
  assert.ok(await p.isVisible('text=Export bloqué : le bilan repose sur des valeurs de démonstration'), 'alerte démo');
  assert.ok(await p.isDisabled('#cmPptx'), 'export bloqué en démonstration'); step('hypothèses de démonstration : alerte et export PowerPoint bloqué');

  // ratios propres à la société (toutes les valeurs de démonstration remplacées), nouvelle simulation
  await p.evaluate(() => { const H = window.TerralisCalc.H0, h = {}; for (const [k, v] of Object.entries(H)) h[k] = typeof v === 'number' ? Math.round(v * 1.02 * 1e4) / 1e4 : v; localStorage.setItem('terralis-hyp', JSON.stringify(h)); });
  await p.goto(U + `#op/${ids.op}/bilan`); await p.reload({ waitUntil: 'networkidle' }); await p.click('#fBil'); await p.waitForSelector('#bilanV button:has-text("Enregistrer dans un projet")');
  await p.click('#bilanV button:has-text("Enregistrer dans un projet")'); await p.click('#sOk');
  await p.goto(U + `#op/${ids.op}/presentation`); await p.waitForSelector('#cmIA');
  assert.ok(!(await p.isVisible('text=Export bloqué : le bilan repose')), 'plus d\'alerte démo'); step('ratios de la société : plus de blocage démonstration');
  const prixMax = await p.evaluate(id => window.TerralisDB.load().operations[id].simulations[0].resultat.L, ids.op);
  // aperçu : une miniature par section ; sans données de marché, Démographie et Concurrence sont proposées mais décochées
  assert.equal(await p.locator('.cm-th').count(), T.SECTIONS.length, 'une miniature par section');
  assert.ok(!(await p.isChecked('[data-sec="demographie"]')) && await p.isChecked('[data-sec="bilan"]'), 'sections par défaut');
  assert.ok(await p.isVisible('text=Ouvrez l\'onglet Marché'), 'invitation à joindre le marché');
  // données du module Marché enregistrées sur l'opération (format pourComite) : reprises à l'affichage suivant
  const mk = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/marche_comite.json'), 'utf8'));
  await p.evaluate(([id, m]) => window.TerralisDB.updateOperation(id, { marche: m }, 'marché'), [ids.op, mk]);
  await p.goto(U + `#op/${ids.op}/apercu`); await p.goto(U + `#op/${ids.op}/presentation`); await p.waitForSelector('#cmIA');
  assert.ok(await p.isChecked('[data-sec="demographie"]') && await p.isChecked('[data-sec="concurrence"]'), 'marché joint : sections ajoutées');
  assert.ok(await p.locator('.cm-th:has([data-sec="demographie"]) svg').count() > 0, 'aperçu du graphique démographique');
  assert.ok((await p.inputValue('textarea[data-tx="lecture_demographie|"]')).includes('113 500'), 'texte automatique de démographie mis à jour');
  await p.uncheck('[data-sec="questions"]'); await p.waitForTimeout(100);
  assert.ok(!(await p.isChecked('[data-sec="questions"]')), 'section retirée');
  step('aperçu, choix des sections, démographie et marché joints');
  await shot('comite-1-relecture');

  // rédaction : serveur sans clé
  await p.click('#cmIA'); await p.fill('#cmCode', 'code-e2e'); await p.click('#cmCodeOk');
  await p.waitForSelector('#cmMsg :text("non configurée")'); assert.equal(recu.code, 'code-e2e'); assert.ok(!JSON.stringify(recu.body).includes('"plan"'), 'géométrie non envoyée');
  step('sans clé API : message clair, texte automatique conservé');

  // rédaction simulée avec un chiffre inventé : export bloqué
  mode = 'ok'; await p.click('#cmIA'); await p.waitForSelector('text=point(s) à corriger');
  assert.ok(await p.isDisabled('#cmPptx'), 'export bloqué'); assert.ok(await p.isVisible('text=Chiffre absent du dossier : 4 321')); step('chiffre inventé détecté, export bloqué');
  await shot('comite-2-blocage');
  const ta = p.locator('textarea[data-tx="messages_cles|0"]'); await ta.fill('Prix de marché non documenté dans le dossier.'); await ta.blur(); await p.waitForTimeout(150);
  assert.ok(!(await p.isDisabled('#cmPptx')), 'export débloqué après correction'); step('texte corrigé par l\'utilisateur : export débloqué');

  // export
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#cmPptx')]);
  const f = path.join(OUT || require('os').tmpdir(), 'comite-e2e.pptx'); await dl.saveAs(f);
  const out = JSON.parse(execFileSync('python3', [path.join(__dirname, '../pptx_check.py'), f], { encoding: 'utf8' }));
  const L = TerralisCalc.eur(prixMax), pg = t => out.texts.findIndex(x => x.includes(t));
  assert.ok(pg('Démographie et territoire') > 0 && out.charts[pg('Démographie et territoire')].length >= 1, 'page démographie avec graphiques');
  assert.equal(pg('Questions attendues du comité'), -1, 'section décochée absente');
  assert.ok(out.texts[pg('Bilan promoteur')].includes(prixMax > 0 ? L : 'non viable'), 'bilan du .pptx = simulation enregistrée');
  assert.ok(out.texts.every(t => !t.includes('VALEURS DE DÉMONSTRATION')), 'pas de bandeau démo');
  assert.ok(out.texts[out.slides - 1].includes('rédigé(s) par Claude'), 'origine des textes en annexe');
  step(`PowerPoint exporté : ${out.slides} pages selon les sections choisies, graphiques démographiques, prix maximum identique, origine des textes`);
  await p.waitForTimeout(200);
  const vers = await p.evaluate(id => window.TerralisDB.load().operations[id].comites.length, ids.op); assert.equal(vers, 1); step('version enregistrée dans l\'opération');
  await shot('comite-3-version');

  // depuis l'opportunité
  await p.goto(U + `#opp/${ids.o}`); await p.click('a:has-text("Préparer le comité")'); await p.waitForSelector('#cmIA'); step('bouton sur l\'opportunité');
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Parcours comité : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
