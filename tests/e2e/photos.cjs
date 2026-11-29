// Photos du site (cahier § 6), critères de recette : photo de téléphone placée sur le plan à l'endroit de la prise de vue,
// une seule couverture, vue aérienne générée avec les parcelles entourées et enregistrée dans la galerie.
// SPW simulé : projection GPS → Lambert 72 et image d'orthophoto.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/photos.cjs
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8781);
const U = 'http://localhost:8781/', step = t => console.log('✓ ' + t);
function exifSeg() { // APP1 Exif big-endian : date 2026:11:20 14:35, GPS 50°27'54"N 4°51'36"E
  const T = []; const t16 = n => T.push((n >> 8) & 255, n & 255); const t32 = n => T.push((n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255);
  const date = '2026:11:20 14:35:10\0'; T.push(0x4D, 0x4D); t16(42); t32(8);
  t16(2); t16(0x8769); t16(4); t32(1); t32(38); t16(0x8825); t16(4); t32(1); t32(56); t32(0);
  t16(1); t16(0x9003); t16(2); t32(date.length); t32(122); t32(0);
  t16(4); t16(1); t16(2); t32(2); T.push(78, 0, 0, 0); t16(2); t16(5); t32(3); t32(142); t16(3); t16(2); t32(2); T.push(69, 0, 0, 0); t16(4); t16(5); t32(3); t32(166); t32(0);
  while (T.length < 122) T.push(0); for (const c of date) T.push(c.charCodeAt(0));
  while (T.length < 142) T.push(0); for (const [n, d] of [[50, 1], [27, 1], [54, 1], [4, 1], [51, 1], [36, 1]]) { t32(n); t32(d); }
  const len = T.length + 8; return Buffer.from([0xFF, 0xE1, len >> 8, len & 255, 0x45, 0x78, 0x69, 0x66, 0, 0, ...T]);
}
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.route(/odwb|statbel/, r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#tableau', { waitUntil: 'networkidle' });
  const png = await p.screenshot({ clip: { x: 0, y: 0, width: 200, height: 150 } });
  let proj = null;
  await ctx.route(/\/api\/spw\/|geoservices\.wallonie\.be/, r => { const u = decodeURIComponent(r.request().url());
    if (/GeometryServer\/project/.test(u)) { proj = u; const D = globalThis.__D; return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ geometries: [{ x: D.x, y: D.y }] }) }); }
    if (/MapServer\/export/.test(u) && /f=image/.test(u)) return r.fulfill({ contentType: 'image/png', body: png });
    return r.abort(); });
  await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  const id = await p.evaluate(() => { const DB = window.TerralisDB; const o = DB.createOpportunite({ parcelles: [{ capakey: '92322D0030/00_000', libelle: 'D 30', commune: 'Namur', surface: 5683, origine: 'zone-test' }] }); return DB.createOperation({ nom: 'Photos', opportunites: [o.id] }).id; });
  // point simulé au centre de D 30 (coordonnées Lambert 72 absolues)
  { const d = require(path.join(ROOT, 'data.json')); const r = d.P.find(x => x[0] === '92322D0030/00_000'); let x = 0, y = 0; const pts = []; const e = r[17][0]; for (let i = 0; i < e.length; i += 2) { x += e[i]; y += e[i + 1]; pts.push([x / 2, y / 2]); }
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]); globalThis.__D = { x: (Math.min(...xs) + Math.max(...xs)) / 2 + d.m.x0, y: (Math.min(...ys) + Math.max(...ys)) / 2 + d.m.y0 }; }
  const jpg = Buffer.from(await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 320; c.height = 240; const g = c.getContext('2d'); g.fillStyle = '#6a8'; g.fillRect(0, 0, 320, 240); const bl = await new Promise(r => c.toBlob(r, 'image/jpeg', .9)); return [...new Uint8Array(await bl.arrayBuffer())]; }));
  const withExif = Buffer.concat([jpg.subarray(0, 2), exifSeg(), jpg.subarray(2)]);
  await p.goto(U + `#projets/${id}/site`); await p.waitForSelector('#phF', { state: 'attached' });
  await p.setInputFiles('#phF', [{ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: withExif }, { name: 'IMG_0002.jpg', mimeType: 'image/jpeg', buffer: jpg }]);
  await p.waitForSelector('.phgrid figure:nth-child(2)'); await p.waitForSelector('svg.phplan .pp');
  assert.ok(/transformation=15929/.test(proj) && /"x":4.86,"y":50.465/.test(proj), 'projection GPS demandée au SPW : ' + proj);
  const t = await p.textContent('.phgrid'); assert.ok(/GPS 50\.46500, 4\.86000/.test(t) && /Prise le 20\/11\/(20)?26 14:35/.test(t), t.slice(0, 300));
  const pos = await p.evaluate(() => { const s = document.querySelector('svg.phplan'); const c = s.querySelector('.pp circle'); const pth = s.querySelector('path'); const pt = s.createSVGPoint(); pt.x = +c.getAttribute('cx'); pt.y = +c.getAttribute('cy'); return pth.isPointInFill(pt); });
  assert.equal(pos, true, 'le point de la photo est dans la parcelle');
  assert.equal(await p.locator('svg.phplan .pp').count(), 1, 'seule la photo géolocalisée est placée');
  step('2 photos ajoutées ; date et GPS lus dans l\'EXIF, projetés en Lambert 72 par le SPW ; la photo géolocalisée est placée dans la parcelle sur le plan');
  await p.click('.phgrid figure:nth-child(1) [data-pc]'); await p.waitForTimeout(300);
  await p.click('.phgrid figure:nth-child(2) [data-pc]'); await p.waitForTimeout(300);
  assert.equal(await p.locator('.phgrid figure.cov').count(), 1); assert.equal(await p.locator('.phgrid figure:nth-child(2).cov').count(), 1);
  step('étoile « couverture » : une seule photo à la fois');
  await p.click('.phgrid figure:nth-child(2) [data-pm$="|-1"]'); await p.waitForTimeout(300);
  assert.ok(/IMG_0002/.test(await p.getAttribute('.phgrid figure:nth-child(1) img', 'alt')));
  await p.click('.phgrid figure:nth-child(1) img'); await p.waitForSelector('dialog.phfull[open] img'); await p.click('#pfX');
  step('réordonnancement et agrandissement plein écran');
  await p.fill('.phgrid figure:nth-child(1) [data-pl]', 'Vue depuis la rue'); await p.press('.phgrid figure:nth-child(1) [data-pl]', 'Tab'); await p.waitForTimeout(200);
  await p.click('#phA'); await p.waitForSelector('.phgrid figure:nth-child(3)', { timeout: 10000 });
  const g = await p.evaluate(async id => { const m = await import('./js/photos.js'); const l = await m.list(id); return l.map(x => ({ n: x.nom, e: x.etiquette, s: x.source || '', l: x.legende })); }, id);
  assert.equal(g[0].l, 'Vue depuis la rue'); const a = g.find(x => x.e === 'aerienne'); assert.ok(a && /ORTHO_LAST/.test(a.s), JSON.stringify(g));
  const red = await p.evaluate(async id => { const m = await import('./js/photos.js'); const x = (await m.list(id)).find(y => y.etiquette === 'aerienne'); const bm = await createImageBitmap(x.blob); const c = new OffscreenCanvas(bm.width, bm.height); const gg = c.getContext('2d'); gg.drawImage(bm, 0, 0); const d = gg.getImageData(0, 0, bm.width, bm.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 230 && d[i + 1] > 190 && d[i + 2] < 120) n++; return n; }, id);
  assert.ok(red > 500, 'contour des parcelles dessiné : ' + red);
  step('« Générer une vue aérienne » : orthophoto SPW, parcelles entourées, source citée, enregistrée dans la galerie');
  await p.locator('#phB').screenshot({ path: process.argv[2] || '/tmp/photos.png' });
  const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.ok(ov <= 0, 'débordement ' + ov);
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Photos : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
