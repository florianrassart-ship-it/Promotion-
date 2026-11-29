// Terralis · prospection automatique par critères, sur n'importe quelle commune wallonne.
// Principe : tout est calculé ici, à partir des couches publiques du SPW interrogées en direct
// (via le relais /api/spw, mis en cache 24 h). Rien n'est inventé : une couche indisponible est
// signalée « À confirmer », jamais remplacée par une valeur par défaut.
//
// Déroulé d'une recherche (une commune) :
//   1. toutes les parcelles cadastrales de la commune (CADMAP 2025), par pages de 2 000 ;
//   2. tri sur la surface calculée et sur la part située dans les zones choisies du plan de secteur ;
//   3. vérification détaillée des meilleures : bâtiments cadastraux, aléa d'inondation, BDES,
//      permis d'urbanisation, SOL, façade sur domaine non cadastré ;
//   4. score (même barème que la zone test) et recommandation de programme par le simulateur.
// Les parts (zone, bâti, inondation) sont estimées par échantillonnage régulier de points dans la
// parcelle (environ 200 points), méthode indiquée à l'écran.

export const SPW_PATH = '/arcgis/rest/services';
let BASE = (typeof location !== 'undefined' && location.hostname === 'geoservices.wallonie.be') ? SPW_PATH : '/api/spw' + SPW_PATH;
export function setBase(b) { BASE = b; }
const PUBLIC = 'https://geoservices.wallonie.be' + SPW_PATH;

export const LAYERS = {
  parcelles: ['PLAN_REGLEMENT/CADMAP_2025_PARCELLES', 0, 'Plan parcellaire cadastral 2025 (CADMAP), SPF Finances / SPW'],
  batiments: ['PLAN_REGLEMENT/CADMAP_2025_PARCELLES', 1, 'Bâtiments cadastraux 2025 (CADMAP), SPF Finances / SPW'],
  pds:       ['AMENAGEMENT_TERRITOIRE/PDS', 22, 'Plan de secteur, zones d\'affectation, SPW'],
  alea:      ['EAU/ALEA_INOND', 2, 'Aléa d\'inondation (débordement et ruissellement), SPW'],
  bdes:      ['SOL_SOUS_SOL/BDES_INVENTAIRE', 0, 'Banque de données de l\'état des sols (BDES), SPW'],
  lot:       ['AMENAGEMENT_TERRITOIRE/LOT', 0, 'Permis d\'urbanisation (lotissements), SPW'],
  sol:       ['AMENAGEMENT_TERRITOIRE/SOL', 0, 'Schémas d\'orientation locaux et anciens PCA, SPW'],
};
export function sourceUrl(k) { const [s, l] = LAYERS[k]; return `${PUBLIC}/${s}/MapServer/${l}`; }
export function sourceNom(k) { return LAYERS[k][2]; }
function url(k) { const [s, l] = LAYERS[k]; return `${BASE}/${s}/MapServer/${l}/query`; }

// Zones du plan de secteur proposées comme critère (codes AFFECT du SPW).
export const ZONES = {
  H01: 'Habitat',
  H02: 'Habitat à caractère rural',
  D01: 'Aménagement communal concerté (ZACC)',
  A01: 'Activité économique mixte',
};
export const ZONES_LOGEMENT = ['H01', 'H02'];

export const DEFAUTS = {
  ins: '', zones: ['H01', 'H02'], partZone: 50, surfMin: 1000, surfMax: 20000, batiMax: 15,
  exclAleaE: true, exclAleaM: false, exclBdes: false, exclLot: false, facadeMin: 0, maxDetail: 150, densMax: 35,
  programmes: ['A', 'B', 'C', 'D'],
};

