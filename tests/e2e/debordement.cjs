// Cahier des charges § 3.1 et § 28 : aucun débordement horizontal de 1280 à 1920 px, sur toutes les pages et les 9 onglets projet.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/debordement.cjs
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '../../web');
const rec = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/spw_recorded.json')));
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => {
  if (q.url.startsWith('/api/spw')) { const k = q.url.replace('/api/spw/arcgis/rest/services', ''); if (k in rec) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(rec[k]); } r.writeHead(404); return r.end('{}'); }
  const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html'));
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); });
}).listen(8771);
const U = 'http://localhost:8771/';
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  let fails = 0, n = 0;
  for (const w of [1280, 1440, 1920]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 900 } });
    await ctx.route(/geoservices\.wallonie\.be/, r => r.abort()); // fond de carte externe : hors test
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(U + '#tableau', { waitUntil: 'networkidle' });
    const ids = await p.evaluate(() => { const DB = window.TerralisDB; DB._reset(); const o = DB.createOpportunite({ parcelles: [{ capakey: '92322D0030/00_000', surface: 5683, commune: 'Namur', origine: 'zone-test' }] }); const op = DB.createOperation({ nom: 'Contrôle débordement', opportunites: [o.id] }); return { o: o.id, op: op.id }; });
    const tabs = ['apercu', 'site', 'urbanisme', 'marche', 'bilan', 'negociation', 'planning', 'presentation', 'journal'];
    const pages = ['tableau', 'carte', 'carte/zone', 'carte/wallonie', 'opportunites', 'opp/' + ids.o, 'opp/' + ids.o + '/comite', 'operations', 'analyse', 'simulateur', 'bilan', 'parametres', 'bibliotheque', 'contacts', 'taches', 'veille', 'veille/suivies', 'veille/recherches', 'criteres', ...tabs.map(t => `op/${ids.op}/${t}`)];
    const bad = [];
    for (const pg of pages) {
      await p.goto(U + '#' + pg); await p.waitForTimeout(200); n++;
      const o = await p.evaluate(() => {
        const W = document.documentElement.clientWidth, sw = document.documentElement.scrollWidth;
        const offenders = [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > W + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('svg') && !e.closest('dialog'); }).slice(0, 3).map(e => e.tagName + '#' + e.id + ' ' + Math.round(e.getBoundingClientRect().right));
        const inner = [...document.querySelectorAll('.scroll, table, pre, .formula, .optabs')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.tagName + '.' + e.className + ' ' + e.scrollWidth + '>' + e.clientWidth).slice(0, 3);
        return { sw, W, offenders, inner };
      });
      if (o.sw > o.W || o.offenders.length || o.inner.length) bad.push(pg + ' ' + JSON.stringify(o));
    }
    if (errs.length) bad.push('erreurs JavaScript : ' + errs.join(' | '));
    fails += bad.length;
    console.log(`${bad.length ? '✗' : '✓'} ${w} px : ${pages.length} pages${bad.length ? '\n  ' + bad.join('\n  ') : ', aucun débordement'}`);
    await ctx.close();
  }
  await b.close(); srv.close();
  if (fails) { console.log(`ÉCHEC : ${fails} débordement(s)`); process.exit(1); }
  console.log(`Débordement : ${n} affichages contrôlés, aucun débordement horizontal.`);
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
