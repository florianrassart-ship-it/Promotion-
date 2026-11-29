// Base en ligne (migration 0004) depuis Paramètres, contre un faux Supabase : configuration, connexion, création de société,
// premier envoi de l'espace, synchronisation des changements, rechargement au démarrage.
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const ROOT = path.join(__dirname, '../../web');
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html')); fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); }); }).listen(8782);
const U = 'http://localhost:8782/', step = t => console.log('✓ ' + t);
const ORG = 'aaaaaaaa-0000-0000-0000-000000000001'; const S = { orgs: [], version: 0, donnees: null };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.route(/geoservices|odwb|statbel|api\/spw/, r => r.abort());
  await ctx.route(/abcd1234\.supabase\.co/, r => { const q = r.request(); const u = q.url().replace('https://abcd1234.supabase.co', ''); const body = q.postData() ? JSON.parse(q.postData()) : null;
    const ok = j => r.fulfill({ contentType: 'application/json', body: JSON.stringify(j) });
    if (u.startsWith('/auth/v1/token')) return ok({ access_token: 'T', refresh_token: 'R', expires_in: 3600, user: { id: 'u1', email: body.email } });
    if (u.startsWith('/rest/v1/rpc/creer_organisation')) { S.orgs.push({ organisation_id: ORG, role: 'admin', organisations: { nom: body.p_nom } }); return ok(ORG); }
    if (u.startsWith('/rest/v1/membres')) return ok(S.orgs);
    if (u.startsWith('/rest/v1/espaces')) return ok(S.donnees ? [{ donnees: S.donnees, version: S.version, maj_le: new Date().toISOString() }] : []);
    if (u.startsWith('/rest/v1/rpc/enregistrer_espace')) { if (body.p_version !== S.version) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: '40001', message: 'conflit' }) }); S.version++; S.donnees = body.p_donnees; return ok(S.version); }
    return r.fulfill({ status: 404, body: '{}' }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#tableau', { waitUntil: 'networkidle' }); await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'networkidle' });
  await p.evaluate(() => window.TerralisDB.createOpportunite({ parcelles: [{ capakey: '92322D0030/00_000', surface: 5683 }] }));
  await p.goto(U + '#parametres'); await p.waitForSelector('#clU');
  assert.ok(/Non active/.test(await p.textContent('#cloudB')));
  await p.fill('#clU', 'https://exemple.com'); await p.fill('#clK', 'ANON'); await p.click('#clSave'); await p.waitForTimeout(150);
  assert.equal(await p.evaluate(() => localStorage.getItem('terralis-cloud')), null, 'adresse non Supabase refusée');
  await p.fill('#clU', 'https://abcd1234.supabase.co'); await p.click('#clSave'); await p.waitForSelector('#clE');
  await p.fill('#clE', 'test@exemple.be'); await p.fill('#clP', 'secret-test'); await p.click('#clIn'); await p.waitForSelector('#clNew');
  step('configuration (adresse Supabase vérifiée) et connexion');
  await p.fill('#clNew', 'Société test'); await p.click('#clCreate'); await p.waitForSelector('#clGo');
  await p.click('#clGo'); await p.waitForSelector('#clOk'); assert.ok(/est vide/.test(await p.textContent('#dlg'))); await p.click('#clOk');
  await p.waitForFunction(() => /Synchronisée/.test(document.querySelector('#cloudB').textContent), null, { timeout: 5000 });
  assert.equal(S.version, 1); assert.equal(Object.keys(S.donnees.opportunites).length, 1);
  step('société créée ; premier envoi : les dossiers du navigateur partent dans l\'espace en ligne (version 1)');
  await p.evaluate(() => window.TerralisDB.createOpportunite({ parcelles: [{ capakey: '92322D0020/00_000', surface: 1771 }] }));
  await p.waitForFunction(() => true); await p.waitForTimeout(2200); assert.equal(S.version, 2); assert.equal(Object.keys(S.donnees.opportunites).length, 2);
  step('un changement local est envoyé automatiquement (version 2)');
  S.donnees.opportunites = {}; S.version = 3; // modification faite ailleurs
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(800);
  assert.equal(await p.evaluate(() => Object.keys(window.TerralisDB.load().opportunites).length), 0, 'au démarrage, l\'espace en ligne fait foi');
  step('au démarrage, l\'espace est rechargé depuis la base en ligne');
  assert.deepEqual(errs, [], 'aucune erreur JavaScript : ' + errs.join(' | '));
  console.log('Base en ligne : toutes les vérifications passent, aucune erreur JavaScript.');
  await b.close(); srv.close();
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