/* ---------------- accès aux services ---------------- */
async function q(key, params, fetchFn) {
  const p = new URLSearchParams({ f: 'json', ...params });
  const r = await fetchFn(`${url(key)}?${p}`);
  if (!r.ok) throw new Error(`${key} : HTTP ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(`${key} : ${j.error.message || 'erreur du service'}`);
  return j;
}
// Toutes les pages d'une requête (le SPW renvoie 2 000 objets au plus par appel).
async function qAll(key, params, fetchFn, page = 2000) {
  const out = [];
  for (let off = 0; off < 200000; off += page) {
    const j = await q(key, { ...params, resultOffset: String(off), resultRecordCount: String(page), orderByFields: 'OBJECTID' }, fetchFn);
    out.push(...(j.features || []));
    if (!j.exceededTransferLimit && (j.features || []).length < page) break;
  }
  return out;
}
// Exécute des tâches avec un nombre limité d'appels simultanés.
export async function pool(items, n, fn) {
  const res = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; res[k] = await fn(items[k], k); } }));
  return res;
}
const envParams = e => ({ geometry: JSON.stringify({ xmin: e[0], ymin: e[1], xmax: e[2], ymax: e[3] }), geometryType: 'esriGeometryEnvelope', inSR: '31370', spatialRel: 'esriSpatialRelIntersects', outSR: '31370' });
const polyParams = rings => ({ geometry: JSON.stringify({ rings: rings.map(r => r.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10])) }), geometryType: 'esriGeometryPolygon', inSR: '31370', spatialRel: 'esriSpatialRelIntersects', outSR: '31370' });

// Liste des communes du plan parcellaire, avec leur nombre de parcelles.
export async function communes(fetchFn = fetch) {
  const j = await q('parcelles', { where: '1=1', groupByFieldsForStatistics: 'COMMUNE,NOM_COMMUNE',
    outStatistics: JSON.stringify([{ statisticType: 'count', onStatisticField: 'OBJECTID', outStatisticFieldName: 'N' }]) }, fetchFn);
  return (j.features || []).map(f => ({ ins: f.attributes.COMMUNE, nom: f.attributes.NOM_COMMUNE, n: f.attributes.N }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

// Parcelles d'une commune (géométrie simplifiée à 0,5 m, coordonnées au décimètre).
export async function parcellesCommune(ins, fetchFn = fetch, onProgress = () => {}) {
  const where = `COMMUNE='${String(ins).replace(/[^0-9]/g, '')}'`;
  const c = await q('parcelles', { where, returnCountOnly: 'true' }, fetchFn);
  const n = c.count || 0, pages = Math.ceil(n / 2000); let done = 0;
  const res = await pool([...Array(pages).keys()], 4, async i => {
    const j = await q('parcelles', { where, outFields: 'CAPAKEY,DIV_NOM,SECT', returnGeometry: 'true', outSR: '31370', geometryPrecision: '1', maxAllowableOffset: '0.5',
      resultOffset: String(i * 2000), resultRecordCount: '2000', orderByFields: 'OBJECTID' }, fetchFn);
    done++; onProgress(done, pages, n);
    return j.features || [];
  });
  return { total: n, features: res.flat().filter(f => f.geometry && f.geometry.rings && f.geometry.rings.length) };
}

/* ---------------- géométrie (Lambert belge 72, mètres) ---------------- */
export function ringArea(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return a / 2; }
// Surface d'un polygone ArcGIS : anneaux extérieurs moins les trous, quel que soit le sens.
export function polyArea(rings) {
  if (rings.length === 1) return Math.abs(ringArea(rings[0]));
  // anneau intérieur à un autre anneau = trou
  let s = 0;
  rings.forEach((r, i) => { const a = Math.abs(ringArea(r)); const [x, y] = r[0]; const hole = rings.some((o, j) => j !== i && Math.abs(ringArea(o)) > a && inRing(x, y, o)); s += hole ? -a : a; });
  return Math.max(0, s);
}
export function bbox(rings) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const r of rings) for (const [x, y] of r) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; }
function inRing(x, y, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
// Règle pair-impair sur tous les anneaux : gère les trous.
export function inPoly(x, y, rings) { let c = false; for (const r of rings) if (inRing(x, y, r)) c = !c; return c; }
const inBox = (x, y, b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
export const overlap = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
// Points d'échantillonnage : grille régulière dans la parcelle (environ n points).
export function samplePoints(rings, n = 200) {
  const b = bbox(rings), A = polyArea(rings); if (!(A > 0)) return [];
  const W = b[2] - b[0], H = b[3] - b[1]; let step = Math.max(0.5, Math.sqrt(A / n)), pts = [];
  for (let k = 0; k < 3; k++) {
    // grille alignée sur la boîte englobante (pas ajusté pour tomber juste sur la largeur et la hauteur)
    const nx = Math.max(1, Math.round(W / step)), ny = Math.max(1, Math.round(H / step)), sx = W / nx, sy = H / ny;
    pts = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = b[0] + (i + 0.5) * sx, y = b[1] + (j + 0.5) * sy; if (inPoly(x, y, rings)) pts.push([x, y]); }
    if (pts.length >= n / 3) break; step /= 2;
  }
  return pts;
}
// Prépare des polygones (boîte englobante + index des arêtes par bandes horizontales) pour des
// tests point-dans-polygone rapides, même sur les grandes zones du plan de secteur (milliers de sommets).
export function prepOne(rings, a = {}) {
  const b = bbox(rings); let n = 0; for (const r of rings) n += r.length;
  const o = { rings, b, a };
  if (n > 64) {
    const B = Math.min(512, Math.ceil(n / 8)), h = (b[3] - b[1]) / B || 1, bands = Array.from({ length: B }, () => []);
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi === yj) continue;
      const lo = Math.max(0, Math.floor((Math.min(yi, yj) - b[1]) / h)), hi = Math.min(B - 1, Math.floor((Math.max(yi, yj) - b[1]) / h));
      for (let k = lo; k <= hi; k++) bands[k].push(xi, yi, xj, yj);
    }
    o.bands = bands; o.h = h;
  }
  return o;
}
export const prep = (features, attr = f => f.attributes || {}) => features.filter(f => f.geometry && f.geometry.rings).map(f => prepOne(f.geometry.rings, attr(f)));
export function inPrep(x, y, p) {
  if (!inBox(x, y, p.b)) return false;
  if (!p.bands) return inPoly(x, y, p.rings);
  const e = p.bands[Math.min(p.bands.length - 1, Math.floor((y - p.b[1]) / p.h))]; let c = false;
  for (let i = 0; i < e.length; i += 4) { const xi = e[i], yi = e[i + 1], xj = e[i + 2], yj = e[i + 3]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; }
  return c;
}
// Part des points tombant dans au moins un polygone (option : filtre sur les attributs).
export function share(pts, polys, keep = () => true) {
  if (!pts.length) return 0; let k = 0;
  const ps = polys.filter(p => keep(p.a));
  for (const [x, y] of pts) if (ps.some(p => inPrep(x, y, p))) k++;
  return k / pts.length;
}
const touches = (p, polys) => polys.filter(z => overlap(z.b, p.b) && p.pts.some(([x, y]) => inPrep(x, y, z)));

// Index spatial simple (grille de 100 m) pour retrouver les parcelles voisines.
export function gridIndex(items, cell = 100) {
  const g = new Map();
  items.forEach((it, i) => { const b = it.b; for (let cx = Math.floor(b[0] / cell); cx <= Math.floor(b[2] / cell); cx++) for (let cy = Math.floor(b[1] / cell); cy <= Math.floor(b[3] / cell); cy++) { const k = cx + ':' + cy; if (!g.has(k)) g.set(k, []); g.get(k).push(i); } });
  return { at(x, y) { return g.get(Math.floor(x / cell) + ':' + Math.floor(y / cell)) || []; } };
}
// Façade sur domaine non cadastré (voirie, en général) : longueur du contour dont le côté extérieur,
// à 1,5 m, ne tombe dans aucune parcelle cadastrée. Même définition que la zone test. Estimation.
export function facade(p, all, idx, step = 2, off = 1.5) {
  let L = 0;
  for (const r of p.rings) for (let i = 0; i + 1 < r.length; i++) {
    const [x1, y1] = r[i], [x2, y2] = r[i + 1], dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy); if (len < 0.5) continue;
    const nx = -dy / len, ny = dx / len, k = Math.max(1, Math.round(len / step));
    for (let s = 0; s < k; s++) {
      const t = (s + 0.5) / k, mx = x1 + dx * t, my = y1 + dy * t;
      // côté extérieur : celui des deux qui n'est pas dans la parcelle elle-même
      let ox = mx + nx * off, oy = my + ny * off;
      if (inPoly(ox, oy, p.rings)) { ox = mx - nx * off; oy = my - ny * off; if (inPoly(ox, oy, p.rings)) continue; }
      const hit = idx.at(ox, oy).some(j => all[j] !== p && inBox(ox, oy, all[j].b) && inPoly(ox, oy, all[j].rings));
      if (!hit) L += len / k;
    }
  }
  return Math.round(L);
}

/* ---------------- barème et recommandation ---------------- */
const pc = v => Math.round(v * 100) + ' %';
const fm2 = v => Math.round(v).toLocaleString('fr-BE') + ' m²';
// Même barème que le score de la zone test (index.html, build()), appliqué aux données en direct.
export function score(c) {
  const parts = [], add = (l, v) => parts.push([l, v]);
  add(`Zone d'habitat au plan de secteur (${pc(c.hab)})`, Math.round(30 * c.hab));
  if (c.zacc > 0.05) add('Partie en ZACC : procédure préalable', -Math.round(15 * c.zacc));
  add(`Surface (${fm2(c.A)})`, Math.min(30, Math.round(c.A / 200)));
  if (c.bratio == null) add('Part bâtie : à confirmer (couche indisponible)', 0);
  else add(`Part bâtie (${pc(c.bratio)})`, c.bratio < 0.1 ? 20 : c.bratio < 0.3 ? 10 : 0);
  if (c.front == null) add('Façade : à confirmer', 0);
  else add(c.front >= 15 ? 'Façade sur domaine non cadastré ≥ 15 m' : c.front > 0 ? 'Façade courte' : 'Aucune façade détectée', c.front >= 15 ? 10 : c.front > 0 ? 3 : -10);
  if (c.aleaE > 0.05) add('Aléa d\'inondation élevé', -20); else if (c.aleaM > 0.05) add('Aléa d\'inondation moyen', -8);
  if (c.bdes === 1) add('Démarches sol prévues (BDES)', -10);
  return { parts, total: Math.max(0, Math.min(100, parts.reduce((t, [, v]) => t + v, 0))) };
}
export const potentiel = s => s >= 70 ? 'Fort' : s >= 50 ? 'Moyen' : 'Faible';

// Recommandation : le programme qui dégage le prix de terrain le plus élevé avec les hypothèses
// en cours (méthode marge sur chiffre d'affaires), parmi les programmes cochés par l'utilisateur et
// sous la densité maximale qu'il a fixée. Un immeuble trop dense est ramené à cette densité en
// réduisant son emprise (même nombre de niveaux), et c'est indiqué.
export function recommande(c, Calc, H, programmes = ['A', 'B', 'C', 'D'], densMax = null) {
  if (!(c.hab > 0)) return { ok: false, motif: 'Aucune part en zone d\'habitat : pas de programme de logement calculé.' };
  const p = { A: c.A, hab: c.hab, built: c.built || 0, front: c.front || 0 };
  const habHa = c.A * c.hab / 10000, dens = n => habHa > 0 ? n / habHa : 0;
  const S = Calc.scenarios(p, H), notes = {};
  if (densMax > 0 && S.B && S.B.n > 0 && dens(S.B.n) > densMax) {
    const k = densMax / dens(S.B.n), H2 = { ...H, empriseB: H.empriseB * k };
    S.B = Calc.scenarios(p, H2).B; S.B._H = H2;
    notes.B = `Immeuble ramené à votre densité maximale de ${densMax} logements/ha (emprise ${Math.round(H2.empriseB * 100)} % au lieu de ${Math.round(H.empriseB * 100)} %).`;
  }
  const opts = Object.entries(S).filter(([k, v]) => programmes.includes(k) && v.n > 0).map(([k, v]) => ({ k, v, b: Calc.bilan(v, 'ca', v._H || H), d: dens(v.n) }))
    .filter(x => x.b && !(densMax > 0 && x.d > densMax * 1.0001));
  const best = opts.filter(x => x.b.L > 0).sort((a, b) => b.b.L - a.b.L)[0];
  if (!best) return { ok: false, motif: opts.length ? 'Aucun programme ne dégage de prix de terrain positif avec vos hypothèses.' : 'Aucun programme possible avec vos ratios et votre densité maximale.' };
  const v = best.v;
  return { ok: true, k: best.k, nom: v.nom, n: v.n, unit: v.unit, densite: habHa > 0 ? Math.round(best.d) : null,
    L: best.b.L, Lm2: best.b.L / c.A, ca: best.b.ca, marge: best.b.marge,
    autres: opts.filter(x => x !== best).map(x => ({ k: x.k, nom: x.v.nom, n: x.v.n, unit: x.v.unit, L: x.b.L, densite: Math.round(x.d) })),
    notes: [notes[best.k], ...(v.notes || []), c.h02 > 0.5 ? 'Zone d\'habitat à caractère rural : gabarit et densité à confirmer avec la commune.' : null].filter(Boolean) };
}

// Verdict après l'analyse complète (spw.js analyseParcel + resume) : règle simple et affichée.
export function verdict(items, erreurs = []) {
  const der = items.filter(i => i.cat === 'derogation').length, conf = items.filter(i => i.cat === 'confirmer').length;
  if (der) return { cls: 'st-bad', t: 'Contrainte forte à lever', d: `${der} point(s) demandant une dérogation ou un avis spécifique, ${conf} à confirmer.` };
  if (erreurs.length) return { cls: 'st-check', t: 'Analyse incomplète', d: `${erreurs.length} couche(s) indisponible(s) ; ${conf} point(s) à confirmer.` };
  if (conf > 1) return { cls: 'st-check', t: 'À approfondir avec la commune', d: `${conf} point(s) à confirmer (documents communaux, plan de secteur, sol).` };
  return { cls: 'st-ok', t: 'Rien de bloquant détecté', d: 'Aucune contrainte forte dans les couches régionales. Ne remplace pas un certificat d\'urbanisme.' };
}

/* ---------------- recherche complète ---------------- */
// cr : critères (voir DEFAUTS). opts : { fetchFn, onStep(texte, avancement 0..1), Calc, H }.
export async function rechercher(cr0, opts = {}) {
  const cr = { ...DEFAUTS, ...cr0 };
  const fetchFn = opts.fetchFn || fetch, step = opts.onStep || (() => {});
  const date = new Date().toISOString(), avert = [];
  if (!cr.ins) throw new Error('Choisissez une commune.');
  if (!cr.zones.length) throw new Error('Choisissez au moins une zone du plan de secteur.');

  step('Chargement du plan parcellaire de la commune…', 0.02);
  const pc0 = await parcellesCommune(cr.ins, fetchFn, (d, n, tot) => step(`Plan parcellaire : page ${d} sur ${n} (${tot.toLocaleString('fr-BE')} parcelles)`, 0.02 + 0.45 * d / n));
  const all = pc0.features.map(f => { const rings = f.geometry.rings; return { k: f.attributes.CAPAKEY, div: f.attributes.DIV_NOM, sect: f.attributes.SECT, rings, b: bbox(rings), A: polyArea(rings) }; });
  const ext = all.reduce((e, p) => [Math.min(e[0], p.b[0]), Math.min(e[1], p.b[1]), Math.max(e[2], p.b[2]), Math.max(e[3], p.b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const f1 = all.filter(p => p.A >= cr.surfMin && p.A <= cr.surfMax);

  step('Zones du plan de secteur…', 0.5);
  const codes = [...new Set([...cr.zones, ...ZONES_LOGEMENT, 'D01'])];
  const zf = await qAll('pds', { ...envParams(ext), where: `AFFECT IN (${codes.map(c => `'${c.replace(/[^A-Z0-9]/g, '')}'`).join(',')})`, outFields: 'AFFECT,DESCRIPTION,ART_CODT', returnGeometry: 'true', maxAllowableOffset: '1', geometryPrecision: '1' }, fetchFn);
  const zones = prep(zf);
  const sel = new Set(cr.zones);
  for (const p of f1) {
    p.pts = samplePoints(p.rings);
    // zone de chaque point (une seule passe), puis parts par famille de zones
    const zs = zones.filter(z => overlap(z.b, p.b)), code = p.pts.map(([x, y]) => { const z = zs.find(z => inPrep(x, y, z)); return z ? z.a.AFFECT : null; });
    const part = f => p.pts.length ? code.filter(c => c && f(c)).length / p.pts.length : 0;
    p.zSel = part(c => sel.has(c)); p.hab = part(c => ZONES_LOGEMENT.includes(c)); p.h02 = part(c => c === 'H02'); p.zacc = part(c => c === 'D01');
    p.zLib = [...new Set(code.filter(Boolean))].map(c => ZONES[c] || c);
  }
  const f2 = f1.filter(p => p.zSel * 100 >= cr.partZone);
  // ordre de vérification : la plus grande surface dans les zones choisies d'abord
  f2.sort((a, b) => b.A * b.zSel - a.A * a.zSel);
  const det = f2.slice(0, cr.maxDetail);
  if (f2.length > det.length) avert.push(`${f2.length} parcelles passent les critères de surface et de zone ; seules les ${det.length} plus grandes (surface dans la zone) sont vérifiées en détail. Augmentez la limite ou resserrez les critères pour voir les autres.`);

  step('Permis d\'urbanisation et SOL de la commune…', 0.55);
  const couche = async (k, params) => { try { return prep(await qAll(k, { ...envParams(ext), returnGeometry: 'true', maxAllowableOffset: '1', geometryPrecision: '1', ...params }, fetchFn)); } catch (e) { avert.push(`${sourceNom(k)} indisponible (${e.message}) : critère à confirmer.`); return null; } };
  const lots = await couche('lot', { where: '1=1', outFields: 'CODEUNIQUE,STATUT,LIENDOC' });
  const sols = await couche('sol', { where: '1=1', outFields: 'CODECARTO,LIBELLE,LIENDOC' });

  step('Façades sur voirie…', 0.6);
  const idx = gridIndex(all);
  for (const p of det) p.front = facade(p, all, idx);

  step('État des sols (BDES)…', 0.62);
  let bdesOk = true; const bdes = new Map();
  try {
    for (let i = 0; i < det.length; i += 80) {
      const keys = det.slice(i, i + 80).map(p => `'${p.k.replace(/'/g, "''")}'`).join(',');
      const j = await q('bdes', { where: `CAPAKEY IN (${keys})`, outFields: 'CAPAKEY,POLLUE,URL_BDES', returnGeometry: 'false' }, fetchFn);
      for (const f of j.features || []) bdes.set(f.attributes.CAPAKEY, f.attributes);
    }
  } catch (e) { bdesOk = false; avert.push(`BDES indisponible (${e.message}) : état des sols à confirmer.`); }

  let fait = 0;
  await pool(det, 6, async p => {
    const [bt, al] = await Promise.allSettled([
      qAll('batiments', { ...polyParams(p.rings), where: '1=1', outFields: 'OBJECTID', returnGeometry: 'true', geometryPrecision: '1' }, fetchFn),
      qAll('alea', { ...polyParams(p.rings), where: 'CODEALEA>=10', outFields: 'CODEALEA,VALEUR,TYPEALEA', returnGeometry: 'true', maxAllowableOffset: '1', geometryPrecision: '1' }, fetchFn),
    ]);
    if (bt.status === 'fulfilled') { const ps = prep(bt.value); p.bratio = share(p.pts, ps); p.built = p.bratio * p.A; p.nbld = touches(p, ps).length; }
    else { p.bratio = null; p.built = null; p.err = (p.err || []).concat('bâtiments'); }
    if (al.status === 'fulfilled') { const ps = prep(al.value); p.aleaE = share(p.pts, ps, a => a.CODEALEA >= 30); p.aleaM = share(p.pts, ps, a => a.CODEALEA === 20); p.aleaF = share(p.pts, ps, a => a.CODEALEA === 10); p.aleaTypes = [...new Set(ps.map(x => x.a.TYPEALEA).filter(Boolean))]; }
    else { p.aleaE = p.aleaM = p.aleaF = null; p.err = (p.err || []).concat('inondation'); }
    const b = bdes.get(p.k); p.bdes = !bdesOk ? null : b ? 1 : 0; p.bdesCode = b ? b.POLLUE : null; p.bdesUrl = b && b.URL_BDES;
    p.lot = lots ? touches(p, lots).map(l => l.a) : null;
    p.sol = sols ? touches(p, sols).map(l => l.a) : null;
    fait++; step(`Vérification détaillée : ${fait} sur ${det.length} parcelles (bâtiments, inondation)`, 0.62 + 0.36 * fait / det.length);
  });

  const out = [];
  for (const p of det) {
    const motifs = [];
    if (p.bratio != null && p.bratio * 100 > cr.batiMax) motifs.push(`part bâtie ${pc(p.bratio)}`);
    if (cr.exclAleaE && p.aleaE > 0.05) motifs.push('aléa d\'inondation élevé');
    if (cr.exclAleaM && p.aleaM > 0.05) motifs.push('aléa d\'inondation moyen');
    if (cr.exclBdes && p.bdes === 1) motifs.push('BDES');
    if (cr.exclLot && p.lot && p.lot.length) motifs.push('permis d\'urbanisation');
    if (cr.facadeMin > 0 && p.front < cr.facadeMin) motifs.push(`façade ${p.front} m`);
    const s = score(p);
    const rec = opts.Calc ? recommande(p, opts.Calc, opts.H, cr.programmes, cr.densMax) : null;
    const aConfirmer = [p.bratio == null && 'part bâtie', p.aleaE == null && 'inondation', p.bdes == null && 'état des sols', p.lot == null && 'permis d\'urbanisation', p.sol == null && 'SOL'].filter(Boolean);
    out.push({ k: p.k, div: p.div, sect: p.sect, A: Math.round(p.A), zSel: p.zSel, hab: p.hab, h02: p.h02, zacc: p.zacc, zones: p.zLib,
      bratio: p.bratio, built: p.built == null ? null : Math.round(p.built), nbld: p.nbld, front: p.front,
      aleaE: p.aleaE, aleaM: p.aleaM, aleaF: p.aleaF, aleaTypes: p.aleaTypes || [], bdes: p.bdes, bdesUrl: p.bdesUrl,
      lot: p.lot && p.lot.map(l => ({ code: l.CODEUNIQUE, statut: l.STATUT, lien: l.LIENDOC })), sol: p.sol && p.sol.map(l => ({ code: l.CODECARTO, libelle: l.LIBELLE, lien: l.LIENDOC })),
      score: s.total, parts: s.parts, potentiel: potentiel(s.total), rec, exclu: motifs, aConfirmer, rings: p.rings });
  }
  const Lof = r => r.rec && r.rec.ok ? r.rec.L : -Infinity;
  out.sort((a, b) => (a.exclu.length - b.exclu.length) || (b.score - a.score) || (Lof(b) - Lof(a)) || (b.A - a.A));
  step('Terminé', 1);
  return { criteres: cr, date, total: pc0.total, entonnoir: { commune: all.length, surface: f1.length, zone: f2.length, verifiees: det.length, retenues: out.filter(r => !r.exclu.length).length },
    resultats: out, avertissements: avert, sources: ['parcelles', 'batiments', 'pds', 'alea', 'bdes', 'lot', 'sol'].map(k => ({ nom: sourceNom(k), url: sourceUrl(k) })) };
}

/* ---------------- export ---------------- */
export function csv(res, sep = ';') {
  const n = v => v == null ? 'À confirmer' : String(v).replace('.', ',');
  const p = v => v == null ? 'À confirmer' : Math.round(v * 100) + '%';
  const head = ['Rang', 'CaPaKey', 'Division', 'Section', 'Surface calculée m²', 'Part dans les zones choisies', 'Part bâtie', 'Façade estimée m', 'Aléa élevé', 'Aléa moyen', 'BDES', 'Permis d\'urbanisation', 'SOL', 'Score', 'Potentiel', 'Programme recommandé', 'Unités', 'Densité log/ha', 'Prix max terrain €', 'Exclue car'];
  const rows = res.resultats.map((r, i) => [i + 1, r.k, r.div, r.sect, r.A, p(r.zSel), p(r.bratio), n(r.front), p(r.aleaE), p(r.aleaM), r.bdes == null ? 'À confirmer' : r.bdes === 1 ? 'Démarches' : r.bdes === 3 ? 'Indicatif' : 'Non',
    r.lot == null ? 'À confirmer' : r.lot.map(l => l.code).join(' ') || 'Non', r.sol == null ? 'À confirmer' : r.sol.map(l => l.code).join(' ') || 'Non', r.score, r.potentiel,
    r.rec && r.rec.ok ? r.rec.nom : (r.rec ? r.rec.motif : ''), r.rec && r.rec.ok ? r.rec.n + ' ' + r.rec.unit : '', r.rec && r.rec.ok ? n(r.rec.densite) : '', r.rec && r.rec.ok ? Math.round(r.rec.L) : '', r.exclu.join(', ')]);
  const esc = v => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [head, ...rows].map(r => r.map(esc).join(sep)).join('\n');
}
