// Contacts et tâches (cahier § 10) : propriétaire avec source et date obligatoires, échange avec prochaine action → tâche
// visible au tableau de bord et en rouge si en retard, « ne plus contacter », demande d'extrait cadastral préparée.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/contacts.cjs
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8776);
const U = 'http://localhost:8776/', step = t => console.log('✓ ' + t);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.route(/geoservices\.wallonie\.be|odwb|statbel/, r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#contacts', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  const op = await p.evaluate(() => { const DB = window.TerralisDB; const o = DB.createOpportunite({ parcelles: [{ capakey: '92322D0030/00_000', libelle: 'D 30', commune: 'Namur', surface: 5683, origine: 'zone-test' }] }); return DB.createOperation({ nom: 'Projet contacts', opportunites: [o.id] }).id; });
  await p.click('#ctNew'); await p.fill('#cNo', 'Dupont'); await p.fill('#gSrc', ''); await p.click('#cOk');
  assert.ok(await p.isVisible('text=la source et la date de collecte sont obligatoires'), 'propriétaire sans source refusé');
  await p.fill('#gSrc', 'Extrait cadastral (essai)'); await p.click('#cOk'); await p.waitForSelector('text=Historique des échanges');
  step('propriétaire : source et date de collecte obligatoires');
  const hier = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  await p.selectOption('#eDo', 'op:' + op); await p.fill('#eSu', 'Premier appel'); await p.fill('#ePa', 'Rappeler M. Dupont'); await p.fill('#ePe', hier); await p.click('#eOk');
  await p.waitForSelector('.todo :text("Rappeler M. Dupont")'); assert.ok(await p.isVisible('.todo .neg:has-text("Rappeler M. Dupont")'), 'tâche en retard en rouge');
  await p.locator('a:has-text("Projet Projet contacts")').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => { throw new Error('dossier lié'); });
  step('échange noté avec prochaine action : tâche créée, en rouge car en retard, dossier lié');
  await p.goto(U + '#tableau-de-bord'); await p.waitForSelector('text=Rappeler M. Dupont'); step('la tâche apparaît dans « À faire aujourd\'hui »');
  await p.goto(U + '#taches'); await p.waitForSelector('h3.neg:has-text("En retard")'); await p.click('#tkV [data-tk]'); await p.waitForTimeout(150);
  assert.equal(await p.evaluate(() => window.TerralisDB.tachesG()[0].fait), true); step('page Tâches : groupes, tâche cochée faite');
  // ne plus contacter
  const cid = await p.evaluate(() => window.TerralisDB.contacts()[0].id);
  await p.goto(U + '#contacts/' + cid); await p.click('#cEdit'); await p.check('#gNpc'); await p.click('#cOk'); await p.waitForSelector('text=ne plus être contacté');
  assert.ok(await p.isDisabled('#eOk'), 'plus d\'échange possible'); step('« ne plus contacter » : bandeau et échanges bloqués');
  await p.goto(U + `#projets/${op}/site`); await p.click('#exB'); await p.waitForSelector('#exT'); assert.ok((await p.textContent('#exT')).includes('92322D0030/00_000'));
  step('demande d\'extrait cadastral préparée : références listées, demande faite par l\'utilisateur');
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Contacts et tâches : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
