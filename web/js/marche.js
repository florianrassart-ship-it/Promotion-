// Terralis · onglet « Marché et programme » (cahier des charges § 9 et § 17).
// Trois blocs alimentés automatiquement par des données ouvertes, chacun avec sa source et sa date :
//   1. Démographie : Statbel (population par âge, secteurs statistiques, revenus fiscaux) et IWEPS WalStat (ménages, logements).
//   2. Marché : Statbel (prix de transaction par commune, terrains à bâtir), références saisies par l'équipe, « Utiliser comme hypothèse ».
//   3. Concurrence et activité urbanistique : avis d'enquête et annonces de projet publiés par les communes (iMio),
//      permis d'urbanisation du SPW, avis « permis unique » commerciaux (SPW Économie), certificats PEB de logements neufs.
// Règle : rien n'est estimé. Une source qui ne répond pas affiche « source indisponible », jamais une valeur de remplacement.
// Tout est interrogé en direct (IWEPS WalStat sur l'ODWB, SPW, communes). Un import manuel des fichiers Statbel détaillés reste possible.

export const ODWB = 'https://www.odwb.be/api/explore/v2.1/catalog/datasets/';
export const ODWB_PAGE = id => `https://www.odwb.be/explore/dataset/${id}/information/`;
export const SEUIL_FAIBLE = 10;            // cahier § 9 : « échantillon faible » sous 10 ventes
export const RAYON_LOT = 2000, RAYON_PU = 5; // m (permis d'urbanisation) et km (permis unique commercial)

export const TYPES = { appartements: 'Appartements', maisons: 'Maisons (toutes)', maisons_2_3: 'Maisons 2 ou 3 façades', maisons_4: 'Maisons 4 façades' };

/* ---------- calculs purs (testés dans tests/marche.test.mjs) ---------- */
export const fold = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Centre de gravité d'un ensemble d'anneaux (Lambert 72), pondéré par la surface.
export function centroid(rings) {
  let A = 0, X = 0, Y = 0;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const f = r[j][0] * r[i][1] - r[i][0] * r[j][1]; A += f; X += (r[j][0] + r[i][0]) * f; Y += (r[j][1] + r[i][1]) * f;
  }
  if (!A) { const p = rings.flat(); return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length]; }
  return [X / (3 * A), Y / (3 * A)];
}
// Point dans un polygone à trous (règle pair-impair sur tous les anneaux).
export function inRings(x, y, rings) {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export const secteurDe = (x, y, secteurs) => (secteurs || []).find(s => s.rings && inRings(x, y, s.rings)) || null;

// Prix Statbel : pour chaque type, dernière année complète (Y) et dernier semestre publié, évolutions sur 1 et 5 ans.
export function resumePrix(rows) {
  const out = {};
  for (const t of Object.keys(TYPES)) {
    const R = rows.filter(r => r[2] === t);
    const Y = R.filter(r => r[1] === 'Y').sort((a, b) => a[0] - b[0]);
    const S = R.filter(r => r[1] !== 'Y').sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
    const last = Y[Y.length - 1], sem = S[S.length - 1];
    if (!last && !sem) continue;
    const at = y => Y.find(r => r[0] === y);
    const ev = k => { const o = last && at(last[0] - k); return last && o && o[5] && last[5] ? last[5] / o[5] - 1 : null; };
    const row = r => r && { annee: r[0], periode: r[1], n: r[3], p25: r[4], p50: r[5], p75: r[6], faible: r[3] != null && r[3] < SEUIL_FAIBLE };
    out[t] = { annuel: row(last), semestre: sem && (!last || sem[0] > last[0]) ? row(sem) : null, evol1: ev(1), evol5: ev(5), serie: Y.map(r => [r[0], r[5], r[3]]) };
  }
  return out;
}
export function resumeTerrains(rows) {
  if (!rows || !rows.length) return null;
  const s = [...rows].sort((a, b) => a[0] - b[0]), last = s[s.length - 1];
  const at = y => s.find(r => r[0] === y);
  const ev = k => { const o = at(last[0] - k); return o && o[1] ? last[1] / o[1] - 1 : null; };
  return { annee: last[0], prix: last[1], evol1: ev(1), evol5: ev(5), serie: s };
}
// Programme annoncé dans un avis : on ne garde que les nombres suivis d'un mot de programme, tels qu'écrits.
export function programme(texte) {
  const t = String(texte || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\s+/g, ' ');
  const re = /\b(\d{1,4})\s+(logements?|appartements?|maisons?(?: unifamiliales?)?|habitations?|lots?|unités? de logement|studios?|kots?|commerces?|cellules? commerciales?)\b/gi;
  const seen = new Set(), out = [];
  for (const m of t.matchAll(re)) { const k = (m[1] + ' ' + m[2]).toLowerCase(); if (!seen.has(k) && +m[1] > 0) { seen.add(k); out.push(m[1] + ' ' + m[2].toLowerCase()); } }
  return out;
}
const URBA = /(urbanis|permis d.urbanisme|permis unique|permis d.environnement|logement|appartement|immeuble|construction|construire|lotissement|habitation|d[ée]moli|r[ée]nov|transformation|b[aâ]timent)/i;
export function avisUrbanisme(item) { const t = `${item.title || ''} ${item.description || ''} ${item.text || ''}`; return URBA.test(t); }
export function statutAvis(item) {
  const t = fold(`${item.title || ''} ${item.description || ''}`);
  if (/annonce de projet/.test(t)) return 'Annonce de projet';
  if (/enquete/.test(t)) return 'Enquête publique';
  if (/decision|octroi|delivr|refus/.test(t)) return 'Décision publiée';
  return 'Avis publié';
}
export const versM2 = (prix, surface) => (prix > 0 && surface > 0 ? Math.round(prix / surface / 10) * 10 : null);
export const pctTxt = v => (v == null ? '—' : (v > 0 ? '+' : '') + (v * 100).toLocaleString('fr-BE', { maximumFractionDigits: 1 }) + ' %');

/* ---------- accès aux sources (navigateur) ---------- */
const cache = new Map();
async function getJSON(url) {
  if (cache.has(url)) return cache.get(url);
  const p = fetch(url).then(async r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); const j = await r.json(); if (j && j.error) throw new Error(j.error.message || 'erreur'); return j; });
  cache.set(url, p); p.catch(() => cache.delete(url)); return p;
}
const odwb = (id, params) => getJSON(ODWB + id + '/records?' + new URLSearchParams(params));
const today = () => new Date().toISOString().slice(0, 10);

let SPW = null;
async function spw() { return SPW || (SPW = await import('./spw.js')); }
async function arcgis(path, params) {
  const S = await spw();
  const p = new URLSearchParams({ f: 'json', returnGeometry: 'false', outFields: '*', ...params });
  const j = await getJSON(`${S.BASE}/${path}/query?${p}`);
  return j.features || [];
}

