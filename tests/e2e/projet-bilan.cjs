// Bilan dans l'onglet projet (cahier § 18) sur la parcelle de contrôle D 30, valeurs de démonstration :
// prix maximum 29 459 € (scénario B, marge 15 % du CA), bilan direct au prix maximum = marge 98 398 €, version enregistrée.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/projet-bilan.cjs
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8775);
const U = 'http://localhost:8775/', step = t => console.log('✓ ' + t);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.route(/geoservices\.wallonie\.be|odwb|statbel/, r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#tableau', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  const id = await p.evaluate(() => { const DB = window.TerralisDB; const o = DB.createOpportunite({ parcelles: [{ capakey: '92322D0030/00_000', libelle: 'D 30', commune: 'Namur', surface: 5683, origine: 'zone-test' }] }); return DB.createOperation({ nom: 'Contrôle D 30', opportunites: [o.id] }).id; });
  await p.goto(U + `#projets/${id}/bilan`); await p.waitForSelector('#pbLive .kpi');
  const txt = await p.textContent('#pbLive');
  assert.ok(/29\s?459 €/.test(txt.replace(/ | /g, ' ')), 'prix maximum D 30 : ' + txt.slice(0, 200));
  assert.equal(await p.locator('#pbLive table.sens tr').first().locator('th').count(), 6, 'sensibilité : 5 colonnes de prix');
  step('onglet Bilan : prix maximum D 30 = 29 459 € (B, marge 15 % du CA), sensibilité 5 × 4');
  await p.fill('#pbL', '29459'); await p.press('#pbL', 'Enter'); await p.waitForTimeout(200); await p.locator('#pbL').blur(); await p.waitForTimeout(200);
  const t2 = (await p.textContent('#pbLive')).replace(/ | /g, ' ');
  assert.ok(/Marge98 39\d €/.test(t2.replace(/\s+(?=€)/g, ' ').replace(/Marge\s+/, 'Marge')), 'bilan direct : marge ' + t2.match(/Marge[^·]*/));
  step('bilan direct au prix de 29 459 € : marge de 98 39x € (15 % du CA)');
  await p.click('#pbSave'); await p.waitForTimeout(200);
  assert.equal(await p.evaluate(id => window.TerralisDB.load().operations[id].simulations.length, id), 1); step('version enregistrée depuis l\'onglet');
  await p.selectOption('#pbSc', 'D').catch(() => {}); assert.equal(await p.evaluate(() => document.querySelector('#pbSc option[value="D"]').disabled), true, 'D sans objet non sélectionnable');
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Bilan projet : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
