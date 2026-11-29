// Onglet Marché et programme (cahier § 9 et § 17) avec les sources publiques simulées :
// localisation SPW, fichiers Statbel préparés (témoins), IWEPS/iMio/PEB/permis unique (ODWB), lotissements SPW.
// Vérifie : sources et années affichées, échantillon faible, « Utiliser comme hypothèse » avec la source dans le Bilan,
// références de l'équipe, et aucun débordement à 1280 px.
// Usage : PW=$(npm root -g)/playwright CHROME=/usr/bin/google-chrome node tests/e2e/marche.cjs
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert/strict');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '../../web'), SB = fs.mkdtempSync(path.join(os.tmpdir(), 'sbe-'));
execFileSync('node', [path.join(__dirname, '../../scripts/statbel.mjs'), path.join(__dirname, '../fixtures/statbel'), SB]);
const J = o => JSON.stringify(o);
const ring = [[185290, 128590], [185310, 128590], [185310, 128610], [185290, 128610], [185290, 128590]];
function spw(u) {
  if (/CADMAP_2025_PARCELLES/.test(u)) return /outSR=4326/.test(u) ? { features: [{ attributes: {}, geometry: { rings: [[[4.86, 50.46], [4.861, 50.46], [4.861, 50.461], [4.86, 50.461], [4.86, 50.46]]] } }] } : { features: [{ attributes: { CAPAKEY: '92322D0030/00_000' }, geometry: { rings: [ring] } }] };
  if (/LIMITES_ADMINISTRATIVES/.test(u) && /distance=5000&/.test(u)) return { features: [{ attributes: { ADMUKEY: '92094' } }] };
  if (/LIMITES_ADMINISTRATIVES/.test(u) && /distance=/.test(u)) return { features: [{ attributes: { ADMUKEY: '92094' } }, { attributes: { ADMUKEY: '92035' } }] };
  if (/LIMITES_ADMINISTRATIVES/.test(u)) return { features: [{ attributes: { ADMUKEY: '92094', NAMEFRE: 'Namur' } }] };
  if (/returnCountOnly/.test(u)) return { count: /LOT/.test(u) ? 1276 : /SOL/.test(u) ? 41 : 1 };
  if (/LOT\/MapServer/.test(u)) return { features: [{ attributes: { CODEUNIQUE: '92094-LTS-1706-00', CODE_ADMIN: 'Jambes-1045L', TYPE_DE_DECISION: 'PERMIS URBANISATION', DATE_DE_DECISION: Date.parse('2015-06-24'), STATUT: 'PERMIS URBANISATION', LIENDOC: 'https://territoire.wallonie.be/fr/liendoc/LOT/92094-LTS-1706-00' }, geometry: { rings: [[[186000, 128600], [186100, 128600], [186100, 128700], [186000, 128600]]] } }, { attributes: { CODEUNIQUE: 'ancien', DATE_DE_DECISION: Date.parse('1975-01-01') }, geometry: { rings: [ring] } }] };
  return null;
}
function odwb(u) {
  const id = (u.match(/datasets\/([^/]+)\/(records|exports)/) || [])[1], q = decodeURIComponent(u);
  if (/\/exports\/json/.test(u)) {
    const L = (a, b, prov, wal) => [{ ins: 92094, type_entite: 'Commune', periode: '2026-01-01', ...a }, { ins: 92035, type_entite: 'Commune', periode: '2026-01-01', ...b }, { ins: 90000, type_entite: 'Province', periode: '2026-01-01', ...prov }, { ins: 3000, type_entite: 'Région', periode: '2026-01-01', ...wal }];
    if (id === '223200') return L({ nombre_de_menages_prives: 1000, nombre_de_personnes_vivant_dans_un_menage_prive: 2000 }, { nombre_de_menages_prives: 100, nombre_de_personnes_vivant_dans_un_menage_prive: 300 }, {}, {});
    if (id === '244401') return L({ part_des_menages_de_type_homme_isole: '20', part_des_menages_de_type_femme_isolee: '22' }, { part_des_menages_de_type_homme_isole: '10', part_des_menages_de_type_femme_isolee: '10' }, {}, {});
    if (id === '200300') return [{ ins: 92094, entite: 'Namur', periode: '2026-01-01', population_totale: 3700, nombre_d_hommes_de_0_17_ans_dans_la_population_totale: '350', nombre_de_femmes_de_0_17_ans_dans_la_population_totale: '350', nombre_d_hommes_de_65_ans_dans_la_population_totale: '400', nombre_de_femmes_de_65_ans_dans_la_population_totale: '340' }, { ins: 92035, entite: 'La Bruyère', periode: '2026-01-01', population_totale: 300 }];
    if (id === '234002') return [{ ins: 92094, periode: '2023', prix_median_des_appartements: 230000, premier_quartile_du_prix_des_appartements: 190000, troisieme_quartile_du_prix_des_appartements: 280000, nombre_de_transactions_des_appartements: 412, prix_median_des_maisons_4_facades: 390000, nombre_de_transactions_des_maisons_4_facades: 7 }];
    if (id === '831101') return L({ revenu_median_par_declaration: 24000, periode: '2023' }, { revenu_median_par_declaration: 30000, periode: '2023' }, { revenu_median_par_declaration: 26000, periode: '2023' }, { revenu_median_par_declaration: 25500, periode: '2023' });
    return null;
  }
  const W = (com, wal) => ({ results: [{ ins: 92094, type_entite: 'Commune', periode: '2026-01-01', ...com }, { ins: 3000, type_entite: 'Région', periode: '2026-01-01', ...wal }] });
  switch (id) {
    case '223200': return W({ taille_moyenne_des_menages_prives: 2.05, nombre_de_menages_prives: 54000 }, { taille_moyenne_des_menages_prives: 2.27 });
    case '244401': return W({ part_des_menages_de_type_homme_isole: '20', part_des_menages_de_type_femme_isolee: '22', part_des_menages_de_type_couples_maries_avec_enfant_s: 15, part_des_menages_de_type_couples_non_maries_avec_enfant_s: 8, part_des_menages_de_type_mere_seule_avec_enfant_s: '9', part_des_menages_de_type_pere_seul_avec_enfant_s: '2' }, {});
    case '831101': return W({ revenu_median_par_declaration: 24000, periode: '2023' }, { revenu_median_par_declaration: 25500 });
    case '244100': return W({ part_de_buildings_et_immeubles_a_appartements_parmi_les_logements: 31.5 }, { part_de_buildings_et_immeubles_a_appartements_parmi_les_logements: 18 });
    case '216000': return W({ part_d_appartements_parmi_les_logements_autorises_nouvelles_constructions: 70 }, { part_d_appartements_parmi_les_logements_autorises_nouvelles_constructions: 45 });
    case 'actualites-en-wallonie': return /count\(\*\)/.test(q) ? { results: [{ n: 12 }] } : { results: [
      { id: 'a1', title: 'Urbanisme - Annonce de projet', description: 'Rue de Fer 12 à Namur', text: '<p>Construction d\'un immeuble de 18 appartements</p>', creation_datetime: '2026-11-20T10:00:00+00:00' },
      { id: 'a2', title: 'Enquête publique : Espèces Exotiques Envahissantes (EEE)', description: null, text: 'plan national', creation_datetime: '2026-11-19T10:00:00+00:00' }] };
    case 'peb-batiments-residentiels-neufs': return { results: [{ annecertif: '2025', typeresidence: 'Appartement', n: 278 }, { annecertif: '2025', typeresidence: 'Maison unifamiliale', n: 106 }, { annecertif: '2010', typeresidence: 'Appartement', n: 5 }] };
    case 'wallonie-permis-unique-avis-volet-commercial': return { results: [{ nom_du_projet: 'PICARD GROUPE', adresse: 'Chaussée de Marche, 814', code_postal: '5100', localite: 'NAMUR', date_avis_dic: '2026-01-26', avis_dic: 'FAVORABLE', lien_pdf_https_economie_wallonie_be_files_edocseconomie_dde_dic_puc: 'https://economie.wallonie.be/x.pdf' }] };
  }
  return null;
}
const types = { '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
let NOSB = false;
const srv = http.createServer((q, r) => {
  if (q.url.startsWith('/api/spw')) { const o = spw(decodeURIComponent(q.url)); r.writeHead(o ? 200 : 404, { 'content-type': 'application/json' }); return r.end(J(o || {})); }
  const u = q.url.split('?')[0];
  if (NOSB && u.startsWith('/data/statbel/')) { r.writeHead(404); return r.end(); }
  const f = u.startsWith('/data/statbel/') ? path.join(SB, u.replace('/data/statbel/', '')) : path.join(ROOT, u.replace(/^\/$/, '/index.html'));
  fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(b); });
}).listen(8773);
const U = 'http://localhost:8773/', step = t => console.log('✓ ' + t);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route(/geoservices\.wallonie\.be/, r => r.abort());
  await ctx.route(/odwb\.be/, r => { const o = odwb(r.request().url()); return o ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: J(o) }) : r.fulfill({ status: 500, body: '{}' }); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(U + '#tableau', { waitUntil: 'networkidle' });
  const ids = await p.evaluate(() => { localStorage.clear(); const DB = window.TerralisDB; DB._reset(); const o = DB.createOpportunite({ parcelles: [{ capakey: '92322D0030/00_000', surface: 5683, commune: 'Namur', origine: 'zone-test' }] }); const op = DB.createOperation({ nom: 'Test marché', opportunites: [o.id] }); return { op: op.id }; });
  await p.goto(U + `#projets/${ids.op}/marche`); await p.waitForSelector('text=Marché immobilier', { timeout: 10000 });
  const txt = (await p.textContent('#opBody')).replace(/\s+/g, ' ');
  for (const s of ['Namur', 'INS 92094', 'Population au 1er janvier 2026', 'Évolution depuis 2016', '+20 %', 'Communes à 5 km', 'Communes à 10 km', 'Province de Namur', '4 000', '+18,3 %', '2,00', '2,09', '24 000 € à 30 000 €', '26 000 €', 'HOTEL DE VILLE', '92094A001', 'Taille moyenne des ménages', 'Prix médian',
    '205 000', '2025 · 571 ventes', '1er sem. 2026', 'Ordre de grandeur, pas une estimation', '2014', 'pas des prix affichés',
    '18 appartements', 'Annonce de projet', 'Jambes-1045L', 'PICARD GROUPE', '278 appartements', 'Permis d\'urbanisation (lotissements) inventoriés', '1 276'])
    assert.ok(txt.includes(s), 'affiché : ' + s);
  assert.ok(!txt.includes('Espèces Exotiques'), 'avis hors urbanisme écarté');
  assert.ok(!txt.includes('1975'), 'lotissement ancien écarté');
  assert.ok((await p.locator('#opBody .src').count()) >= 10, 'sources citées');
  assert.equal(await p.locator('[data-graph]').count(), 5, 'cinq graphiques démographiques');
  const mc = await p.evaluate(id => window.TerralisDB.load().operations[id].marche, ids.op);
  assert.deepEqual(mc.blocs.map(b => b.id), ['demographie', 'prix', 'concurrence']);
  assert.ok(mc.blocs[0].graphiques.length === 5 && mc.blocs[0].graphiques.every(g => g.source && g.source.libelle && g.categories.length));
  const nh = await p.evaluate(id => window.TerralisDB.load().operations[id].historique?.length ?? null, ids.op);
  await p.evaluate(() => location.reload()); await p.waitForSelector('[data-graph]', { timeout: 10000 }); await p.waitForTimeout(200);
  assert.equal(await p.evaluate(id => window.TerralisDB.load().operations[id].historique?.length ?? null, ids.op), nh, 'pas de nouvelle entrée d\'historique si rien ne change');
  step('graphiques démographiques affichés et instantané sourcé enregistré pour le comité');
  if (process.argv[2]) await p.screenshot({ path: process.argv[2], fullPage: true });
  // second rayon réglable
  await p.fill('#mkR2', '15'); await p.dispatchEvent('#mkR2', 'change'); await p.waitForSelector('text=Communes à 15 km');
  assert.equal(await p.evaluate(() => localStorage.getItem('terralis-rayon2')), '15');
  step('démographie à 5 échelles (commune, 5 km, second rayon réglable, province, Wallonie) et secteur statistique ; prix de transaction et terrains datés, concurrence automatique, sources citées');

  // Utiliser comme hypothèse : prix médian appartements ÷ 85 m²
  await p.click('[data-useprix="appartements"]'); await p.waitForSelector('#mhS');
  assert.equal((await p.textContent('#mhR')).replace(/\s/g, ' '), '2 410'); await p.click('#mhOk'); await p.waitForTimeout(150);
  const h = await p.evaluate(() => ({ hyp: JSON.parse(localStorage.getItem('terralis-hyp')).prixAppart, src: JSON.parse(localStorage.getItem('terralis-hyp-src')).prixAppart.label }));
  assert.equal(h.hyp, 2410); assert.ok(h.src.startsWith('Statbel 2025, Namur'), h.src);
  await p.goto(U + '#parametres'); await p.waitForTimeout(200);
  assert.ok(await p.isVisible('text=Statbel 2025, Namur (médiane appartements ÷ 85 m²)'), 'source visible à côté de l\'hypothèse');
  const demo = await p.evaluate(() => window.TerralisComite.clesDemo(JSON.parse(localStorage.getItem('terralis-hyp')), 'B'));
  assert.ok(!demo.includes('prixAppart'), 'le prix des appartements ne compte plus comme valeur de démonstration');
  await p.fill('#h-prixAppart', '2500'); await p.waitForTimeout(50);
  assert.equal(await p.evaluate(() => (JSON.parse(localStorage.getItem('terralis-hyp-src')) || {}).prixAppart), undefined, 'saisie manuelle : la source Statbel est retirée');
  step('« Utiliser comme hypothèse » : valeur, source « Statbel 2025, Namur » affichée, marqueur démonstration levé');

  // Références de l'équipe
  await p.goto(U + `#projets/${ids.op}/marche`); await p.waitForSelector('#rfAdd');
  await p.fill('#rfP', 'Résidence Meuse'); await p.selectOption('#rfT', 'Appartement neuf'); await p.fill('#rfM', '3650'); await p.fill('#rfD', '2026-12-01'); await p.selectOption('#rfS', 'Programme concurrent'); await p.fill('#rfX', '24 appartements, en vente');
  await p.click('#rfAdd'); await p.waitForSelector('[data-refhyp]');
  await p.click('[data-refhyp]'); await p.waitForTimeout(100);
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('terralis-hyp-src')).prixAppart.label), 'Référence interne, 12/2026 (Résidence Meuse, programme concurrent)');
  await p.click('[data-addavis="0"]'); await p.waitForTimeout(300);
  const refs = await p.evaluate(id => window.TerralisDB.load().operations[id].references.map(r => r.programme + '|' + (r.detail || '')), ids.op);
  assert.equal(refs.length, 2); assert.ok(refs[1].includes('18 appartements'));
  assert.equal(await p.getAttribute('#opTabs a.on i.tdot', 'class'), 'tdot ok');
  step('références de l\'équipe : saisie, « Référence interne, 12/2026 », avis communal suivi');

  // Débordement à 1280 px dans l'onglet
  const o = await p.evaluate(() => { const W = document.documentElement.clientWidth; return { sw: document.documentElement.scrollWidth, W, inner: [...document.querySelectorAll('#opBody .scroll, #opBody table')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.className + ' ' + e.scrollWidth + '>' + e.clientWidth) }; });
  assert.ok(o.sw <= o.W && !o.inner.length, 'débordement : ' + JSON.stringify(o));
  step('aucun débordement à 1280 px');

  // Cas normal (choix de Florian) : pas de fichiers Statbel, chiffres de l'IWEPS WalStat
  NOSB = true; await p.evaluate(() => location.reload()); await p.waitForSelector('text=Marché immobilier', { timeout: 10000 });
  const t2 = (await p.textContent('#opBody')).replace(/\s+/g, ' ');
  for (const s of ['Chiffres Statbel republiés par l\'IWEPS', 'IWEPS WalStat (Statbel), population par classes d\'âges', '4 000', '65 ans et plus', 'Non publiée par cette source', '230 000', '2023 · 412 ventes', 'échantillon faible', 'IWEPS WalStat (Statbel, SPF Finances), prix de l\'immobilier résidentiel', 'ne publie pas le détail par secteur'])
    assert.ok(t2.includes(s), 'repli affiché : ' + s);
  assert.ok(!t2.includes('source indisponible'), 'aucune source en panne pendant le repli');
  await p.click('[data-useprix="appartements"]'); await p.waitForSelector('#mhS'); await p.click('#mhOk'); await p.waitForTimeout(150);
  assert.ok((await p.evaluate(() => JSON.parse(localStorage.getItem('terralis-hyp-src')).prixAppart.label)).startsWith('IWEPS WalStat (Statbel) 2023, Namur'));
  const o2 = await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  assert.ok(o2, 'débordement en repli');
  NOSB = false;
  step('cas normal sans fichiers Statbel : chiffres IWEPS WalStat signalés, sources et années affichées, hypothèse sourcée');

  // Source en panne : message, aucune valeur inventée
  await ctx.unroute(/odwb\.be/); await ctx.route(/odwb\.be/, r => r.fulfill({ status: 503, body: '' }));
  await p.evaluate(() => location.reload()); await p.waitForSelector('text=Marché immobilier', { timeout: 10000 });
  assert.ok(await p.isVisible('text=IWEPS, ménages : source indisponible.'));
  step('source en panne : « source indisponible », pas de valeur de remplacement');
  assert.deepEqual(errs, []);
  await b.close(); srv.close(); console.log('Marché : tous les contrôles passent.');
})().catch(e => { console.error('ÉCHEC : ' + e.message); srv.close(); process.exit(1); });
