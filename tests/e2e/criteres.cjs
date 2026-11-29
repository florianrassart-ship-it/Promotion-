// Recherche par critères : critères → recherche sur une commune → terrains retenus → détail, simulation,
// analyse complète enchaînée, opportunité, recherche enregistrée. Services du SPW simulés (tests/fixtures/prospect_mock.mjs).
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/criteres.cjs [dossier_captures]
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web'), OUT = process.argv[2] || null;
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8779);
const U = 'http://localhost:8779/', step = t => console.log('✓ ' + t);
(async () => {
  const M = await import(path.join(__dirname, '../fixtures/prospect_mock.mjs'));
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route(/geoservices\.wallonie\.be/, r => r.abort());
  await ctx.route(/\/api\/spw\//, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(M.answerFor(r.request().url())) }));
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#criteres', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  assert.ok(await p.isVisible('#sb >> text=Recherche par critères'), 'entrée de menu');
  await p.waitForFunction(() => document.querySelectorAll('#crComL option').length === 2);
  assert.ok(await p.isVisible('text=Aucune recherche lancée'));
  step('menu « Recherche par critères », liste des communes chargée depuis le plan parcellaire');

  await p.fill('#crCom', 'commune d\'essai'); await p.fill('#crSmin', '1000');
  await p.click('#crGo'); await p.waitForSelector('table.prospect tbody tr[data-k]');
  const keys = await p.$$eval('table.prospect tbody tr[data-k]', t => t.map(r => r.dataset.k));
  assert.deepEqual(keys, ['99999A0001/00A000', '99999A0006/00A000']);
  const txt = await p.textContent('#crOut');
  assert.match(txt, /Commune d'essai : 2 terrains retenus/); assert.match(txt, /Parcelles de la commune\s*plan parcellaire 2025\s*11/);
  assert.match(txt, /prix max/); assert.match(txt, /€/); assert.match(txt, /Hypothèses|hypothèses de démonstration/);
  assert.ok(await p.isVisible('tr[data-k="99999A0006/00A000"] >> text=BDES') && await p.isVisible('tr[data-k="99999A0006/00A000"] >> text=Permis d\'urbanisation'));
  step('recherche : entonnoir 11 → 2 terrains retenus, points d\'attention (BDES, permis), prix max, alerte hypothèses de démonstration');
  if (OUT) await p.screenshot({ path: path.join(OUT, 'criteres-resultats.png'), fullPage: true });

  await p.check('#crEx'); assert.equal(await p.locator('table.prospect tbody tr[data-k]').count(), 4);
  assert.ok(await p.isVisible('tr[data-k="99999A0002/00A000"] >> text=Exclue')); await p.uncheck('#crEx');
  step('les parcelles exclues s\'affichent à la demande, avec leur motif');

  await p.click('tr[data-k="99999A0001/00A000"] td:nth-child(2)'); await p.waitForSelector('tr.detail');
  const d = await p.textContent('tr.detail');
  assert.match(d, /Score : 75 \/ 100/); assert.match(d, /Recommandation de développement/); assert.match(d, /logements\/ha/); assert.match(d, /Bâtiments cadastraux : 0/);
  step('détail d\'un terrain : barème du score, programme recommandé avec densité, contraintes relevées');

  await p.click('tr.detail [data-act="simu"]'); await p.waitForFunction(() => location.hash === '#bilan'); await p.waitForTimeout(300); if (errs.length) console.log(errs);
  assert.match(await p.textContent('#bilanV'), /99999A0001\/00A000 issu de la recherche par critères/);
  assert.match(await p.textContent('#bilanV'), /3\s?000 m²/);
  step('« Simuler dans le bilan » : le bilan promoteur s\'ouvre sur ce terrain');
  await p.evaluate(() => { location.hash = 'criteres'; }); await p.waitForSelector('table.prospect tbody tr[data-k]');

  await p.click('#crAna'); await p.waitForFunction(() => document.querySelectorAll('table.prospect tbody tr[data-k] .badge.st-ok, table.prospect tbody tr[data-k] td:last-child .badge').length >= 2, null, { timeout: 15000 });
  await p.waitForSelector('text=Après l\'analyse complète : ordre de priorité');
  assert.match(await p.textContent('#crOut'), /Rien de bloquant détecté|À approfondir avec la commune|Analyse incomplète|Contrainte forte/);
  step('analyse complète enchaînée sur les premiers terrains, verdict par terrain et ordre de priorité');
  if (OUT) await p.screenshot({ path: path.join(OUT, 'criteres-analyse.png'), fullPage: true });

  await p.reload({ waitUntil: 'networkidle' }); await p.waitForSelector('table.prospect tbody tr[data-k]');
  assert.ok(await p.isVisible('text=Après l\'analyse complète : ordre de priorité'), 'résultat conservé dans le navigateur');
  step('dernier résultat et analyses conservés après rechargement');

  await p.click('#crSave'); await p.waitForSelector('[data-rs="0"]'); assert.match(await p.textContent('[data-rs="0"]'), /Commune d'essai · ≥ 1\s?000 m²/);
  step('recherche enregistrée, relançable en un clic');

  await p.click('tr[data-k="99999A0001/00A000"] td:nth-child(2)'); await p.click('tr.detail [data-act="opp"]');
  await p.waitForFunction(() => /^#pipeline\//.test(location.hash) || /^#opp\//.test(location.hash));
  const db = await p.evaluate(() => JSON.parse(localStorage.getItem('terralis-db-v1') || '{}'));
  const rec = db.parcelles && db.parcelles['99999A0001/00A000']; assert.ok(rec, 'parcelle enregistrée');
  assert.equal(rec.origine, 'prospection-criteres'); assert.ok(rec.snap.recommandation && rec.snap.recommandation.prixMax > 0); assert.ok(rec.constats && rec.constats.length);
  step('« Enregistrer comme opportunité » : la parcelle part au pipeline avec sa recommandation et ses constats sourcés');

  const ov = await p.evaluate(async () => { location.hash = 'criteres'; await new Promise(r => setTimeout(r, 300)); return document.documentElement.scrollWidth - innerWidth; });
  assert.ok(ov <= 0, 'pas de débordement horizontal à 1280 px : ' + ov);
  assert.deepEqual(errs, []);
  step('aucun débordement à 1280 px, aucune erreur JavaScript');
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
