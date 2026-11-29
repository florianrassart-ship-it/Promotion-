// Onglet Planning (cahier § 20 A), critères de recette : date d'offre reprise sans ressaisie, décalage des jalons dépendants proposé,
// chronologie lisible avec 13 jalons sur 3 ans, jalon dépassé dans « À faire aujourd'hui ».
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/planning.cjs
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8777);
const row = nom => P.locator('table.plan tbody tr').filter({ has: P.locator('td:first-child', { hasText: nom }) });
let P;
const U = 'http://localhost:8777/', step = t => console.log('✓ ' + t);
const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.route(/geoservices\.wallonie\.be|odwb|statbel/, r => r.abort());
  const p = await ctx.newPage(); P = p; const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#tableau', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  const id = await p.evaluate(() => { const DB = window.TerralisDB;
    const o = DB.createOpportunite({ parcelles: [{ capakey: '92322D0030/00_000', libelle: 'D 30', commune: 'Namur', surface: 5683, origine: 'zone-test' }] });
    return DB.createOperation({ nom: 'Contrôle planning', opportunites: [o.id] }).id; });
  await p.evaluate(id => { localStorage.setItem('terralis-plvue', JSON.stringify('liste')); window.TerralisDB.saveOffre(id, { date: '2026-12-15', montant: 200000, statut: 'envoyee' }); }, id);
  await p.goto(U + `#projets/${id}/planning`); await p.waitForSelector('table.plan');
  assert.equal(await p.locator('table.plan tbody tr').count(), 13, '13 jalons par défaut');
  const offre = row('Offre remise');
  assert.equal(await offre.locator('[data-jf="reelle"]').inputValue(), '2026-12-15'); assert.equal(await offre.locator('[data-jf="reelle"]').isDisabled(), true);
  assert.ok(/repris : tableau des offres/.test(await offre.textContent()));
  assert.equal(await row('Schéma d’orientation local').locator('[data-jn]').isChecked(), false, 'SOL applicable : D 30 à 96 % en ZACC');
  step('13 jalons par défaut ; la date de l\'offre (tableau des offres) apparaît sans ressaisie ; SOL retenu (D 30 à 96 % en ZACC)');

  const set = async (nom, f, v) => { const i = row(nom).locator(`[data-jf="${f}"]`); await i.fill(v); await i.dispatchEvent('change'); await p.waitForTimeout(120); };
  await set('Dépôt de la demande de permis', 'prevue', '2027-06-01'); await set('Permis délivré', 'prevue', '2027-11-01'); await set('Fin du délai de recours', 'prevue', '2027-12-15');
  await set('Dépôt de la demande de permis', 'prevue', '2027-07-01');
  await p.waitForSelector('#jdY'); assert.ok(/Permis délivré, Fin du délai de recours/.test(await p.textContent('#dlg')), 'dépendants listés');
  await p.click('#jdY'); await p.waitForTimeout(200);
  assert.equal(await row('Permis délivré').locator('[data-jf="prevue"]').inputValue(), '2027-12-01');
  assert.equal(await row('Fin du délai de recours').locator('[data-jf="prevue"]').inputValue(), '2028-01-14');
  step('décaler le dépôt de 30 jours propose de décaler les jalons qui en dépendent : permis et fin de recours décalés de 30 jours');

  await set('Réunion de projet avec la commune', 'prevue', iso(-3));
  await p.goto(U + '#tableau-de-bord'); await p.waitForSelector('.todo'); assert.ok(/Jalon : Réunion de projet avec la commune/.test(await p.textContent('.todo')));
  step('jalon dépassé sans date réelle : dans « À faire aujourd\'hui »');

  await p.evaluate(id => { const DB = window.TerralisDB; const op = DB.load().operations[id]; const js = DB.jalons(op); js.forEach((j, i) => { j.na = false; j.prevue = `20${27 + Math.floor(i / 5)}-${String(1 + (i * 2) % 12).padStart(2, '0')}-10`; if (j.periode) j.fin = `20${27 + Math.floor(i / 5)}-${String(1 + (i * 2 + 3) % 12).padStart(2, '0')}-10`; }); DB.setJalonPlan(id, js[0].id, {}); localStorage.setItem('terralis-plvue', JSON.stringify('chrono')); }, id);
  await p.goto(U + `#projets/${id}/planning`); await p.waitForSelector('svg.chrono');
  const g = await p.evaluate(() => { const s = document.querySelector('svg.chrono'); const r = s.getBoundingClientRect(); const lab = [...s.querySelectorAll('text.cl')].map(t => t.getBoundingClientRect()); const ov = lab.some((a, i) => lab.some((c, k) => k !== i && Math.abs(a.y - c.y) < a.height - 1)); return { w: r.width, n: s.querySelectorAll('path').length, labels: lab.length, ov, fs: parseFloat(getComputedStyle(s.querySelector('text.cl')).fontSize) * r.width / 1000 }; });
  assert.equal(g.n, 13); assert.equal(g.labels, 13); assert.equal(g.ov, false, 'libellés superposés'); assert.ok(g.fs >= 10, 'texte lisible : ' + g.fs.toFixed(1) + ' px');
  await p.screenshot({ path: process.argv[2] || '/tmp/planning.png', fullPage: false });
  step(`chronologie avec 13 jalons sur ~3 ans : 13 losanges, libellés sans chevauchement, texte à ${g.fs.toFixed(1)} px`);
  const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(ov <= 0, 'débordement ' + ov);
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Planning : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
