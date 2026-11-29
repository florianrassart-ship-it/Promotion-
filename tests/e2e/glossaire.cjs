// Glossaire (cahier § 30) : termes annotés une fois par page (hors liens, boutons, champs), info-bulle au survol et au clavier, liste dans la Bibliothèque.
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8780);
const U = 'http://localhost:8780/', step = t => console.log('✓ ' + t);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.route(/geoservices\.wallonie\.be|odwb|statbel|api\/spw/, r => r.abort());
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#tableau', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  await p.goto(U + '#parcelles/92322D0030%2F00_000'); await p.waitForSelector('abbr.gl[data-t="ZACC"]', { timeout: 5000 });
  const st = await p.evaluate(() => { const a = [...document.querySelectorAll('#anaV abbr.gl')]; return { n: a.length, t: a.map(x => x.dataset.t), dup: a.length !== new Set(a.map(x => x.dataset.t)).size, inBad: a.some(x => x.closest('a,button,label,select,h1')) }; });
  assert.ok(st.n >= 2, JSON.stringify(st)); assert.equal(st.dup, false, 'un terme annoté une seule fois'); assert.equal(st.inBad, false);
  step(`analyse de D 30 : ${st.n} termes annotés (${st.t.join(', ')}), une fois chacun, jamais dans un lien ou un bouton`);
  await p.hover('#anaV abbr.gl[data-t="ZACC"]'); await p.waitForSelector('#glTip:not([hidden])');
  assert.ok(/Zone d’aménagement communal concerté/.test(await p.textContent('#glTip')));
  const box = await p.evaluate(() => { const r = document.querySelector('#glTip').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }); assert.ok(box, 'info-bulle dans la fenêtre');
  await p.mouse.move(5, 5); await p.waitForTimeout(100); assert.equal(await p.locator('#glTip').isHidden(), true);
  await p.focus('#anaV abbr.gl[data-t="ZACC"]'); assert.equal(await p.locator('#glTip').isHidden(), false);
  step('info-bulle au survol et au clavier, définition du cahier, dans la fenêtre');
  await p.goto(U + '#bibliotheque'); await p.waitForSelector('#glosL dt');
  assert.equal(await p.locator('#glosL dt').count(), 25); assert.equal(await p.locator('#glos abbr.gl').count(), 0);
  step('glossaire complet (25 termes) dans la Bibliothèque');
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Glossaire : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
