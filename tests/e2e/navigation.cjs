// Cahier des charges § 2 : menu, adresses (#tableau-de-bord, #pipeline/{id}, #projets/{id}/{onglet}, #parcelles/{capakey}), raccourcis « / », N, Échap,
// tableau de bord (à faire aujourd'hui, activité, entonnoir, démarrage) et création complète d'un projet.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/navigation.cjs [dossier_captures]
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web'), OUT = process.argv[2] || null;
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8772);
const U = 'http://localhost:8772/', step = t => console.log('✓ ' + t);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.route(/geoservices\.wallonie\.be/, r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#tableau-de-bord', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  for (const t of ['Trouver', 'Suivre', 'Pipeline', 'Projets', 'Analyse rapide']) assert.ok(await p.isVisible(`#sb >> text=${t}`), 'menu : ' + t);
  assert.equal(await p.locator('#selChip').count(), 0, 'badge « parcelle active » retiré');
  assert.ok(await p.isVisible('text=Pour démarrer') && await p.isVisible('text=À faire aujourd\'hui') && await p.isVisible('text=Entonnoir'), 'tableau de bord');
  step('menu Trouver / Suivre, badge retiré, tableau de bord (à faire, entonnoir, démarrage)');

  // N : nouveau projet, nom obligatoire
  await p.keyboard.press('n'); await p.waitForSelector('#nOp'); await p.click('#nOk');
  assert.ok(await p.isVisible('#nOp'), 'nom obligatoire');
  await p.fill('#nOp', 'Projet navigation'); await p.fill('#nResp', 'F. R.'); await p.selectOption('#nEt', 'qualification');
  const demain = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10); await p.fill('#nCom', demain); await p.fill('#nProg', '6 maisons'); await p.fill('#nNote', 'Première visite faite');
  await p.click('#nOk'); await p.waitForSelector('#opTabs');
  const op = await p.evaluate(() => Object.values(window.TerralisDB.load().operations)[0]);
  assert.equal(op.nom, 'Projet navigation'); assert.equal(op.phases[0].statut, 'terminee'); assert.equal(await p.evaluate(id => window.TerralisDB.etapeOf(window.TerralisDB.load().operations[id]).t, op.id), 'Qualification', 'étape déduite des phases'); assert.equal(op.responsable, 'F. R.'); assert.equal(op.dateComite, demain); assert.equal(op.description, '6 maisons'); assert.equal(op.notes[0].texte, 'Première visite faite');
  assert.equal(await p.locator('#opTabs a').count(), 9, '9 onglets');
  assert.equal(await p.evaluate(() => new Set([...document.querySelectorAll('#opTabs a')].map(a => Math.round(a.getBoundingClientRect().top))).size), 1, '9 onglets sur une ligne à 1280 px');
  step('raccourci N : formulaire complet, nom obligatoire, projet créé avec phase de départ, comité, programme et note ; étape déduite des phases');

  // Abandon : motif obligatoire
  await p.click('#opAb'); await p.waitForSelector('#abM'); await p.click('#abOk'); assert.ok(await p.isVisible('#abM'), 'motif obligatoire');
  await p.fill('#abM', 'Prix vendeur trop élevé'); await p.click('#abOk'); await p.waitForTimeout(150);
  assert.equal(await p.evaluate(id => window.TerralisDB.load().operations[id].motifAbandon, op.id), 'Prix vendeur trop élevé'); step('abandon avec motif obligatoire');
  await p.click('#opAb'); await p.waitForTimeout(100); assert.equal(await p.evaluate(id => window.TerralisDB.load().operations[id].etape, op.id), '', 'projet repris');

  // adresses du cahier
  await p.goto(U + `#projets/${op.id}/bilan`); await p.waitForSelector('#opTabs a.on'); assert.equal(await p.textContent('#opTabs a.on'), 'Bilan');
  await p.goto(U + `#projets/${op.id}/faisabilite`); await p.waitForTimeout(150); assert.equal(await p.textContent('#opTabs a.on'), 'Bilan', 'ancien onglet redirigé');
  await p.goto(U + '#parcelles/92322D0030/00_000'); await p.waitForSelector('text=Parcelle D 30');
  await p.goto(U + '#pipeline'); await p.waitForSelector('#oppV h1:has-text("Pipeline")');
  assert.equal(await p.getAttribute('#sb a.nl.on', 'href'), '#pipeline');
  step('adresses #projets/{id}/{onglet}, #parcelles/{capakey}, #pipeline ; anciens liens redirigés');

  // tableau de bord : comité visé dans les 7 jours
  await p.goto(U + '#tableau-de-bord'); await p.waitForSelector('text=Comité visé'); step('le comité visé apparaît dans « À faire aujourd\'hui »');
  if (OUT) await p.screenshot({ path: path.join(OUT, 'tableau-de-bord.png'), fullPage: true });

  // / et Échap
  await p.keyboard.press('/'); assert.equal(await p.evaluate(() => document.activeElement.id), 'gq');
  await p.keyboard.press('Escape'); assert.notEqual(await p.evaluate(() => document.activeElement.id), 'gq'); step('raccourcis « / » et Échap');
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Navigation : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(async e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
