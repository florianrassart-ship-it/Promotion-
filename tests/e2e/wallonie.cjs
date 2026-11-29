// Carte de toute la Wallonie : images des couches demandées au Géoportail pour l'emprise visible, clic → parcelle via le relais.
// Les réponses du SPW sont simulées ici (images 1 px, une parcelle d'essai) : le test vérifie le câblage, pas les données.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/wallonie.cjs
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8773);
const U = 'http://localhost:8773/', step = t => console.log('✓ ' + t);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const ESSAI = { CAPAKEY: '62063B0123/00A000', NOM_COMMUNE: 'Commune d\'essai', DIV_NOM: 'Division d\'essai', SECT: 'B' };
const RING = [[234000, 148000], [234030, 148000], [234030, 148020], [234000, 148020], [234000, 148000]];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const exports = []; let queries = 0;
  await ctx.route(/geoservices\.wallonie\.be/, r => { exports.push(new URL(r.request().url())); r.fulfill({ status: 200, contentType: 'image/png', body: PNG }); });
  await ctx.route(/\/api\/spw\/.*CADMAP_2025_PARCELLES\/MapServer\/0\/query/, r => { queries++; r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ features: [{ attributes: ESSAI, geometry: { rings: [RING] } }] }) }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#prospection', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(600);
  assert.ok(await p.isVisible('#wal'), 'carte Wallonie par défaut'); assert.ok(!(await p.isVisible('#map')));
  const svcs = new Set(exports.map(u => u.pathname.split('/services/')[1].replace('/MapServer/export', '')));
  assert.ok(svcs.has('IMAGERIE/ORTHO_LAST') && svcs.has('AMENAGEMENT_TERRITOIRE/PDS'), 'fond et plan de secteur demandés : ' + [...svcs]);
  assert.ok(!svcs.has('PLAN_REGLEMENT/CADMAP_2025_PARCELLES'), 'parcelles masquées à l\'échelle régionale');
  const bb = exports[0].searchParams.get('bbox').split(',').map(Number); assert.ok(bb[0] < 42000 && bb[2] > 296000, 'emprise = toute la Wallonie');
  assert.equal(exports[0].searchParams.get('bboxSR'), '31370');
  step('vue de toute la Wallonie : photo aérienne et plan de secteur demandés au SPW pour l\'emprise affichée');

  exports.length = 0; await p.evaluate(() => walGoTo(234015, 148010, 0.3)); await p.waitForTimeout(600);
  assert.ok(exports.some(u => u.pathname.includes('CADMAP_2025_PARCELLES')), 'parcelles affichées au zoom');
  const c = await p.evaluate(() => { const e = document.querySelector('#wal').getBoundingClientRect(); return [e.x + e.width / 2, e.y + e.height / 2]; });
  await p.mouse.click(c[0], c[1]); await p.waitForSelector('#quick :text("62063B0123/00A000")');
  assert.equal(queries, 1); assert.ok(await p.isVisible('#quick :text("600 m²")'), 'surface calculée');
  assert.equal(await p.locator('#walSvg path').count(), 1, 'contour surligné');
  step('zoom de quartier : parcelles cadastrales affichées ; clic → parcelle trouvée, surface calculée, contour surligné');

  // couches
  await p.click('#tLayers'); await p.check('[data-wl="alea"]'); await p.waitForTimeout(400);
  assert.ok(exports.some(u => u.pathname.includes('EAU/ALEA_INOND')), 'couche aléa demandée'); step('couche « Aléa d\'inondation » activée depuis le panneau Couches');

  // analyse complète
  await p.click('#wAna'); await p.waitForSelector('#anaV'); assert.equal(await p.evaluate(() => location.hash), '#parcelles/62063B0123/00A000');
  step('« Analyse urbanistique complète » ouvre #parcelles/{capakey}');

  // bascule vers la zone test et retour
  await p.goto(U + '#prospection'); await p.click('#mapMode [data-mm="zone"]'); assert.ok(await p.isVisible('#map')); await p.click('#mapMode [data-mm="wal"]'); assert.ok(await p.isVisible('#wal'));
  step('bascule Toute la Wallonie / Zone test (score)');
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Carte Wallonie : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
