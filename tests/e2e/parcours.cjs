// Parcours de bout en bout dans un vrai navigateur (Playwright) : tests 1 à 7 et 9 du cahier des charges.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/parcours.cjs [dossier_captures]
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const rec = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/spw_recorded.json')));
const OUT = process.argv[2] || null;
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => {
  if (q.url.startsWith('/api/spw')) { const k = q.url.replace('/api/spw/arcgis/rest/services', ''); if (k in rec) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(rec[k]); } r.writeHead(404); return r.end('{}'); }
  const f = path.join(ROOT, q.url.split('?')[0].split('#')[0].replace(/^\/$/, '/index.html'));
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); });
}).listen(8767);
const U = 'http://localhost:8767/';
const ok = [];
const step = (n, t) => { ok.push(`✓ ${n}. ${t}`); console.log(`✓ ${n}. ${t}`); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const shot = async n => { if (OUT) await p.screenshot({ path: path.join(OUT, n + '.png'), fullPage: true }); };
  const clickParcel = async (i, mod) => {
    const box = await p.evaluate(i => { const el = document.querySelector(`#map path[data-i="${i}"]`); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, i);
    // le centre du rectangle peut tomber hors d'une parcelle concave : on cherche un point qui touche la parcelle
    const pt = await p.evaluate(([i, x, y]) => { const el = document.querySelector(`#map path[data-i="${i}"]`); const r = el.getBoundingClientRect();
      for (let k = 0; k < 400; k++) { const px = r.x + r.width * ((k % 20) + .5) / 20, py = r.y + r.height * (Math.floor(k / 20) + .5) / 20; const h = document.elementFromPoint(px, py); if (h && h.dataset && h.dataset.i == i) return { x: px, y: py }; } return { x, y }; }, [i, box.x, box.y]);
    if (mod) await p.keyboard.down('Shift'); await p.mouse.click(pt.x, pt.y); if (mod) await p.keyboard.up('Shift');
  };
  await p.goto(U + '#carte/zone', { waitUntil: 'networkidle' });
  await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  // choisir trois parcelles visibles et entièrement dans le cadre
  const idx = await p.evaluate(() => { const W = innerWidth, H = innerHeight; return [...document.querySelectorAll('#map path[data-i]')].map(e => ({ i: +e.dataset.i, r: e.getBoundingClientRect() })).filter(o => o.r.x > 260 && o.r.right < W - 400 && o.r.y > 200 && o.r.bottom < H - 140 && o.r.width > 25 && o.r.height > 25).slice(0, 3).map(o => o.i); });
  assert.equal(idx.length, 3, 'trois parcelles cliquables');

  // Test 1
  await clickParcel(idx[0]);
  await p.click('#pFoot button:has-text("Enregistrer")');
  await p.waitForTimeout(200);
  let n = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('terralis-db-v1')).opportunites).length);
  assert.equal(n, 1); step(1, 'Parcelle sélectionnée sur la carte et enregistrée comme opportunité');
  await shot('01-carte-opportunite');

  // Test 2
  await p.close(); const p2 = await ctx.newPage(); p2.on('pageerror', e => errs.push(e.message));
  await p2.goto(U + '#opportunites', { waitUntil: 'networkidle' });
  assert.equal(await p2.locator('#oppList tbody tr').count(), 1); step(2, 'Page fermée puis rouverte : l\'opportunité est toujours là');

  // Test 3
  await p2.click('#oppList tbody tr'); await p2.waitForSelector('#toOp'); await p2.click('#toOp');
  await p2.waitForSelector('#opTabs'); assert.match(p2.url(), /#op\/op_/); const opUrl = p2.url(); step(3, 'Opération créée à partir de l\'opportunité');
  if (OUT) await p2.screenshot({ path: path.join(OUT, '03-dossier.png'), fullPage: true });

  // Test 4 : sélection multiple sur la carte puis rattachement à l'opération existante
  await p2.goto(U + '#carte/zone'); await p2.waitForTimeout(300);
  const cp = async (i, mod) => { const pt = await p2.evaluate(i => { const el = document.querySelector(`#map path[data-i="${i}"]`); const r = el.getBoundingClientRect(); for (let k = 0; k < 400; k++) { const px = r.x + r.width * ((k % 20) + .5) / 20, py = r.y + r.height * (Math.floor(k / 20) + .5) / 20; const h = document.elementFromPoint(px, py); if (h && h.dataset && h.dataset.i == i) return { x: px, y: py }; } }, i); if (mod) await p2.keyboard.down('Shift'); await p2.mouse.click(pt.x, pt.y); if (mod) await p2.keyboard.up('Shift'); };
  await cp(idx[1]); await cp(idx[2], true); await p2.waitForTimeout(150);
  assert.match(await p2.textContent('#quick'), /2 parcelles/);
  if (OUT) await p2.screenshot({ path: path.join(OUT, '04-selection-multiple.png') });
  await p2.click('#pFoot button:has-text("Opération")'); await p2.click('dialog .res li');
  await p2.waitForSelector('#opTabs');
  const nParc = await p2.evaluate(() => { const d = JSON.parse(localStorage.getItem('terralis-db-v1')); const op = Object.values(d.operations)[0]; return op.opportunites.flatMap(id => d.opportunites[id].parcelles).length; });
  assert.equal(nParc, 3); step(4, 'Deux parcelles ajoutées par sélection multiple à la même opération (3 parcelles au total)');

  // Test 5 et 6 : bilan sur l'ensemble, modification, enregistrement de deux versions, restauration
  await p2.click('#opTabs a:has-text("Bilan")'); await p2.waitForSelector('#fBil'); await p2.click('#fBil');
  await p2.waitForSelector('#heroV, #hero .big'); await p2.waitForTimeout(400);
  const v1 = await p2.textContent('#hero .big');
  await p2.click('button:has-text("Enregistrer dans une opération")'); await p2.fill('#sL', 'Prix de base'); await p2.click('#sOk'); await p2.waitForTimeout(200);
  await p2.$eval('#dP', e => { e.value = 10; e.dispatchEvent(new Event('input')); }); await p2.waitForTimeout(450);
  const v2 = await p2.textContent('#hero .big'); assert.notEqual(v1, v2); step(5, `Hypothèse modifiée (prix de vente +10 %) : prix maximum recalculé (${v1.trim()} → ${v2.trim()})`);
  await p2.click('button:has-text("Enregistrer dans une opération")'); await p2.fill('#sL', 'Prix +10 %'); await p2.click('#sOk'); await p2.waitForTimeout(200);
  await p2.goto(opUrl.replace(/\/?$/, '') + '/faisabilite'); await p2.waitForTimeout(300);
  assert.equal(await p2.locator('[data-rs]').count(), 2);
  if (OUT) await p2.screenshot({ path: path.join(OUT, '06-versions.png'), fullPage: true });
  await p2.locator('[data-rs]').nth(1).click(); await p2.waitForSelector('#hero .big'); await p2.waitForTimeout(450);
  assert.equal((await p2.textContent('#hero .big')).trim(), v1.trim()); step(6, 'Deux simulations enregistrées ; la première restaurée redonne exactement le même prix maximum');

  // Test 7 : offre d'achat et historique
  await p2.goto(opUrl.replace(/\/?$/, '') + '/negociation'); await p2.waitForSelector('#nAdd');
  await p2.selectOption('#nT', 'offre'); await p2.fill('#nM', '650000'); await p2.fill('#nP', 'Nous'); await p2.fill('#nX', 'Offre sous condition d\'obtention du permis'); await p2.click('#nAdd');
  await p2.reload({ waitUntil: 'networkidle' }); await p2.waitForSelector('ul.tl.nego');
  assert.match(await p2.textContent('ul.tl.nego'), /650\s?000/);
  await p2.goto(opUrl.replace(/\/?$/, '') + '/historique'); await p2.waitForTimeout(200);
  assert.match(await p2.textContent('#opBody'), /Négociation : Offre/); step(7, 'Offre d\'achat enregistrée, retrouvée après rechargement et inscrite à l\'historique');
  if (OUT) await p2.screenshot({ path: path.join(OUT, '07-historique.png'), fullPage: true });

  // Test 9 : les sources affichées correspondent aux données utilisées
  await p2.goto(opUrl.replace(/\/?$/, '') + '/foncier'); await p2.waitForTimeout(200);
  const t = await p2.textContent('#opBody'); assert.match(t, /SPW \(CADMAP 2025/); assert.match(t, /28\/11\/2026/);
  step(9, 'Le dossier cite pour chaque parcelle la source (SPW, CADMAP 2025…) et la date des données enregistrées');

  // Analyse en direct (réponses SPW enregistrées) puis enregistrement avec constats
  await p2.goto(U + '#tableau'); await p2.fill('#gq', 'Rue du Palais 5, Verviers'); await p2.press('#gq', 'Enter');
  await p2.waitForSelector('button:has-text("Enregistrer comme opportunité")'); await p2.click('button:has-text("Enregistrer comme opportunité")');
  await p2.waitForSelector('#oSt'); assert.match(await p2.textContent('#oppV'), /SPW en direct/); step('+', 'Parcelle de Verviers (analyse en direct) enregistrée avec ses constats sourcés');
  if (OUT) await p2.screenshot({ path: path.join(OUT, '10-opportunite-direct.png'), fullPage: true });
  await p2.goto(U + '#opportunites'); await p2.waitForTimeout(200); if (OUT) await p2.screenshot({ path: path.join(OUT, '11-opportunites.png'), fullPage: true });
  await p2.click('#oppSeg button[data-v="kanban"]'); await p2.waitForTimeout(200); if (OUT) await p2.screenshot({ path: path.join(OUT, '12-kanban.png'), fullPage: true });
  await p2.goto(opUrl); await p2.waitForTimeout(200); await p2.locator('[data-ck]').first().check(); await p2.waitForTimeout(150);
  if (OUT) await p2.screenshot({ path: path.join(OUT, '13-phases.png'), fullPage: true });

  assert.deepEqual(errs, [], 'aucune erreur JavaScript');
  console.log(`\n${ok.length} vérifications passées, aucune erreur JavaScript.`);
  await b.close(); srv.close();
})().catch(async e => { console.error('ÉCHEC :', e.message); srv.close(); process.exit(1); });
