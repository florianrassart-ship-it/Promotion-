// Onglet Foncier et négociation (cahier § 19), critères de recette :
// prix maximum repris du bilan (scénario retenu), écart en rouge, offre qui expire dans 7 jours dans « À faire aujourd'hui »,
// condition SOL proposée dès qu'une parcelle est en ZACC, dates de compromis et d'acte en rappels.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/foncier.cjs
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8776);
const U = 'http://localhost:8776/', step = t => console.log('✓ ' + t);
const T = s => s.replace(/[\u00a0\u202f]/g, " ");
const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); await ctx.route(/geoservices\.wallonie\.be|odwb|statbel/, r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#tableau', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  const id = await p.evaluate(() => { const DB = window.TerralisDB;
    const o = DB.createOpportunite({ parcelles: [{ capakey: '92322D0020/00_000', libelle: 'D 20', commune: 'Namur', surface: 1771, origine: 'zone-test' }, { capakey: '92322D0030/00_000', libelle: 'D 30', commune: 'Namur', surface: 5683, origine: 'zone-test' }] });
    const op = DB.createOperation({ nom: 'Contrôle foncier', opportunites: [o.id] });
    DB.saveContact({ type: 'proprietaire', nom: 'Propriétaire test', parcelles: [{ capakey: '92322D0020/00_000', droit: 'pp', part: '1/1' }], rgpd: { source: 'contact direct', dateCollecte: '2026-11-20', baseLegale: 'interet_legitime' } });
    return op.id; });
  await p.goto(U + `#projets/${id}/negociation`); await p.waitForSelector('#opFoncB [data-ms]');
  let t = T(await p.textContent('#opFoncB'));
  assert.ok(/Propriétaire test/.test(t) && /Pleine propriété 1\/1/.test(t) && /contact direct/.test(t), 'propriétaire lié avec droit, part et source');
  assert.ok(/0 parcelle sur 2 en discussion/.test(t), 'résumé initial : ' + t.slice(0, 160));
  await p.selectOption('[data-ms="92322D0020/00_000"]', 'discussion'); await p.waitForTimeout(150);
  t = T(await p.textContent('#fSum')); assert.ok(/1 parcelle sur 2 en discussion ou plus avancée · 1 771 m² sur 7 454 m²/.test(t), 'résumé : ' + t);
  step('propriétaires et maîtrise : propriétaire lié, statut par parcelle, résumé « 1 parcelle sur 2 · 1 771 m² sur 7 454 m² »');

  const pm1 = T(await p.textContent('#nPmc'));
  await p.fill('#nPd', '5000000'); await p.locator('#nPd').blur(); await p.waitForTimeout(200);
  assert.ok(await p.locator('#nEc.neg').count() === 1 && /dépasse/.test(await p.textContent('#nPrix')), 'écart en rouge si prix demandé > maximum');
  step(`prix maximum calculé ${pm1}, écart en rouge et alerte quand le prix demandé dépasse le maximum`);
  await p.goto(U + `#projets/${id}/bilan`); await p.waitForSelector('#pbSc');
  await p.selectOption('#pbM', 'cout'); await p.waitForTimeout(200);
  await p.goto(U + `#projets/${id}/negociation`); await p.waitForSelector('#nPmc');
  const pm2 = T(await p.textContent('#nPmc')); assert.notEqual(pm2, pm1, 'le prix maximum suit le bilan retenu');
  assert.ok(/marge sur coût de revient/.test(T(await p.textContent('#nPrix')))); step(`méthode du bilan changée (marge sur coût de revient) : prix maximum mis à jour, ${pm1} → ${pm2}`);

  assert.equal(await p.locator('[data-oc="sol"]').isChecked(), true, 'condition SOL cochée (ZACC)');
  assert.ok(/proposée : 92322D0020\/00_000 : 36 % en ZACC/.test(T(await p.textContent('.conds'))), 'raison affichée');
  assert.equal(await p.locator('[data-oc="voisines"]').isChecked(), true); assert.equal(await p.locator('[data-oc="financement"]').isChecked(), false);
  assert.ok(/à valider par votre notaire ou votre avocat/.test(await p.textContent('#opFoncC')));
  step('conditions suspensives : SOL proposée car D 20 est à 36 % en ZACC, assemblage proposé (2 parcelles), mention notaire');
  await p.fill('#oM', '250000'); await p.fill('#oV', iso(5)); await p.selectOption('#oS', 'envoyee'); await p.click('#oOk'); await p.waitForTimeout(200);
  t = T(await p.textContent('#ofT')); assert.ok(/250 000 €/.test(t) && /schéma d’orientation local/.test(t), 'offre au tableau : ' + t);
  const task = await p.evaluate(id => window.TerralisDB.load().operations[id].taches.find(x => x.auto && x.auto.startsWith('offre:')), id);
  assert.equal(task.echeance, iso(-2), 'rappel 7 jours avant la validité');
  assert.equal(await p.evaluate(id => window.TerralisDB.isDone(window.TerralisDB.load().operations[id], { t: 'Offre transmise' }), id), true, 'case « Offre transmise » cochée seule');
  await p.goto(U + '#tableau-de-bord'); await p.waitForSelector('.todo');
  assert.ok(/Offre du .* expire le/.test(await p.textContent('.todo')), 'rappel dans « À faire aujourd\'hui »');
  step('offre envoyée valable 5 jours : rappel 7 jours avant, visible dans « À faire aujourd\'hui », case « Offre transmise » cochée');
  await p.goto(U + `#projets/${id}/negociation`); await p.waitForSelector('#ofT [data-os]');
  await p.selectOption('#ofT [data-os]', 'acceptee'); await p.waitForTimeout(150);
  assert.equal(await p.evaluate(id => window.TerralisDB.load().operations[id].taches.filter(x => x.auto && x.auto.startsWith('offre:')).length, id), 0, 'offre acceptée : rappel retiré');
  step('offre acceptée : le rappel d\'expiration est retiré');

  await p.fill('#cpD', iso(-1)); await p.locator('#cpD').blur(); await p.waitForTimeout(150);
  await p.fill('#cpL', iso(60)); await p.locator('#cpL').blur(); await p.waitForTimeout(150);
  await p.fill('#cpP', iso(90)); await p.locator('#cpP').blur(); await p.waitForTimeout(150);
  const rp = await p.evaluate(id => window.TerralisDB.load().operations[id].taches.filter(x => x.auto).map(x => x.auto + '=' + x.echeance), id);
  assert.deepEqual(rp.sort(), [`compromis:actePrevue=${iso(90)}`, `compromis:dateLimiteCS=${iso(60)}`]);
  step('compromis et acte : date limite des conditions et acte prévu deviennent des rappels');

  await p.click('#fEch'); await p.waitForSelector('#feS'); await p.fill('#feS', 'Appel : accord sur le principe'); await p.click('#feOk'); await p.waitForTimeout(200);
  assert.ok(/Propriétaire test/.test(await p.textContent('#opFoncC .tl')) && /accord sur le principe/.test(await p.textContent('#opFoncC .tl')));
  assert.equal(await p.evaluate(() => window.TerralisDB.contacts()[0].echanges[0].dossier.startsWith('op:'), null), true);
  step('échanges du projet : « Noter un échange » depuis l\'onglet, lié au projet et à la fiche contact');
  const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(ov <= 0, 'débordement ' + ov);
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Foncier : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
