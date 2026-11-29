// Import en masse de parcelles (cahier § 29) : CSV de CaPaKey et d'adresses, vérification au cadastre (SPW simulé),
// lignes introuvables signalées et ignorées, doublons fusionnés, une opportunité par parcelle ou une seule qui les regroupe.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/import.cjs
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8779);
const U = 'http://localhost:8779/', step = t => console.log('✓ ' + t);
const ring = [[150000, 120000], [150050, 120000], [150050, 120040], [150000, 120040], [150000, 120000]]; // 2 000 m²
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.route(/odwb|statbel/, r => r.abort());
  await ctx.route(/\/api\/spw\/|geoservices\.wallonie\.be/, r => { const u = decodeURIComponent(r.request().url()); let features = [];
    if (/ICAR_ADR_PT/.test(u)) features = /'5000'/.test(u) ? [{ attributes: { RUE_NM: 'Rue de Fer', ADR_NUMERO: '25', CODE_POSTAL: '5000', COM_NM: 'Namur' }, geometry: { x: 185100, y: 128200 } }] : [];
    else if (/CADMAP_2025_PARCELLES\/MapServer\/0\/query/.test(u)) {
      if (/CAPAKEY='57081A0123\/00B000'/.test(u)) features = [{ attributes: { CAPAKEY: '57081A0123/00B000', NOM_COMMUNE: 'Tournai' }, geometry: { rings: [ring] } }];
      else if (/esriGeometryPoint/.test(u)) features = [{ attributes: { CAPAKEY: '92094A0456/00C000', NOM_COMMUNE: 'Namur' }, geometry: { rings: [ring] } }]; }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ features }) }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#tableau', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  const csv = path.join(os.tmpdir(), 'apporteur.csv');
  fs.writeFileSync(csv, 'CaPaKey;Adresse;Remarque\n92322D0030/00_000;;terrain du cousin\n57081 A 0123/00 B000;;\n;Rue de Fer 25, 5000 Namur;vu sur place\n99999Z9999/99_999;;\n92322D0030/00_000;;doublon\n');
  await p.goto(U + '#pipeline'); await p.click('button:has-text("Importer un CSV")'); await p.waitForSelector('#imT');
  await p.setInputFiles('#imF', csv); await p.waitForFunction(() => document.querySelector('#imT').value.length > 10);
  await p.click('#imGo'); await p.waitForFunction(() => /terminée/.test(document.querySelector('#imP').textContent), null, { timeout: 15000 });
  const t = (await p.textContent('#imR')).replace(/\s+/g, ' ');
  assert.ok(/Trouvée \(zone test\)/.test(t) && /57081A0123\/00B000/.test(t) && /Tournai/.test(t) && /92094A0456\/00C000/.test(t) && /Rue de Fer 25, 5000 Namur/.test(t), t.slice(0, 400));
  assert.ok(/CaPaKey introuvable/.test(t)); assert.ok(/3 parcelles distinctes sur 5 lignes · 1 non trouvée\(s\), ignorée\(s\) · 1 doublon\(s\)/.test(t), t.match(/\d+ parcelles distinctes[^O]*/)[0]);
  step('CSV de 5 lignes : CaPaKey de la zone test, CaPaKey hors zone (espaces tolérés), adresse ICAR → parcelle, ligne introuvable, doublon');
  await p.check('#imS'); await p.click('#imOk'); await p.waitForTimeout(300);
  const o = await p.evaluate(() => Object.values(window.TerralisDB.load().opportunites).map(o => ({ k: o.parcelles, s: o.source, n: o.note })));
  assert.equal(o.length, 3); assert.ok(o.every(x => x.s === 'Import CSV : apporteur.csv'));
  assert.ok(o.some(x => x.k[0] === '92322D0030/00_000' && x.n === 'terrain du cousin'));
  assert.equal(await p.evaluate(() => window.TerralisDB.suivies().length), 3);
  step('une opportunité par parcelle, source « Import CSV : apporteur.csv », remarque reprise, parcelles mises en veille');
  await p.evaluate(() => { localStorage.removeItem('terralis-db-v1'); }); await p.reload({ waitUntil: 'networkidle' });
  await p.goto(U + '#pipeline'); await p.click('button:has-text("Importer un CSV")'); await p.waitForSelector('#imT');
  await p.fill('#imT', '92322D0030/00_000\n92322D0020/00_000'); await p.click('#imGo'); await p.waitForFunction(() => /terminée/.test(document.querySelector('#imP').textContent));
  await p.check('[name=imM][value=groupe]'); await p.click('#imOk'); await p.waitForTimeout(300);
  const g = await p.evaluate(() => Object.values(window.TerralisDB.load().opportunites).map(o => o.parcelles));
  assert.deepEqual(g, [['92322D0030/00_000', '92322D0020/00_000']]);
  step('lignes collées, mode « une seule opportunité » : 1 opportunité avec les 2 parcelles');
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Import CSV : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
