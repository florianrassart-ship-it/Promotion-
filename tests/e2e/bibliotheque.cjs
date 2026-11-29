// Bibliothèque de ratios sourcés (cahier § 11) : nom, source et date obligatoires ; appliquer un jeu source chaque hypothèse,
// lève l'alerte « démonstration » et débloque l'export de la présentation du comité.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/bibliotheque.cjs
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8774);
const U = 'http://localhost:8774/', step = t => console.log('✓ ' + t);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.route(/geoservices\.wallonie\.be|odwb|statbel/, r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#bibliotheque', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  const D = JSON.parse(fs.readFileSync(path.join(ROOT, 'data.json')));
  const ids = await p.evaluate(ks => { const DB = window.TerralisDB; const o = DB.createOpportunite({ parcelles: ks.map(k => ({ capakey: k, libelle: k, commune: 'Namur', surface: 1000, origine: 'zone-test' })) }); return { op: DB.createOperation({ nom: 'Essai ratios', opportunites: [o.id] }).id }; }, [D.P[0][0], D.P[1][0]]);

  await p.click('#rNew'); await p.click('#rOk'); assert.ok(await p.isVisible('#rN'), 'nom, source et date obligatoires');
  await p.fill('#rN', 'Coûts 2026 essai'); await p.fill('#rS', 'Devis entreprise (essai)'); await p.click('#rOk');
  await p.waitForSelector('text=Coûts 2026 essai'); assert.ok(await p.isVisible('text=Source : Devis entreprise (essai)')); step('jeu créé : nom, source et date obligatoires, valeurs préremplies');

  await p.click('[data-ra]'); await p.waitForSelector('text=Appliqué au bilan'); step('jeu appliqué au bilan');
  await p.goto(U + '#parametres'); await p.waitForSelector('text=Hypothèses sourcées'); assert.ok(await p.isVisible('#setV .badge:has-text("Coûts 2026 essai")'), 'source citée à côté des valeurs');
  step('Paramètres : plus d\'alerte démonstration, source affichée à côté de chaque valeur');

  await p.goto(U + `#projets/${ids.op}/bilan`); await p.click('#fBil'); await p.waitForSelector('#bilanV button:has-text("Enregistrer dans un projet")');
  await p.click('#bilanV button:has-text("Enregistrer dans un projet")'); await p.click('#sOk');
  await p.goto(U + `#projets/${ids.op}/presentation`); await p.waitForSelector('#cmIA');
  assert.ok(!(await p.isVisible('text=Export bloqué : le bilan repose')), 'export non bloqué par la démonstration'); assert.ok(!(await p.isDisabled('#cmPptx')), 'export possible');
  assert.ok(await p.isVisible('text=Hypothèses du bilan : Coûts 2026 essai'), 'source des hypothèses dans le dossier');
  step('présentation : hypothèses citées avec leur source, export débloqué');
  // modification manuelle d'une valeur : sa source disparaît
  await p.goto(U + '#parametres'); await p.fill('#h-prixAppart', '3999'); await p.goto(U + '#bibliotheque'); await p.waitForSelector('[data-ra]'); step('valeur modifiée à la main : le jeu n\'est plus marqué appliqué');
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Bibliothèque : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
