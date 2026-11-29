// Veille et alertes (cahier § 8), critères de recette : changement d'affectation après une mise à jour simulée → alerte « avant → après » ;
// une seule alerte par changement ; « Ajouter au pipeline » crée l'opportunité avec la source « Alerte » ; échéance de veille ; cloche et compteur.
// Le SPW est simulé : la 1re vérification pose l'empreinte (zone d'habitat), la 2e voit la parcelle passer en ZACC.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/veille.cjs
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8778);
const U = 'http://localhost:8778/', step = t => console.log('✓ ' + t);
const K = '92322D0020/00_000';
let zone = 'Zone d\'habitat';
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route(/odwb|statbel/, r => r.abort());
  await ctx.route(/\/api\/spw\/|geoservices\.wallonie\.be/, r => { const u = decodeURIComponent(r.request().url());
    const ring = [[185000, 128000], [185040, 128000], [185040, 128044], [185000, 128044], [185000, 128000]];
    let features = [];
    if (/CADMAP_2025_PARCELLES\/MapServer\/0\/query/.test(u)) features = [{ attributes: { CAPAKEY: K, NOM_COMMUNE: 'Namur', DIV_NOM: 'NAMUR 2 DIV', SECT: 'D' }, geometry: { rings: [ring] } }];
    else if (/PDS|PLAN_SECTEUR/i.test(u)) features = [{ attributes: { DESCRIPTION: zone, AFFECT: 'H01' } }];
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ features }) }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#tableau', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });

  await p.goto(U + '#veille/suivies'); await p.waitForSelector('#svK');
  await p.fill('#svK', K); await p.fill('#svR2', 'ZACC voisine à surveiller'); await p.click('#svAdd'); await p.waitForTimeout(150);
  assert.ok(/ZACC voisine à surveiller/.test(await p.textContent('#veV table')) && /pas encore vérifiée/.test(await p.textContent('#veV table')));
  step('parcelle suivie : raison, durée 6 mois, échéance');
  await p.click('#veGo'); await p.waitForFunction(() => /empreinte du/.test(document.querySelector('#veV').textContent), null, { timeout: 15000 });
  assert.equal(await p.evaluate(() => window.TerralisDB.alertes().length), 0, '1re vérification : référence, pas d\'alerte');
  step('1re vérification (SPW simulé) : empreinte posée, aucune alerte');
  zone = 'Zone d\'aménagement communal concerté';
  await p.click('#veGo'); await p.waitForFunction(() => window.TerralisDB.alertes().length > 0, null, { timeout: 15000 });
  await p.click('#veGo'); await p.waitForTimeout(1200);
  assert.equal(await p.evaluate(() => window.TerralisDB.alertes().length), 1, 'une seule alerte pour ce changement');
  await p.goto(U + '#veille'); await p.waitForSelector('ul.alerts');
  const t = await p.textContent('ul.alerts');
  assert.ok(/Affectation au plan de secteur modifié sur 92322D0020\/00_000/.test(t), t.slice(0, 200));
  assert.ok(/Zone d'habitat → Zone d'aménagement communal concerté/.test(t.replace(/\s+/g, ' ')), 'avant → après');
  assert.ok(/Source : SPW/.test(t)); assert.equal(await p.locator('ul.alerts li.unread').count(), 1);
  assert.equal((await p.textContent('#bellN')).trim(), '1'); assert.equal((await p.textContent('#cntVe')).trim(), '1');
  step('mise à jour simulée (habitat → ZACC) : une alerte « avant → après », sourcée, non lue en gras ; cloche et menu à 1');
  await p.click('[data-ap]'); await p.waitForTimeout(300);
  const o = await p.evaluate(() => Object.values(window.TerralisDB.load().opportunites)[0]);
  assert.equal(o.source, 'Alerte'); assert.deepEqual(o.parcelles, [K]); assert.ok(/#pipeline\//.test(p.url()) || /#opp\//.test(p.url()), p.url());
  assert.equal(await p.evaluate(() => window.TerralisDB.nonLues()), 0);
  step('« Ajouter au pipeline » : opportunité créée avec la source « Alerte », alerte marquée lue');

  await p.evaluate(K => { const s = window.TerralisDB.suivie(K); s.depuis = '2025-01-01'; s.echeance = '2025-07-01'; }, K);
  await p.goto(U + '#veille'); await p.waitForSelector('ul.alerts');
  assert.ok(/à réexaminer/.test(await p.textContent('ul.alerts')));
  await p.click('#vAll'); await p.waitForTimeout(150); assert.equal(await p.evaluate(() => window.TerralisDB.nonLues()), 0);
  step('échéance de veille atteinte : alerte « à réexaminer » ; « Tout marquer comme lu »');
  await p.goto(U + '#veille/suivies'); await p.waitForSelector('[data-sp]'); await p.selectOption('[data-sp]', '12'); await p.waitForTimeout(150);
  assert.equal(await p.evaluate(K => window.TerralisDB.suivie(K).duree, K), 18);
  await p.click('[data-sx]'); await p.waitForTimeout(150); assert.equal(await p.evaluate(K => window.TerralisDB.suivie(K), K), null);
  step('prolonger (+12 mois) puis arrêter le suivi');
  await p.goto(U + '#parcelles/92322D0030%2F00_000'); await p.waitForTimeout(600);
  await p.locator('section[data-view="analyse"] button:has-text("Suivre")').first().click(); await p.waitForSelector('#svOk'); await p.click('#svOk'); await p.waitForTimeout(200);
  assert.ok(await p.evaluate(() => !!window.TerralisDB.suivie('92322D0030/00_000')));
  step('suivre depuis l\'analyse d\'une parcelle');
  const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(ov <= 0, 'débordement ' + ov);
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Veille : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