// Localise l'opération : centre des parcelles (Lambert 72 et WGS 84) et commune officielle (code INS).
export async function localiser(capakeys) {
  const ks = capakeys.slice(0, 8), esc = k => k.replace(/'/g, "''");
  const where = ks.map(k => `CAPAKEY='${esc(k)}'`).join(' OR ');
  const [l72, wgs] = await Promise.all([
    arcgis('PLAN_REGLEMENT/CADMAP_2025_PARCELLES/MapServer/0', { where, returnGeometry: 'true', outSR: '31370', outFields: 'CAPAKEY' }),
    arcgis('PLAN_REGLEMENT/CADMAP_2025_PARCELLES/MapServer/0', { where, returnGeometry: 'true', outSR: '4326', outFields: 'CAPAKEY', maxAllowableOffset: '0.0001' }),
  ]);
  if (!l72.length) throw new Error('parcelles introuvables dans le plan parcellaire du SPW');
  const [x, y] = centroid(l72.flatMap(f => f.geometry.rings));
  const [lon, lat] = centroid(wgs.flatMap(f => f.geometry.rings));
  const com = (await arcgis('LIMITES/LIMITES_ADMINISTRATIVES/MapServer/3', { geometry: `${x},${y}`, geometryType: 'esriGeometryPoint', inSR: '31370', spatialRel: 'esriSpatialRelIntersects', outFields: 'ADMUKEY,NAMEFRE,NAMEGER' }))[0];
  if (!com) throw new Error('commune introuvable au centre des parcelles');
  return { x, y, lon, lat, ins: com.attributes.ADMUKEY, commune: com.attributes.NAMEFRE || com.attributes.NAMEGER, n: l72.length, date: today() };
}

// Source retenue par Florian : l'IWEPS WalStat. Les fichiers Statbel détaillés (scripts/statbel.mjs, import manuel) sont lus
// s'ils sont présents dans web/data/statbel ; sinon (cas normal, Statbel bloque les téléchargements automatiques) on lit les mêmes chiffres Statbel republiés par l'IWEPS WalStat : sans secteur statistique, sans semestre ni terrains,
// avec d'autres classes d'âges. Le repli est signalé à l'écran et chaque chiffre garde sa source.
export async function statbel(ins) {
  try { return await getJSON(`data/statbel/communes/${ins}.json`); }
  catch (e) { const r = await getJSON(ODWB + WS_PRIX.id + '/exports/json?' + new URLSearchParams({ where: `ins=${+ins}`, select: ['ins', 'periode', ...prixChamps()].join(',') })); return communePrixWalstat(ins, r, e); }
}
export async function statbelIndex() {
  try { return await getJSON('data/statbel/index.json'); }
  catch (e) { const r = await getJSON(ODWB + WS_POP.id + '/exports/json?' + new URLSearchParams({ where: 'type_entite="Commune"', select: ['ins', 'entite', 'periode', 'population_totale', ...popChamps()].join(',') })); return indexWalstat(r, e); }
}
export const WS_PRIX = { id: '234002', titre: 'IWEPS WalStat (Statbel, SPF Finances), prix de l\'immobilier résidentiel' };
export const WS_POP = { id: '200300', titre: 'IWEPS WalStat (Statbel), population par classes d\'âges' };
export const AGES_WS = ['0-17', '18-24', '25-49', '50-64', '65+'];
const WS_TYPES = { appartements: 'des_appartements', maisons: 'des_maisons_tous_types_confondus', maisons_2_3: 'des_maisons_2_ou_3_facades', maisons_4: 'des_maisons_4_facades' };
const prixChamps = () => Object.values(WS_TYPES).flatMap(t => [`nombre_de_transactions_${t}`, `premier_quartile_du_prix_${t}`, `prix_median_${t}`, `troisieme_quartile_du_prix_${t}`]);
const popChamps = () => AGES_WS.flatMap(a => ['hommes', 'femmes'].map(s => `nombre_d${s === 'hommes' ? '_' : 'e_'}${s}_de_${a.replace('-', '_').replace('+', '')}_ans_dans_la_population_totale`));
const PROVINCES = { 2: ['20002', 'Province du Brabant wallon'], 5: ['50000', 'Province de Hainaut'], 6: ['60000', 'Province de Liège'], 8: ['80000', 'Province de Luxembourg'], 9: ['90000', 'Province de Namur'] };
export const provinceDe = ins => PROVINCES[String(ins)[0]] || [null, null];
const num = v => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
// Même forme que les fichiers Statbel (lignes [année, période, type, ventes, p25, p50, p75]).
export function communePrixWalstat(ins, records, cause) {
  const prix = [];
  for (const r of records || []) for (const [k, t] of Object.entries(WS_TYPES)) {
    const p50 = num(r[`prix_median_${t}`]); if (p50 == null) continue;
    prix.push([+String(r.periode).slice(0, 4), 'Y', k, num(r[`nombre_de_transactions_${t}`]), num(r[`premier_quartile_du_prix_${t}`]), p50, num(r[`troisieme_quartile_du_prix_${t}`])]);
  }
  const ans = [...new Set(prix.map(r => r[0]))].sort();
  return { ins: String(ins), repli: { cause: String(cause && cause.message || cause || '') }, prix, secteurs: [], terrains: null,
    sources: { prix: { titre: WS_PRIX.titre, page: ODWB_PAGE(WS_PRIX.id), periode: ans.length ? `ventes ${ans.join(', ')}` : null } } };
}
export function indexWalstat(records, cause) {
  const communes = {}; let an = null;
  for (const r of records || []) {
    const ins = String(r.ins), y = +String(r.periode).slice(0, 4), [prov, provNom] = provinceDe(ins); an = an || y;
    const ages = Object.fromEntries(AGES_WS.map(a => { const k = a.replace('-', '_').replace('+', ''); return [a, (num(r[`nombre_d_hommes_de_${k}_ans_dans_la_population_totale`]) || 0) + (num(r[`nombre_de_femmes_de_${k}_ans_dans_la_population_totale`]) || 0)]; }));
    communes[ins] = { nom: r.entite, province: prov, provinceNom: provNom, population: { [y]: { total: num(r.population_totale) || 0, ages } } };
  }
  return { repli: { cause: String(cause && cause.message || cause || '') }, ages: AGES_WS, communes,
    sources: { structure: { titre: WS_POP.titre, page: ODWB_PAGE(WS_POP.id), periode: an ? `1er janvier ${an}` : null } } };
}

// IWEPS WalStat (sur l'ODWB) : un enregistrement par commune pour la dernière période, plus la Wallonie en référence.
const WALSTAT = {
  menages: { id: '223200', titre: 'IWEPS WalStat, ménages privés et collectifs', champs: ['taille_moyenne_des_menages_prives', 'nombre_de_menages_prives'] },
  types: { id: '244401', titre: 'IWEPS WalStat, types de ménages', champs: ['part_des_menages_de_type_homme_isole', 'part_des_menages_de_type_femme_isolee', 'part_des_menages_de_type_couples_maries_avec_enfant_s', 'part_des_menages_de_type_couples_non_maries_avec_enfant_s', 'part_des_menages_de_type_mere_seule_avec_enfant_s', 'part_des_menages_de_type_pere_seul_avec_enfant_s'] },
  revenus: { id: '831101', titre: 'IWEPS WalStat (Statbel), revenus nets imposables', champs: ['revenu_median_par_declaration', 'revenu_moyen_par_habitant'] },
  logements: { id: '244100', titre: 'IWEPS WalStat (cadastre), types de logements', champs: ['part_de_buildings_et_immeubles_a_appartements_parmi_les_logements'] },
  autorises: { id: '216000', titre: 'IWEPS WalStat (Statbel, permis de bâtir), part d\'appartements dans les logements neufs autorisés', champs: ['part_d_appartements_parmi_les_logements_autorises_nouvelles_constructions'], texte: true },
};
async function walstat(key, ins) {
  const d = WALSTAT[key];
  const q = d.texte ? `ins="${ins}" or type_entite="Région"` : `ins=${+ins} or type_entite="Région"`;
  const j = await odwb(d.id, { where: q, select: ['ins', 'type_entite', 'entite', 'periode', ...d.champs].join(','), limit: 5 });
  const r = j.results || [], com = r.find(x => String(x.ins) === String(ins)), wal = r.find(x => x.type_entite === 'Région');
  const n = v => (v == null || v === '' ? null : +v);
  const pick = o => o && Object.fromEntries(d.champs.map(c => [c, n(o[c])]));
  return { com: pick(com), wal: pick(wal), periode: (com || wal || {}).periode || null, source: { titre: d.titre, url: ODWB_PAGE(d.id), date: today() } };
}

// Démographie à plusieurs échelles (demande de Florian) : commune, communes à 5 km, à N km (réglable), province, Wallonie.
export const AGES_L = ['0-17', '18-24', '25-44', '45-64', '65-79', '80+'];
export const rayon2 = () => { try { const v = +localStorage.getItem('terralis-rayon2'); return v >= 6 && v <= 50 ? v : 10; } catch { return 10; } };
export async function communesDansRayon(x, y, m) {
  const f = await arcgis('LIMITES/LIMITES_ADMINISTRATIVES/MapServer/3', { geometry: `${x},${y}`, geometryType: 'esriGeometryPoint', inSR: '31370', spatialRel: 'esriSpatialRelIntersects', distance: String(m), units: 'esriSRUnit_Meter', outFields: 'ADMUKEY' });
  return f.map(o => String(o.attributes.ADMUKEY));
}
// Agrège la population Statbel d'un ensemble de communes (sommes ; l'évolution n'utilise que les communes présentes aux deux dates).
export function agregerPop(ins, idx, bandes = AGES_L) {
  const ys = new Set(); ins.forEach(i => Object.keys((idx[i] || {}).population || {}).forEach(y => ys.add(+y)));
  const an = Math.max(...ys), an0 = Math.min(...ys);
  const out = { total: 0, ages: Object.fromEntries(bandes.map(k => [k, 0])), evol: null, sansHisto: 0 }; let n1 = 0, n0 = 0;
  for (const i of ins) {
    const p = (idx[i] || {}).population; if (!p || !p[an]) continue;
    out.total += p[an].total; bandes.forEach(k => { out.ages[k] += p[an].ages[k] || 0; });
    if (an0 < an && p[an0]) { n1 += p[an].total; n0 += p[an0].total; } else if (an0 < an) out.sansHisto++;
  }
  if (n0) out.evol = n1 / n0 - 1;
  return { an, an0, pop: out };
}
export function agregerWalstat(ins, rows, champs) {
  const R = ins.map(i => rows[i]).filter(Boolean);
  return R.length ? Object.fromEntries(champs.map(c => [c, R.reduce((s, r) => s + (+r[c] || 0), 0)])) : {};
}
const WS_SRC = k => ({ titre: WALSTAT[k].titre, url: ODWB_PAGE(WALSTAT[k].id), date: today() });
async function walstatTout(key, champs) {
  const d = WALSTAT[key];
  const r = await getJSON(ODWB + d.id + '/exports/json?' + new URLSearchParams({ select: ['ins', 'type_entite', 'periode', ...champs].join(','), where: 'type_entite="Commune" or type_entite="Province" or type_entite="Région"' }));
  const com = {}, prov = {}; let wal = null, an = null;
  for (const x of r) { const t = x.type_entite; if (t === 'Commune') com[String(x.ins)] = x; else if (t === 'Province') prov[String(x.ins)] = x; else wal = x; an = an || String(x.periode).slice(0, 4); }
  return { com, prov, wal, an };
}
export async function echelles(loc, r2) {
  const [I, c5, cN] = await Promise.all([statbelIndex(), communesDansRayon(loc.x, loc.y, 5000), communesDansRayon(loc.x, loc.y, r2 * 1000)]);
  const idx = I.communes || {}, me = idx[loc.ins] || {};
  const prov = me.province ? Object.keys(idx).filter(i => idx[i].province === me.province) : [];
  const E = [
    { lib: loc.commune, ins: [loc.ins], k: 'commune' }, { lib: 'Communes à 5 km', ins: c5 }, { lib: `Communes à ${r2} km`, ins: cN },
    { lib: me.provinceNom || 'Province', ins: prov, k: 'province' }, { lib: 'Wallonie', ins: Object.keys(idx), k: 'wallonie' },
  ];
  let an = null, an0 = null;
  const bandes = I.ages || AGES_L;
  E.forEach(e => { const a = agregerPop(e.ins, idx, bandes); e.pop = a.pop; an = an || a.an; an0 = an0 || a.an0; });
  const [MEN, TYP, REV] = await Promise.all([
    settle(walstatTout('menages', ['nombre_de_menages_prives', 'nombre_de_personnes_vivant_dans_un_menage_prive'])),
    settle(walstatTout('types', WALSTAT.types.champs)),
    settle(walstatTout('revenus', ['revenu_median_par_declaration'])),
  ]);
  const out = { echelles: E, an, an0, ages: bandes, repli: I.repli || null, sources: I.sources || {}, rayon2: r2, limites: { titre: 'SPW, limites administratives des communes (sélection par rayon)', url: 'https://geoservices.wallonie.be/arcgis/rest/services/LIMITES/LIMITES_ADMINISTRATIVES/MapServer/3', date: today() } };
  if (MEN.ok) { out.men = { an: MEN.v.an }; E.forEach(e => { const s = agregerWalstat(e.ins, MEN.v.com, ['nombre_de_menages_prives', 'nombre_de_personnes_vivant_dans_un_menage_prive']); e.men = { menages: s.nombre_de_menages_prives || null, personnes: s.nombre_de_personnes_vivant_dans_un_menage_prive || null }; }); }
  else { out.menErr = MEN.e; E.forEach(e => { e.men = {}; }); }
  if (TYP.ok && MEN.ok) {
    out.typ = { an: TYP.v.an };
    // parts pondérées par le nombre de ménages de chaque commune (calcul Terralis)
    E.forEach(e => { let m = 0, iso = 0, enf = 0; for (const i of e.ins) { const t = TYP.v.com[i], n = +((MEN.v.com[i] || {}).nombre_de_menages_prives) || 0; if (!t || !n) continue; m += n; iso += n * ((+t.part_des_menages_de_type_homme_isole || 0) + (+t.part_des_menages_de_type_femme_isolee || 0)); enf += n * ['part_des_menages_de_type_couples_maries_avec_enfant_s', 'part_des_menages_de_type_couples_non_maries_avec_enfant_s', 'part_des_menages_de_type_mere_seule_avec_enfant_s', 'part_des_menages_de_type_pere_seul_avec_enfant_s'].reduce((s, c) => s + (+t[c] || 0), 0); } e.typ = m ? { isoles: iso / m, enfants: enf / m } : {}; });
  }
  if (REV.ok) {
    out.rev = { an: REV.v.an };
    E.forEach(e => { const v = e.ins.map(i => REV.v.com[i]).filter(Boolean).map(r => +r.revenu_median_par_declaration).filter(Number.isFinite);
      const off = e.k === 'commune' ? v[0] : e.k === 'wallonie' ? REV.v.wal && +REV.v.wal.revenu_median_par_declaration : e.k === 'province' ? (Object.values(REV.v.prov).find(p => String(p.ins) === String(me.province)) || {}).revenu_median_par_declaration : null;
      e.rev = off != null && Number.isFinite(+off) ? { officiel: +off } : v.length ? { min: Math.min(...v), max: Math.max(...v) } : {}; });
  }
  return out;
}

// Concurrence : avis communaux (iMio), sur 24 mois.
export async function avisCommunaux(commune) {
  const depuis = new Date(Date.now() - 730 * 864e5).toISOString().slice(0, 10);
  const nom = String(commune).replace(/"/g, '');
  const where = `owner_name="${nom}" and creation_datetime>=date'${depuis}' and (search(title,"enquête") or search(title,"annonce de projet") or search(title,"permis") or search(title,"urbanisme") or search(description,"permis"))`;
  const j = await odwb('actualites-en-wallonie', { where, select: 'id,title,description,text,creation_datetime,owner_name', order_by: 'creation_datetime desc', limit: 60 });
  const cov = await odwb('actualites-en-wallonie', { where: `owner_name="${nom}"`, select: 'count(*) as n', limit: 1 });
  return {
    couverte: ((cov.results || [])[0] || {}).n > 0,
    items: (j.results || []).filter(avisUrbanisme).map(i => ({
      titre: i.title, adresse: i.description || '', date: (i.creation_datetime || '').slice(0, 10), statut: statutAvis(i), programme: programme(`${i.title} ${i.description || ''} ${i.text || ''}`),
      lien: `https://www.odwb.be/explore/dataset/actualites-en-wallonie/table/?q=id%3A${encodeURIComponent(i.id)}`,
    })),
    source: { titre: 'Sites des communes (intercommunale iMio), actualités publiées : avis d\'enquête et annonces de projet', url: ODWB_PAGE('actualites-en-wallonie'), date: today() },
  };
}
// Permis d'urbanisation (lotissements) du SPW dans un rayon, décisions des 15 dernières années.
export async function lotissements(x, y) {
  const S = await spw();
  const f = await arcgis('AMENAGEMENT_TERRITOIRE/LOT/MapServer/0', { geometry: `${x},${y}`, geometryType: 'esriGeometryPoint', inSR: '31370', spatialRel: 'esriSpatialRelIntersects', distance: String(RAYON_LOT), units: 'esriSRUnit_Meter', returnGeometry: 'true', outSR: '31370', maxAllowableOffset: '20', outFields: 'CODEUNIQUE,CODE_ADMIN,TYPE_DE_DECISION,DATE_DE_DECISION,STATUT,LIENDOC' });
  const limite = Date.now() - 15 * 365.25 * 864e5;
  return {
    items: f.map(o => { const a = o.attributes, c = o.geometry && o.geometry.rings ? centroid(o.geometry.rings) : null; return { code: a.CODEUNIQUE, ref: a.CODE_ADMIN, decision: a.TYPE_DE_DECISION, statut: a.STATUT, date: a.DATE_DE_DECISION ? new Date(a.DATE_DE_DECISION).toISOString().slice(0, 10) : '', ts: a.DATE_DE_DECISION || 0, distance: c ? Math.round(Math.hypot(c[0] - x, c[1] - y)) : null, lien: a.LIENDOC }; })
      .filter(o => o.ts >= limite).sort((a, b) => b.ts - a.ts),
    source: { titre: `SPW, permis d'urbanisation (lotissements) à moins de ${RAYON_LOT / 1000} km`, url: S.publicUrl('lot'), date: today() },
  };
}
export async function permisUniqueCommercial(lon, lat) {
  const j = await odwb('wallonie-permis-unique-avis-volet-commercial', { where: `within_distance(commune, geom'POINT(${lon} ${lat})', ${RAYON_PU}km)`, order_by: 'date_avis_dic desc', limit: 20 });
  return {
    items: (j.results || []).map(r => ({ nom: r.nom_du_projet || 'Projet sans nom publié', adresse: [r.adresse, r.code_postal, r.localite].filter(Boolean).join(' '), date: r.date_avis_dic || '', avis: r.avis_dic || '', lien: r.lien_pdf_https_economie_wallonie_be_files_edocseconomie_dde_dic_puc || '' })),
    source: { titre: `SPW Économie, avis sur les permis uniques à volet commercial à moins de ${RAYON_PU} km`, url: ODWB_PAGE('wallonie-permis-unique-avis-volet-commercial'), date: today() },
  };
}
export async function pebNeufs(ins) {
  const j = await odwb('peb-batiments-residentiels-neufs', { where: `mun_code="${ins}"`, select: 'annecertif,typeresidence,count(*) as n', group_by: 'annecertif,typeresidence', limit: 100 });
  const an = new Date().getFullYear(), par = {};
  for (const r of j.results || []) { const y = +r.annecertif; if (y < an - 6) continue; (par[y] ||= {})[r.typeresidence || 'Autre'] = r.n; }
  return { par, source: { titre: 'SPW Énergie, certificats PEB des bâtiments résidentiels neufs (un certificat par logement)', url: ODWB_PAGE('peb-batiments-residentiels-neufs'), date: today() } };
}
export async function activiteUrba(ins) {
  const S = await spw();
  const n = async (path, champ) => { const p = new URLSearchParams({ f: 'json', returnCountOnly: 'true', where: `${champ} LIKE '${ins}-%'` }); return (await getJSON(`${S.BASE}/${path}/query?${p}`)).count; };
  const [lot, sol, gcu] = await Promise.all([n('AMENAGEMENT_TERRITOIRE/LOT/MapServer/0', 'CODEUNIQUE'), n('AMENAGEMENT_TERRITOIRE/SOL/MapServer/0', 'CODECARTO'), n('AMENAGEMENT_TERRITOIRE/GCU/MapServer/0', 'CODECARTO')]);
  return { lot, sol, gcu, source: { titre: 'SPW, inventaire des permis d\'urbanisation, SOL et guides communaux (codes de la commune)', url: S.publicUrl('lot'), date: today() } };
}

/* ---------- rendu ---------- */
const settle = p => p.then(v => ({ ok: true, v }), e => ({ ok: false, e: String(e && e.message || e) }));

// ctx = { op, DB, esc, eur, fmt, dialog, toast, setHyp(k, v, src), H0, HL, HYP, viewOp }
export async function render(el, ctx) {
  const { op, esc, eur, fmt } = ctx;
  const ks = ctx.DB.operationParcelles(op.id);
  const src = s => s ? `<p class="xs faint src" style="margin:8px 0 0">Source : <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.titre)}</a>${s.periode ? ` · ${esc(s.periode)}` : ''}${s.date ? ` · consulté le ${esc(fmtD(s.date))}` : ''}</p>` : '';
  const fmtD = d => { const [y, m, j] = String(d).slice(0, 10).split('-'); return j ? `${j}/${m}/${y}` : String(d); };
  const nb = v => (v == null ? '—' : fmt(v));
  const ko = (what, e) => `<div class="alert warn" style="margin-top:8px"><span><b>${esc(what)} : source indisponible.</b> ${esc(e)}. Aucune valeur n'est affichée à la place.</span></div>`;
  if (!ks.length) { el.innerHTML = `<div class="card empty"><h3>Aucune parcelle</h3><p>Ajoutez une parcelle au projet pour charger la démographie, le marché et la concurrence de sa commune.</p></div>`; return; }
  el.innerHTML = `<div class="card"><p class="small muted" style="margin:0">Chargement des données publiques (SPW, Statbel, IWEPS, communes)…</p></div>`;

  const L = await settle(localiser(ks));
  if (!L.ok) { el.innerHTML = `<div class="card">${ko('Localisation des parcelles', L.e)}</div>${refsCard(ctx, null)}`; bindRefs(el, ctx, null); return; }
  const loc = L.v;
  const [SB, ECH, LOG, AUT, AV, LOT, PU, PEB, ACT] = await Promise.all([
    settle(statbel(loc.ins)), settle(echelles(loc, rayon2())),
    settle(walstat('logements', loc.ins)), settle(walstat('autorises', loc.ins)), settle(avisCommunaux(loc.commune)),
    settle(lotissements(loc.x, loc.y)), settle(permisUniqueCommercial(loc.lon, loc.lat)), settle(pebNeufs(loc.ins)), settle(activiteUrba(loc.ins)),
  ]);
  const sb = SB.ok ? SB.v : null, S = sb && sb.sources || {};
  const srcOf = (o, k, extra) => o && o[k] && { titre: o[k].titre, url: o[k].page, periode: [o[k].periode, extra].filter(Boolean).join(' · '), date: null };
  const srcSB = (k, extra) => srcOf(S, k, extra);
  const repli = (sb && sb.repli) || (ECH.ok && ECH.v.repli);
  const avisRepli = repli ? `<div class="alert info" style="margin-top:8px"><span><b>Chiffres Statbel republiés par l'IWEPS (WalStat).</b> Cette source ne donne ni le détail par secteur statistique, ni le dernier semestre de ventes, ni l'évolution sur 10 ans, et ses classes d'âges sont plus larges.</span></div>` : '';
  const head = `<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>${esc(loc.commune)} <span class="faint small">· INS ${esc(loc.ins)}</span></h3><span class="badge st-ok">Données publiques en direct</span></div>
   <p class="small muted" style="margin:0">Commune et centre des ${loc.n} parcelle(s) établis par le SPW (plan parcellaire 2025, limites administratives). Ces statistiques sont des agrégats publics publiés avec retard : l'année de chaque chiffre est indiquée. Elles sont indicatives et ne remplacent ni une étude de marché ni l'avis de la commune.</p></div>`;

  /* 1. démographie, à plusieurs échelles (commune, rayons, province, Wallonie) */
  const E = ECH.ok ? ECH.v : null;
  const pxR = sb ? resumePrix(sb.prix || []) : {};
  const SNAP = E ? instantane(E, pxR, loc, [srcOf(E.sources, 'structure'), E.men && { ...WS_SRC('menages'), periode: String(E.men.an) }, E.typ && { ...WS_SRC('types'), periode: String(E.typ.an) }, E.rev && { ...WS_SRC('revenus'), periode: `revenus ${E.rev.an}` }, E.limites], srcOf(S, 'prix')) : null;
  const sect = sb ? secteurDe(loc.x, loc.y, sb.secteurs) : null;
  const rangs = sb && sect && sect.revenus && sect.revenus[0] ? (() => { const a = sect.revenus[0].annee; const l = sb.secteurs.map(s => (s.revenus || []).find(r => r.annee === a)).filter(r => r && r.median != null).map(r => r.median).sort((x, y) => y - x); return { rang: l.indexOf(sect.revenus[0].median) + 1, n: l.length }; })() : null;
  const pc = v => v == null ? '—' : fmt(v, 1) + ' %';
  const cols = E ? E.echelles : [];
  const ligne = (lib, f, cls = 'n') => `<tr><th>${lib}</th>${cols.map(c => `<td class="${cls}">${f(c)}</td>`).join('')}</tr>`;
  const ageL = k => k.endsWith('+') ? k.slice(0, -1) + ' ans et plus' : k.replace('-', ' à ') + ' ans';
  const demo = `<div class="card"><div class="card-h"><h3>Démographie et territoire</h3><label class="small" style="display:flex;align-items:center;gap:6px">Second rayon <input id="mkR2" type="number" min="6" max="50" step="1" value="${E ? E.rayon2 : rayon2()}" style="width:5em"> km</label></div>${avisRepli}
   ${E ? `<div class="scroll"><table class="kv ech"><thead><tr><th></th>${cols.map(c => `<th class="n">${esc(c.lib)}</th>`).join('')}</tr></thead><tbody>
    ${ligne('Communes comprises', c => c.ins.length ? `${fmt(c.ins.length)}` : '—')}
    ${ligne(`Population au 1er janvier ${E.an}`, c => nb(c.pop.total))}
    ${E.an0 === E.an ? ligne('Évolution sur 10 ans', () => '<span class="muted">Non publiée par cette source</span>', '') : ligne(`Évolution depuis ${E.an0} <span class="xs faint">calcul Terralis</span>`, c => c.pop.evol == null ? '<span class="muted">À confirmer</span>' : pctTxt(c.pop.evol) + (c.pop.sansHisto ? `<div class="xs faint">${c.pop.sansHisto} commune(s) sans historique exclue(s)</div>` : ''))}
    ${E.ages.map(k => ligne(ageL(k), c => c.pop.total ? pc(c.pop.ages[k] / c.pop.total * 100) : '—')).join('')}
    ${E.men ? ligne(`Ménages privés (${E.men.an})`, c => nb(c.men.menages)) + ligne('Taille moyenne des ménages', c => c.men.menages ? fmt(c.men.personnes / c.men.menages, 2) : '—') : ''}
    ${E.typ ? ligne('Personnes isolées', c => pc(c.typ.isoles)) + ligne('Ménages avec enfant(s)', c => pc(c.typ.enfants)) : ''}
    ${E.rev ? ligne(`Revenu médian par déclaration (revenus ${E.rev.an})`, c => c.rev.officiel != null ? eur(c.rev.officiel) : c.rev.min != null && c.rev.min === c.rev.max ? eur(c.rev.min) : c.rev.min != null ? `<span class="small">${eur(c.rev.min)} à ${eur(c.rev.max)}</span><div class="xs faint">écart entre communes</div>` : '—') : ''}
   </tbody></table></div>
   <p class="xs faint" style="margin:6px 0 0">Rayons mesurés depuis le centre des parcelles : une commune est comprise dès que son territoire touche le cercle (limites SPW). Les totaux et parts des zones additionnent les communes (calcul Terralis) ; un revenu médian ne s'additionne pas, d'où l'écart entre communes.</p>
   ${src(srcOf(E.sources, 'structure'))}${E.men ? src({ ...WS_SRC('menages'), periode: String(E.men.an) }) : ko('IWEPS, ménages', E.menErr)}${E.typ ? src({ ...WS_SRC('types'), periode: String(E.typ.an) }) : ''}${E.rev ? src({ ...WS_SRC('revenus'), periode: `revenus ${E.rev.an}` }) : ''}${src(E.limites)}
   ${htmlGraphiques(SNAP)}`
     : ko('Démographie', ECH.e)}
   <h4 style="margin:16px 0 6px">Secteur statistique du projet</h4>
   ${sect ? `<table class="kv"><tr><th>Secteur</th><td>${esc(sect.nom || '')} <span class="xs faint">${esc(sect.code)}</span></td></tr><tr><th>Population</th><td class="n">${nb(sect.population)}${sect.ha ? ` <span class="xs faint">${fmt(sect.population / sect.ha * 100)} hab./km² (calcul Terralis)</span>` : ''}</td></tr>
     ${sect.revenus && sect.revenus[0] ? `<tr><th>Revenu net imposable médian (revenus ${sect.revenus[0].annee})</th><td class="n">${eur(sect.revenus[0].median)}${rangs && rangs.n > 1 ? ` <span class="xs faint">${rangs.rang}e sur ${rangs.n} secteurs de la commune</span>` : ''}</td></tr><tr><th>Déclarations</th><td class="n">${nb(sect.revenus[0].declarations)}</td></tr>` : '<tr><th>Revenus</th><td class="muted">Non publiés (secret statistique)</td></tr>'}</table>${src(srcSB('population'))}${sect.revenus ? src(srcSB('revenus')) : ''}`
      : `<p class="small muted">${repli ? 'L\'IWEPS ne publie pas le détail par secteur statistique (population, revenus).' : sb ? 'Le centre des parcelles ne tombe dans aucun secteur publié.' : 'Fichier Statbel des secteurs indisponible.'}</p>`}</div>`;

  /* 2. marché */
  const px = sb ? resumePrix(sb.prix || []) : {}, tb = sb ? resumeTerrains(sb.terrains) : null;
  const hypSrc = (txt, an) => `${sb && sb.repli ? 'IWEPS WalStat (Statbel)' : 'Statbel'} ${an}, ${loc.commune}${txt ? ` (${txt})` : ''}`;
  const rowsPx = Object.entries(px).map(([k, v]) => { const a = v.annuel, s = v.semestre; return `<tr><td>${TYPES[k]}</td>
    <td class="n">${a ? `${eur(a.p50)}<div class="xs faint">${a.annee} · ${nb(a.n)} ventes${a.faible ? ' · <span class="badge st-check plain">échantillon faible</span>' : ''}</div>` : '—'}</td>
    <td class="n">${a ? `${eur(a.p25)} à ${eur(a.p75)}` : '—'}</td><td class="n">${pctTxt(v.evol1)}<div class="xs faint">5 ans : ${pctTxt(v.evol5)}</div></td>
    <td class="n">${s ? `${eur(s.p50)}<div class="xs faint">${s.periode === 'S1' ? '1er' : '2e'} sem. ${s.annee} · ${nb(s.n)} ventes${s.faible ? ' · faible' : ''}</div>` : '—'}</td>
    <td>${(a || s) && (a || s).p50 ? `<button class="sm" data-useprix="${k}">Utiliser comme hypothèse</button>` : ''}</td></tr>`; }).join('');
  const marche = `<div class="card"><div class="card-h"><h3>Marché immobilier</h3><span class="badge st-calc">Prix de transaction, pas des prix affichés</span></div>
   <p class="small muted" style="margin:0 0 8px">Prix réellement payés dans les actes (SPF Finances, via Statbel), biens existants et neufs confondus, par logement entier. Ce ne sont ni des prix demandés dans les annonces, ni des estimations, ni des prix du neuf au m².</p>
   ${SB.ok ? (rowsPx ? `<div class="scroll"><table class="stack"><thead><tr><th>Type</th><th class="n">Prix médian</th><th class="n">25 % à 75 %</th><th class="n">Sur 1 an</th><th class="n">Dernier semestre</th><th></th></tr></thead><tbody>${rowsPx}</tbody></table></div>${src(srcSB('prix'))}` : '<p class="small muted">Aucune vente publiée pour cette commune.</p>') : ko('Prix de transaction (Statbel et IWEPS)', SB.e)}
   <h4 style="margin:16px 0 6px">Terrains à bâtir</h4>
   ${tb ? `<table class="kv"><tr><th>Prix moyen au m² (${tb.annee})</th><td class="n">${fmt(tb.prix, 2)} €/m² <span class="xs faint">1 an : ${pctTxt(tb.evol1)}</span></td></tr></table>
     <div class="alert warn" style="margin-top:8px"><span><b>Ordre de grandeur, pas une estimation.</b> Statbel ne publie plus ce prix par commune après ${tb.annee}, et le nombre de ventes n'est pas diffusé dans cette série : le chiffre est ancien et ne vaut pas prix d'un terrain pour promoteur. Préférez une référence de l'équipe ci-dessous.</span></div>
     <p style="margin:8px 0 0"><button class="sm" data-useterrain="1">Utiliser comme hypothèse malgré tout</button></p>${src(srcSB('terrains'))}`
      : `<p class="small muted">${sb && sb.repli ? 'L\'IWEPS ne publie pas le prix des terrains à bâtir par commune.' : 'Aucun prix de terrain à bâtir publié pour cette commune.'}</p>`}
   ${LOG.ok || AUT.ok ? `<h4 style="margin:16px 0 6px">Parc et production de logements</h4><table class="kv">
     ${LOG.ok && LOG.v.com ? `<tr><th>Appartements dans le parc (${esc(String(LOG.v.periode).slice(0, 4))})</th><td class="n">${pc(LOG.v.com.part_de_buildings_et_immeubles_a_appartements_parmi_les_logements)} <span class="xs faint">Wallonie ${pc(LOG.v.wal && LOG.v.wal.part_de_buildings_et_immeubles_a_appartements_parmi_les_logements)}</span></td></tr>` : ''}
     ${AUT.ok && AUT.v.com ? `<tr><th>Appartements parmi les logements neufs autorisés (${esc(String(AUT.v.periode).slice(0, 4))})</th><td class="n">${pc(AUT.v.com.part_d_appartements_parmi_les_logements_autorises_nouvelles_constructions)} <span class="xs faint">Wallonie ${pc(AUT.v.wal && AUT.v.wal.part_d_appartements_parmi_les_logements_autorises_nouvelles_constructions)}</span></td></tr>` : ''}</table>${LOG.ok ? src(LOG.v.source) : ''}${AUT.ok ? src(AUT.v.source) : ''}` : ''}
   ${sb ? '' : ''}</div>`;

  /* 3. concurrence */
  const pebRows = PEB.ok ? Object.entries(PEB.v.par).sort((a, b) => b[0] - a[0]) : [];
  const conc = `<div class="card"><div class="card-h"><h3>Concurrence et projets proches</h3><span class="badge st-ok">Recherche automatique</span></div>
   <p class="small muted" style="margin:0 0 8px">Il n'existe pas de registre régional des permis d'urbanisme. Terralis croise automatiquement quatre sources publiques ; complétez avec vos propres références (bloc suivant).</p>
   <h4 style="margin:12px 0 6px">Avis d'enquête et annonces de projet de la commune</h4>
   ${AV.ok ? (AV.v.items.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Avis</th><th>Statut</th><th>Programme annoncé</th><th></th></tr></thead><tbody>${AV.v.items.slice(0, 15).map((a, i) => `<tr><td class="small">${esc(fmtD(a.date))}</td><td>${esc(a.titre)}${a.adresse ? `<div class="xs faint">${esc(a.adresse.slice(0, 160))}</div>` : ''}</td><td><span class="badge st-check plain">${esc(a.statut)}</span></td><td class="small">${a.programme.length ? esc(a.programme.join(', ')) : '<span class="muted">Non précisé dans l\'avis</span>'}</td><td><a class="small" href="${esc(a.lien)}" target="_blank" rel="noopener">Avis</a> <button class="sm" data-addavis="${i}">Suivre</button></td></tr>`).join('')}</tbody></table></div>`
      : `<p class="small muted">${AV.v.couverte ? 'Aucun avis d\'urbanisme publié par la commune sur les 24 derniers mois.' : `${esc(loc.commune)} ne publie pas ses actualités par iMio : ses avis d'enquête ne sont pas accessibles automatiquement. Consultez son site ou ses valves et saisissez les projets ci-dessous.`}</p>`) + src(AV.v.source) : ko('Avis communaux', AV.e)}
   <h4 style="margin:16px 0 6px">Permis d'urbanisation à moins de ${RAYON_LOT / 1000} km (15 dernières années)</h4>
   ${LOT.ok ? (LOT.v.items.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Référence</th><th>Statut</th><th class="n">Distance</th><th></th></tr></thead><tbody>${LOT.v.items.slice(0, 12).map(l => `<tr><td class="small">${esc(fmtD(l.date))}</td><td>${esc(l.ref || l.code)}<div class="xs faint">${esc(l.code)}</div></td><td class="small">${esc(l.statut || l.decision || '')}</td><td class="n">${l.distance != null ? fmt(l.distance) + ' m' : '—'}</td><td>${l.lien ? `<a class="small" href="${esc(l.lien)}" target="_blank" rel="noopener">Document</a>` : ''}</td></tr>`).join('')}</tbody></table></div><p class="xs faint" style="margin:6px 0 0">Le nombre de lots n'est pas publié dans cette couche : il figure dans le document du permis.</p>` : '<p class="small muted">Aucun permis d\'urbanisation récent dans ce rayon.</p>') + src(LOT.v.source) : ko('SPW, permis d\'urbanisation', LOT.e)}
   <h4 style="margin:16px 0 6px">Logements neufs certifiés dans la commune</h4>
   ${PEB.ok ? (pebRows.length ? `<table class="kv">${pebRows.map(([y, o]) => `<tr><th>${y}${+y === new Date().getFullYear() ? ' (année en cours)' : ''}</th><td class="n">${Object.entries(o).map(([k, v]) => `${fmt(v)} ${esc(({ Appartement: v > 1 ? 'appartements' : 'appartement', 'Maison unifamiliale': v > 1 ? 'maisons' : 'maison' })[k] || k.toLowerCase())}`).join(' · ')}</td></tr>`).join('')}</table><p class="xs faint" style="margin:6px 0 0">Un certificat PEB est établi à la réception de chaque logement neuf : c'est la production livrée, pas les projets à venir.</p>` : '<p class="small muted">Aucun certificat publié.</p>') + src(PEB.v.source) : ko('PEB', PEB.e)}
   <h4 style="margin:16px 0 6px">Commerces : permis uniques à moins de ${RAYON_PU} km</h4>
   ${PU.ok ? (PU.v.items.length ? `<ul class="items">${PU.v.items.slice(0, 6).map(p => `<li><span class="small">${esc(fmtD(p.date))}</span><span>${esc(p.nom)} · ${esc(p.adresse)} · avis ${esc(p.avis.toLowerCase())} ${p.lien ? `<a href="${esc(p.lien)}" target="_blank" rel="noopener">PDF</a>` : ''}</span></li>`).join('')}</ul>` : '<p class="small muted">Aucun avis publié dans ce rayon depuis septembre 2024.</p>') + src(PU.v.source) : ko('Permis uniques', PU.e)}
   ${ACT.ok ? `<h4 style="margin:16px 0 6px">Activité urbanistique de la commune</h4><table class="kv"><tr><th>Permis d'urbanisation (lotissements) inventoriés</th><td class="n">${nb(ACT.v.lot)}</td></tr><tr><th>SOL et anciens PCA</th><td class="n">${nb(ACT.v.sol)}</td></tr><tr><th>Guides communaux d'urbanisme</th><td class="n">${nb(ACT.v.gcu)}</td></tr></table>${src(ACT.v.source)}` : ''}</div>`;

  /* dossiers dans la commune */
  const d = ctx.DB.load(), fc = fold(loc.commune);
  const autres = [...Object.values(d.operations).filter(o => o.id !== op.id && fold(o.commune || ctx.DB.operationParcelles(o.id).map(k => (ctx.DB.parcelle(k) || {}).commune).join(' ')).includes(fc)).map(o => `<li><a href="#projets/${o.id}">${esc(o.nom)}</a> <span class="xs faint">projet</span></li>`),
    ...Object.values(d.opportunites).filter(o => !o.operationId && fold(o.commune).includes(fc)).map(o => `<li><a href="#pipeline/${o.id}">${esc(o.nom)}</a> <span class="xs faint">opportunité</span></li>`)];

  el.innerHTML = head + `<div class="stack-v">${marche}${demo}${conc}</div>` + refsCard(ctx, loc) +
    `<div class="card" style="margin-top:16px"><h3>Mes dossiers dans la commune</h3>${autres.length ? `<ul class="small">${autres.join('')}</ul>` : '<p class="small muted">Aucun autre dossier à ' + esc(loc.commune) + '.</p>'}</div>`;

  /* actions */
  const r2 = el.querySelector('#mkR2');
  if (r2) r2.onchange = () => { const v = Math.round(+r2.value); if (v >= 6 && v <= 50) { try { localStorage.setItem('terralis-rayon2', String(v)); } catch { } ctx.viewOp(op.id, 'marche'); } };
  el.querySelectorAll('[data-useprix]').forEach(b => b.onclick = () => {
    const k = b.dataset.useprix, v = px[k], r = v.annuel || v.semestre;
    const appart = k === 'appartements';
    const hk = appart ? 'prixAppart' : 'prixMaison';
    const surf0 = appart ? ctx.HYP.surfAppart : Math.round(ctx.HYP.maisonSBP * ctx.HYP.ratioHabMaison);
    const dl = ctx.dialog('Utiliser comme hypothèse', `<p class="small">Prix médian ${esc(TYPES[k].toLowerCase())} à ${esc(loc.commune)} : <b>${eur(r.p50)}</b> (${r.periode === 'Y' ? r.annee : (r.periode === 'S1' ? '1er' : '2e') + ' semestre ' + r.annee}, ${nb(r.n)} ventes${r.faible ? ', échantillon faible' : ''}).</p>
      <div class="field"><label for="mhK">Hypothèse du bilan</label><select id="mhK"><option value="${hk}">${esc(ctx.HL[hk][0])}</option><option value="prixReno">${esc(ctx.HL.prixReno[0])}</option></select></div>
      <div class="field"><label for="mhS">Surface habitable moyenne d'un bien vendu (m²)</label><input id="mhS" type="number" step="1" value="${surf0}"></div>
      <p class="small">Résultat : <b id="mhR"></b> €/m² habitable (prix médian ÷ surface, arrondi à 10 €).</p>
      <p class="xs faint">Statbel ne publie pas la surface des biens vendus : la surface est votre hypothèse et figure dans la source. Ce prix mêle biens anciens et neufs ; le neuf se vend en général plus cher.</p>`, `<button value="ok" id="mhOk">Utiliser</button>`);
    const q = s => dl.querySelector(s), upd = () => { q('#mhR').textContent = fmt(versM2(r.p50, +q('#mhS').value) || 0); };
    q('#mhS').oninput = upd; upd();
    q('#mhOk').onclick = ev => { const val = versM2(r.p50, +q('#mhS').value); if (!val) { ev.preventDefault(); return; }
      ctx.setHyp(q('#mhK').value, val, hypSrc(`médiane ${TYPES[k].toLowerCase()} ÷ ${q('#mhS').value} m²`, r.annee)); ctx.toast('Hypothèse enregistrée avec sa source'); };
  });
  const bt = el.querySelector('[data-useterrain]');
  if (bt) bt.onclick = () => { ctx.setHyp('prixLot', Math.round(tb.prix), hypSrc('prix moyen terrains à bâtir, série arrêtée', tb.annee)); ctx.toast('Hypothèse enregistrée avec sa source'); };
  el.querySelectorAll('[data-addavis]').forEach(b => b.onclick = () => { const a = AV.v.items[+b.dataset.addavis];
    addRef(ctx, { programme: a.titre, adresse: a.adresse.slice(0, 200), type: 'Projet concurrent', prixM2: null, date: a.date, source: 'Avis communal', statut: a.statut, detail: a.programme.join(', '), lien: a.lien, commune: loc.commune, ins: loc.ins }); });
  bindRefs(el, ctx, loc);
  // Instantané pour la présentation du comité (enregistré seulement s'il a changé, pour ne pas encombrer l'historique)
  try {
    const lignes = SNAP ? SNAP.prix : Object.entries(pxR).map(([k, v]) => v.annuel && { type: k, lib: TYPES[k], ...v.annuel }).filter(Boolean);
    const C = pourComite({ snap: SNAP, ech: ECH.ok ? null : String(ECH.e), prix: SB.ok ? { lignes, source: srcSB('prix') && { ...srcSB('prix'), url: srcSB('prix').url } } : { erreur: String(SB.e) }, avis: AV.ok ? AV.v : null, lot: LOT.ok ? LOT.v : null, pu: PU.ok ? PU.v : null, peb: PEB.ok ? PEB.v : null, loc });
    const sans = o => JSON.stringify(o, (k, v) => (k === 'date' && typeof v === 'string' && v.length === 10 && v === C.date ? undefined : v));
    const cur = (ctx.DB.load().operations[op.id] || {}).marche;
    // une panne passagère ne remplace pas un bloc déjà obtenu : on garde le précédent, avec ses propres dates de consultation
    if (cur && cur.ins === C.ins) C.blocs = C.blocs.map(b => { const o = b.indisponible && (cur.blocs || []).find(x => x.id === b.id && !x.indisponible); return o ? { ...o, conserve: `${b.indisponible} : chiffres de la consultation précédente` } : b; });
    if (!cur || sans(cur) !== sans(C)) ctx.DB.updateOperation(op.id, { marche: C }, 'données publiques du marché actualisées pour le comité');
  } catch (e) { console.warn('Instantané comité non enregistré', e); }
}

/* ---------- références de l'entreprise (cahier § 9.3), saisies par l'équipe ---------- */
export const REF_TYPES = ['Appartement neuf', 'Maison neuve', 'Terrain à bâtir', 'Projet concurrent', 'Autre'];
export const REF_SOURCES = ['Vente de l\'entreprise', 'Programme concurrent', 'Notaire', 'Agent immobilier', 'Avis communal', 'Autre'];
const HYP_DE_TYPE = { 'Appartement neuf': 'prixAppart', 'Maison neuve': 'prixMaison', 'Terrain à bâtir': 'prixLot' };
function addRef(ctx, r) {
  const op = ctx.DB.load().operations[ctx.op.id]; const refs = [...(op.references || []), { id: 'ref' + Date.now().toString(36), saisie: new Date().toISOString().slice(0, 10), ...r }];
  ctx.DB.updateOperation(op.id, { references: refs }, `référence : ${r.programme}`); ctx.toast('Ajouté aux références du projet'); ctx.viewOp(op.id, 'marche');
}
function refsCard(ctx, loc) {
  const { esc, fmt } = ctx, refs = ctx.DB.load().operations[ctx.op.id].references || [];
  return `<div class="card flush" style="margin-top:16px"><div class="card-h"><h3>Références de l'équipe et projets suivis</h3><span class="small faint">Prix du neuf et programmes concurrents, absents des statistiques publiques</span></div>
   <div class="scroll" style="margin-top:8px"><table class="stack"><thead><tr><th>Programme ou bien</th><th>Adresse</th><th>Type</th><th class="n">Prix €/m²</th><th>Date</th><th>Source</th><th>Statut / programme</th><th></th></tr></thead><tbody>
   ${refs.map(r => `<tr><td>${esc(r.programme)}${r.lien ? ` <a class="xs" href="${esc(r.lien)}" target="_blank" rel="noopener">lien</a>` : ''}</td><td class="small">${esc(r.adresse)}</td><td class="small">${esc(r.type)}</td><td class="n">${r.prixM2 ? fmt(r.prixM2) : '—'}</td><td class="small">${esc(r.date)}</td><td class="small">${esc(r.source)}</td><td class="small">${esc([r.statut, r.detail].filter(Boolean).join(' · '))}</td>
     <td>${r.prixM2 && HYP_DE_TYPE[r.type] ? `<button class="sm" data-refhyp="${esc(r.id)}">Utiliser comme hypothèse</button>` : ''} <button class="sm" data-refdel="${esc(r.id)}" aria-label="Retirer">×</button></td></tr>`).join('') || '<tr><td colspan="8" class="muted small">Aucune référence saisie.</td></tr>'}</tbody></table></div>
   <div class="filters" style="margin-top:10px"><input id="rfP" placeholder="Programme ou bien"><input id="rfA" placeholder="Adresse"><select id="rfT" aria-label="Type">${REF_TYPES.map(t => `<option>${t}</option>`).join('')}</select><input id="rfM" type="number" step="10" placeholder="Prix €/m²"><input id="rfD" type="date" aria-label="Date" value="${new Date().toISOString().slice(0, 10)}"><select id="rfS" aria-label="Source">${REF_SOURCES.map(t => `<option>${t}</option>`).join('')}</select><input id="rfX" placeholder="Statut, programme (ex. 24 appartements, en chantier)"><button class="sm" id="rfAdd">Ajouter</button></div></div>`;
}
function bindRefs(el, ctx, loc) {
  const q = s => el.querySelector(s);
  if (q('#rfAdd')) q('#rfAdd').onclick = () => { const p = q('#rfP').value.trim(); if (!p) { q('#rfP').focus(); return; }
    const m = parseFloat(q('#rfM').value); addRef(ctx, { programme: p, adresse: q('#rfA').value.trim(), type: q('#rfT').value, prixM2: Number.isFinite(m) && m > 0 ? m : null, date: q('#rfD').value, source: q('#rfS').value, detail: q('#rfX').value.trim(), commune: loc ? loc.commune : '', ins: loc ? loc.ins : '' }); };
  el.querySelectorAll('[data-refdel]').forEach(b => b.onclick = () => { const op = ctx.DB.load().operations[ctx.op.id]; ctx.DB.updateOperation(op.id, { references: (op.references || []).filter(r => r.id !== b.dataset.refdel) }, 'référence retirée'); ctx.viewOp(op.id, 'marche'); });
  el.querySelectorAll('[data-refhyp]').forEach(b => b.onclick = () => { const r = (ctx.DB.load().operations[ctx.op.id].references || []).find(x => x.id === b.dataset.refhyp); if (!r) return;
    const [y, mo] = String(r.date || '').split('-'); ctx.setHyp(HYP_DE_TYPE[r.type], r.prixM2, `Référence interne, ${mo || '??'}/${y || '????'} (${r.programme}, ${r.source.toLowerCase()})`); ctx.toast('Hypothèse enregistrée avec sa source'); });
}

/* ---------- graphiques de la démographie (onglet et présentation du comité) ---------- */
// Instantané sourcé des chiffres affichés, enregistré dans le projet (op.marche) pour que le dossier du comité
// reprenne exactement les mêmes valeurs, avec leurs sources et leurs années.
export const COULEURS_ECHELLES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac']; // ordre fixe, validé daltonisme
export function instantane(E, px, loc, sources, prixSource) {
  const r1 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
  return {
    date: new Date().toISOString().slice(0, 10), commune: loc.commune, ins: loc.ins, rayon2: E.rayon2, an: E.an, an0: E.an0 === E.an ? null : E.an0,
    ages: E.ages, periodes: { menages: E.men ? E.men.an : null, types: E.typ ? E.typ.an : null, revenus: E.rev ? E.rev.an : null },
    echelles: E.echelles.map(c => ({
      lib: c.lib, k: c.k || null, n: c.ins.length, total: c.pop.total || null, evol: c.pop.evol == null ? null : Math.round(c.pop.evol * 1000) / 1000,
      ages: c.pop.total ? Object.fromEntries(E.ages.map(a => [a, r1(c.pop.ages[a] / c.pop.total * 100)])) : null,
      menages: (c.men && c.men.menages) || null, taille: c.men && c.men.menages ? Math.round(c.men.personnes / c.men.menages * 100) / 100 : null,
      isoles: c.typ ? r1(c.typ.isoles) : null, enfants: c.typ ? r1(c.typ.enfants) : null,
      rev: c.rev && c.rev.officiel != null ? { officiel: c.rev.officiel } : c.rev && c.rev.min != null ? { min: c.rev.min, max: c.rev.max } : null,
    })),
    sources: sources.filter(Boolean).map(s => ({ titre: s.titre, url: s.url || null, periode: s.periode || null })),
    prix: Object.entries(px || {}).map(([k, v]) => v.annuel && { type: k, lib: TYPES[k], annee: v.annuel.annee, n: v.annuel.n, p25: v.annuel.p25, p50: v.annuel.p50, p75: v.annuel.p75, faible: !!v.annuel.faible }).filter(Boolean),
    prixSource: prixSource ? { titre: prixSource.titre, url: prixSource.url || null, periode: prixSource.periode || null } : null,
  };
}
const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (v, d = 0) => (+v).toLocaleString('fr-BE', { maximumFractionDigits: d, minimumFractionDigits: d });
// Barres verticales groupées (une couleur par série, ordre fixe), en SVG autonome. Une barre « plage » [min, max] est possible.
export function svgBarres({ categories, series, unite = '', dec = 0, zero = true }) {
  const W = 640, H = 230, L = 52, R = 8, T = 18, B = 40;
  const vals = series.flatMap(s => s.valeurs.flatMap(v => (Array.isArray(v) ? v : [v]))).filter(v => v != null);
  if (!vals.length) return '';
  let lo = zero ? Math.min(0, ...vals) : Math.min(...vals), hi = Math.max(0, ...vals);
  const step = (() => { const raw = (hi - lo) / 4 || 1, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw); })();
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step || step;
  const y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const gw = (W - L - R) / categories.length, ns = series.length, gap = 2, bw = Math.max(4, Math.min(28, (gw * 0.78 - gap * (ns - 1)) / ns));
  let g = '';
  for (let t = lo; t <= hi + 1e-9; t += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="currentColor" stroke-opacity="${t === 0 ? 0.35 : 0.1}"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end" font-size="11" fill="currentColor" fill-opacity=".65">${nf(t, step < 1 ? 1 : 0)}${unite === ' %' ? ' %' : ''}</text>`;
  categories.forEach((c, i) => {
    const x0 = L + i * gw + (gw - (ns * bw + gap * (ns - 1))) / 2;
    series.forEach((s, j) => {
      const v = s.valeurs[i]; if (v == null) return;
      const [a, b] = Array.isArray(v) ? v : [0, v], ya = y(Math.max(a, b)), yb = y(Math.min(a, b)), h = Math.max(1, yb - ya), x = x0 + j * (bw + gap);
      const tip = `${s.nom ? s.nom + ' · ' : ''}${c} : ${Array.isArray(v) ? `${nf(a, dec)} à ${nf(b, dec)}${unite} (écart entre communes)` : nf(v, dec) + unite}`;
      g += `<g><title>${xmlEsc(tip)}</title><rect x="${x}" y="${ya}" width="${bw}" height="${h}" rx="${Math.min(4, bw / 2)}" fill="${s.couleur}"${Array.isArray(v) ? ' fill-opacity=".45" stroke="' + s.couleur + '" stroke-width="1.5"' : ''}/></g>`;
      if (ns === 1) g += `<text x="${x + bw / 2}" y="${ya - 4}" text-anchor="middle" font-size="11" fill="currentColor">${Array.isArray(v) ? '' : nf(v, dec) + (unite === ' %' ? ' %' : '')}</text>`;
    });
    const lbl = String(c), lines = lbl.length > 16 ? [lbl.slice(0, lbl.lastIndexOf(' ', 16) > 0 ? lbl.lastIndexOf(' ', 16) : 16), lbl.slice(lbl.lastIndexOf(' ', 16) > 0 ? lbl.lastIndexOf(' ', 16) + 1 : 16)] : [lbl];
    g += `<text x="${L + i * gw + gw / 2}" y="${H - B + 15}" text-anchor="middle" font-size="11" fill="currentColor" fill-opacity=".8">${lines.map((t, k) => `<tspan x="${L + i * gw + gw / 2}" dy="${k ? 13 : 0}">${xmlEsc(t.slice(0, 22))}</tspan>`).join('')}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" style="width:100%;height:auto;display:block;color:var(--ink,#1F2D3D)" font-family="inherit">${g}</svg>`;
}
const legende = series => series.length < 2 ? '' : `<div class="xs" style="display:flex;flex-wrap:wrap;gap:4px 14px;margin:4px 0 2px">${series.map(s => `<span style="display:inline-flex;align-items:center;gap:6px"><i style="width:10px;height:10px;border-radius:3px;background:${s.couleur};display:inline-block"></i>${xmlEsc(s.nom)}</span>`).join('')}</div>`;
// Définitions des graphiques, communes à l'onglet (SVG) et au PowerPoint (graphiques natifs, modifiables).
export function graphiquesDemo(snap) {
  if (!snap || !snap.echelles) return [];
  const E = snap.echelles, libs = E.map(e => e.lib), out = [];
  const ser = (f) => E.map((e, i) => ({ nom: e.lib, couleur: COULEURS_ECHELLES[i], valeurs: [] })).map((s, i) => ({ ...s, valeurs: f(E[i]) }));
  if (E.some(e => e.ages)) out.push({ id: 'ages', titre: `Structure par âge au 1er janvier ${snap.an}`, sousTitre: 'Part de chaque classe d\'âge dans la population, en %', unite: ' %', dec: 1, categories: snap.ages.map(a => a.endsWith('+') ? a.slice(0, -1) + ' ans et +' : a + ' ans'), series: ser(e => snap.ages.map(a => e.ages ? e.ages[a] : null)) });
  if (snap.an0 && E.some(e => e.evol != null)) out.push({ id: 'evol', titre: `Évolution de la population de ${snap.an0} à ${snap.an}`, sousTitre: 'En %, calcul Terralis', unite: ' %', dec: 1, categories: libs, series: [{ nom: '', couleur: COULEURS_ECHELLES[0], valeurs: E.map(e => e.evol == null ? null : Math.round(e.evol * 1000) / 10) }] });
  if (E.some(e => e.isoles != null || e.enfants != null)) out.push({ id: 'menages', titre: `Types de ménages (${snap.periodes.types})`, sousTitre: 'Part des ménages privés, en %, pondérée par le nombre de ménages de chaque commune', unite: ' %', dec: 1, categories: libs, series: [{ nom: 'Personnes isolées', couleur: COULEURS_ECHELLES[0], valeurs: E.map(e => e.isoles) }, { nom: 'Ménages avec enfant(s)', couleur: COULEURS_ECHELLES[1], valeurs: E.map(e => e.enfants) }] });
  if (E.some(e => e.taille != null)) out.push({ id: 'taille', titre: `Taille moyenne des ménages (${snap.periodes.menages})`, sousTitre: 'Personnes par ménage privé', unite: '', dec: 2, zero: true, categories: libs, series: [{ nom: '', couleur: COULEURS_ECHELLES[0], valeurs: E.map(e => e.taille) }] });
  if (E.some(e => e.rev)) out.push({ id: 'revenus', titre: `Revenu médian par déclaration (revenus ${snap.periodes.revenus})`, sousTitre: 'En euros ; pour les zones, écart entre la commune la plus basse et la plus haute (barre claire)', unite: ' €', dec: 0, categories: libs, series: [{ nom: '', couleur: COULEURS_ECHELLES[0], valeurs: E.map(e => !e.rev ? null : e.rev.officiel != null ? e.rev.officiel : e.rev.min === e.rev.max ? e.rev.min : [e.rev.min, e.rev.max]) }] });
  return out;
}
export function htmlGraphiques(snap) {
  const G = graphiquesDemo(snap); if (!G.length) return '';
  return `<h4 style="margin:16px 0 6px">Graphiques <span class="xs faint">repris dans la présentation du comité</span></h4><div class="grid2 mk-graphs">${G.map(c => `<figure style="margin:0;min-width:0" data-graph="${c.id}"><figcaption class="small" style="font-weight:600">${xmlEsc(c.titre)}</figcaption><div class="xs faint">${xmlEsc(c.sousTitre)}</div>${legende(c.series)}${svgBarres(c)}</figure>`).join('')}</div>`;
}

// Bloc sérialisable lu par « Préparer le comité » (op.marche) : faits chiffrés, graphiques et listes, chacun avec sa source.
// Rien n'est estimé ; une source indisponible donne un bloc { indisponible: 'raison' }.
const srcC = (s, date) => s && { libelle: s.periode ? `${s.titre} (${s.periode})` : s.titre, url: s.url || s.page || null, date: s.date || date };
export function pourComite({ snap, ech, prix, avis, lot, pu, peb, loc, date = today() }) {
  const eurT = v => nf(v) + ' €', blocs = [];
  if (snap) {
    const S = snap.sources, by = re => S.find(s => re.test(s.titre)), sPop = srcC(by(/population|structure|TF_SOC/i) || S[0], date), sMen = srcC(by(/ménages privés/i), date), sTyp = srcC(by(/types de ménages/i), date), sRev = srcC(by(/revenus/i), date), sLim = srcC(by(/limites/i), date);
    const c = snap.echelles[0], faits = [], put = (cle, libelle, valeur, affiche, source) => { if (valeur != null && Number.isFinite(+valeur)) faits.push({ cle, libelle, valeur: +valeur, affiche, source }); };
    put('population', `Population de ${snap.commune} au 1er janvier ${snap.an}`, c.total, nf(c.total), sPop);
    if (snap.an0) put('evolPopulation', `Évolution de la population de ${snap.commune} depuis ${snap.an0}`, c.evol, pctTxt(c.evol), { ...sPop, libelle: sPop.libelle + ', calcul Terralis' });
    snap.echelles.slice(1).forEach((e, i) => put('population_' + (e.k || ['rayon5', 'rayon2'][i] || i), `Population, ${e.lib.toLowerCase().startsWith('communes') ? e.lib.toLowerCase() : e.lib} (${e.n} communes)`, e.total, nf(e.total), sPop));
    put('menages', `Ménages privés à ${snap.commune} (${snap.periodes.menages})`, c.menages, nf(c.menages), sMen);
    put('tailleMenages', `Taille moyenne des ménages à ${snap.commune}`, c.taille, nf(c.taille, 2), sMen);
    put('isoles', `Personnes isolées parmi les ménages à ${snap.commune} (${snap.periodes.types})`, c.isoles, nf(c.isoles, 1) + ' %', sTyp);
    if (c.rev && c.rev.officiel != null) put('revenuMedian', `Revenu médian par déclaration à ${snap.commune} (revenus ${snap.periodes.revenus})`, c.rev.officiel, eurT(c.rev.officiel), sRev);
    const srcOfG = { ages: sPop, evol: sPop, menages: sTyp, taille: sMen, revenus: sRev };
    const graphiques = graphiquesDemo(snap).map(g => ({
      id: g.id, titre: g.titre, type: 'bar', unite: g.unite.trim(), categories: g.categories,
      series: g.series.map(s => ({ nom: s.nom || g.titre, valeurs: s.valeurs.map(v => (Array.isArray(v) ? null : v)) })),
      source: srcOfG[g.id], note: [g.sousTitre, g.id === 'revenus' ? snap.echelles.filter(e => e.rev && e.rev.min != null && e.rev.min !== e.rev.max).map(e => `${e.lib} : ${eurT(e.rev.min)} à ${eurT(e.rev.max)} selon la commune`).join(' ; ') : '', g.id !== 'ages' || snap.echelles.length < 2 ? '' : `Zones : communes dont le territoire touche le cercle autour du centre des parcelles (${sLim ? sLim.libelle : 'limites SPW'})`].filter(Boolean).join('. '),
    }));
    blocs.push({ id: 'demographie', titre: 'Démographie et territoire', faits, graphiques, liste: [] });
  } else blocs.push({ id: 'demographie', titre: 'Démographie et territoire', indisponible: ech || 'données non chargées' });
  if (prix && prix.lignes && prix.lignes.length) {
    const sP = srcC(prix.source, date), L = prix.lignes;
    blocs.push({ id: 'prix', titre: 'Prix de transaction', faits: L.map(r => ({ cle: 'prix_' + r.type, libelle: `Prix médian, ${r.lib.toLowerCase()} à ${loc.commune} (${r.annee}, ${r.n} ventes${r.faible ? ', échantillon faible' : ''})`, valeur: r.p50, affiche: eurT(r.p50), source: sP })),
      graphiques: [{ id: 'prix', titre: `Prix de transaction à ${loc.commune} (${[...new Set(L.map(r => r.annee))].join(', ')})`, type: 'bar', unite: '€', categories: L.map(r => r.lib), series: [{ nom: '1er quartile', valeurs: L.map(r => r.p25) }, { nom: 'Médiane', valeurs: L.map(r => r.p50) }, { nom: '3e quartile', valeurs: L.map(r => r.p75) }], source: sP, note: 'Prix réellement payés dans les actes, biens existants et neufs confondus, par logement entier : ni prix affichés, ni estimations.' + (L.some(r => r.faible) ? ` Échantillon faible (moins de ${SEUIL_FAIBLE} ventes) : ${L.filter(r => r.faible).map(r => r.lib.toLowerCase()).join(', ')}.` : '') }],
      liste: [] });
  } else blocs.push({ id: 'prix', titre: 'Prix de transaction', indisponible: (prix && prix.erreur) || 'aucune vente publiée pour cette commune' });
  const liste = [], faitsC = [], grC = [];
  if (avis && avis.items) avis.items.slice(0, 15).forEach(a => liste.push({ texte: `${a.titre}${a.programme.length ? ' : ' + a.programme.join(', ') : ''}${a.adresse ? ' (' + a.adresse.slice(0, 120) + ')' : ''}`, statut: a.statut, date: a.date, source: srcC(avis.source, date) }));
  if (lot && lot.items) lot.items.slice(0, 10).forEach(l => liste.push({ texte: `Permis d'urbanisation ${l.ref || l.code}${l.distance != null ? ` à ${nf(l.distance)} m` : ''}`, statut: l.statut || l.decision || '', date: l.date, source: srcC(lot.source, date) }));
  if (pu && pu.items) pu.items.slice(0, 8).forEach(p => liste.push({ texte: `Permis unique à volet commercial : ${p.nom}${p.adresse ? ' (' + p.adresse + ')' : ''}`, statut: p.avis ? 'Avis ' + p.avis.toLowerCase() : '', date: p.date, source: srcC(pu.source, date) }));
  if (peb && peb.par) {
    const ys = Object.keys(peb.par).sort().slice(-6), sPeb = srcC(peb.source, date), ty = [...new Set(ys.flatMap(y => Object.keys(peb.par[y])))];
    if (ys.length) grC.push({ id: 'peb', titre: `Logements neufs certifiés PEB à ${loc.commune}`, type: 'bar', unite: 'logements', categories: ys, series: ty.map(t => ({ nom: t, valeurs: ys.map(y => peb.par[y][t] || 0) })), source: sPeb, note: 'Un certificat PEB est établi à la réception de chaque logement neuf : c\'est la production livrée, pas les projets à venir.' + (ys.includes(String(new Date().getFullYear())) ? ' Année en cours incomplète.' : '') });
    const y0 = ys.filter(y => +y < new Date().getFullYear()).pop();
    if (y0) { const n = Object.values(peb.par[y0]).reduce((a, b) => a + b, 0); faitsC.push({ cle: 'pebNeufs', libelle: `Logements neufs certifiés à ${loc.commune} en ${y0}`, valeur: n, affiche: nf(n), source: sPeb }); }
  }
  if (avis || lot || pu || peb) blocs.push({ id: 'concurrence', titre: 'Concurrence et projets proches', faits: faitsC, graphiques: grC, liste, note: avis && !avis.couverte ? `${loc.commune} ne publie pas ses avis d'enquête par iMio : liste incomplète, à compléter par les références de l'équipe.` : '' });
  else blocs.push({ id: 'concurrence', titre: 'Concurrence et projets proches', indisponible: 'sources indisponibles' });
  return { date, commune: loc.commune, ins: loc.ins, blocs };
}
