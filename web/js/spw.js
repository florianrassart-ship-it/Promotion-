// Client des services ArcGIS REST du SPW (geoservices.wallonie.be).
// En production, les appels passent par le relais /api/spw (le SPW n'envoie pas d'en-tête CORS).
// Chaque résultat garde sa source (service, couche, date de requête) pour la traçabilité.

export const SPW_PATH = '/arcgis/rest/services';
export let BASE = (typeof location !== 'undefined' && location.hostname === 'geoservices.wallonie.be')
  ? SPW_PATH : '/api/spw' + SPW_PATH;
export function setBase(b) { BASE = b; }

const L = {
  parcelles: ['PLAN_REGLEMENT/CADMAP_2025_PARCELLES', 0],
  batiments: ['PLAN_REGLEMENT/CADMAP_2025_PARCELLES', 1],
  pds:       ['AMENAGEMENT_TERRITOIRE/PDS', 22],
  communes:  ['AMENAGEMENT_TERRITOIRE/PDS', 2],
  alea:      ['EAU/ALEA_INOND', 2],
  bdes:      ['SOL_SOUS_SOL/BDES_INVENTAIRE', 0],
  gcu:       ['AMENAGEMENT_TERRITOIRE/GCU', 0],
  rcb:       ['AMENAGEMENT_TERRITOIRE/GCU', 1],
  rcu:       ['AMENAGEMENT_TERRITOIRE/GCU', 2],
  sol:       ['AMENAGEMENT_TERRITOIRE/SOL', 0],
  sdc:       ['AMENAGEMENT_TERRITOIRE/SDC', 0],
  ssc:       ['AMENAGEMENT_TERRITOIRE/SDC', 1],
  scdcom:    ['AMENAGEMENT_TERRITOIRE/SCDCOM', 0],
  rgbsr:     ['AMENAGEMENT_TERRITOIRE/GRU', 4],
  zpu:       ['AMENAGEMENT_TERRITOIRE/GRU', 5],
  lot:       ['AMENAGEMENT_TERRITOIRE/LOT', 0],
  adresses:  ['DONNEES_BASE/ICAR_ADR_PT', 1],
};
export const LAYERS = L;

export function layerUrl(key) { const [s, l] = L[key]; return `${BASE}/${s}/MapServer/${l}`; }
export function publicUrl(key) { const [s, l] = L[key]; return `https://geoservices.wallonie.be${SPW_PATH}/${s}/MapServer/${l}`; }

async function query(key, params, fetchFn = fetch) {
  const p = new URLSearchParams({ f: 'json', outFields: '*', returnGeometry: 'false', ...params });
  const r = await fetchFn(`${layerUrl(key)}/query?${p}`);
  if (!r.ok) throw new Error(`SPW ${key} : HTTP ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(`SPW ${key} : ${j.error.message}`);
  return j.features || [];
}

// Requête spatiale sur une géométrie (polygone de la parcelle, EPSG:31370).
function spatial(geom) {
  return { geometry: JSON.stringify(geom), geometryType: 'esriGeometryPolygon', inSR: '31370', spatialRel: 'esriSpatialRelIntersects' };
}

// Surface d'un anneau (shoelace), m².
export function ringArea(r) { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); }
export function polyArea(g) { return g.rings.reduce((s, r, i) => s + (i ? -1 : 1) * ringArea(r), 0); }

// CaPaKey : 5 chiffres division + lettre section + 4 radical + '/' + 2 bis + lettre/_ exposant + 3 puissance, ex. 62063B0123/00A000
export function normCapakey(s) { return String(s || '').toUpperCase().replace(/\s+/g, ''); }
export function isCapakey(s) { return /^\d{5}[A-Z]\d{4}\/\d{2}[A-Z_]\d{3}$/.test(normCapakey(s)); }

export async function parcelByCapakey(capakey, fetchFn) {
  const k = normCapakey(capakey);
  const f = await query('parcelles', { where: `CAPAKEY='${k.replace(/'/g, "''")}'`, returnGeometry: 'true', outSR: '31370' }, fetchFn);
  return f[0] || null;
}

export async function parcelAtPoint(x, y, fetchFn) {
  const f = await query('parcelles', { geometry: `${x},${y}`, geometryType: 'esriGeometryPoint', inSR: '31370', spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'true', outSR: '31370' }, fetchFn);
  return f[0] || null;
}

// Recherche d'adresse dans ICAR (points d'adresse officiels du SPW).
// Accepte « Rue du Palais 5, Verviers » ou « Rue du Palais 5 4800 ». Les voyelles et le c sont
// remplacés par un joker d'un caractère pour tolérer les accents (Liege = Liège).
export function parseAddress(txt) {
  const parts = String(txt || '').split(',').map(t => t.trim()).filter(Boolean);
  let first = parts[0] || '', loc = parts.slice(1).join(' ');
  const cp = first.match(/\s(\d{4})$/); if (!loc && cp) { loc = cp[1]; first = first.slice(0, cp.index).trim(); }
  const m = first.match(/^(.*?)[\s,]+(\d+[A-Za-z]?)$/);
  return { rue: (m ? m[1] : first).trim(), numero: m ? m[2] : '', localite: loc.trim() };
}
export function fold(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
function likeFold(s) { return s.toUpperCase().replace(/'/g, "''").replace(/[AÀÂÄEÉÈÊËIÎÏOÔÖUÙÛÜCÇ]/g, '_').replace(/\s+/g, '%'); }
export async function searchAddress(txt, fetchFn) {
  const a = parseAddress(txt);
  if (a.rue.length < 3) return [];
  const w = [`UPPER(RUE_NM) LIKE '%${likeFold(a.rue)}%'`, 'ADR_FIN IS NULL'];
  if (a.numero) w.push(`ADR_NUMERO='${a.numero.replace(/'/g, "''")}'`);
  const cpl = a.localite.match(/^(\d{4})\b/); // « 5000 Namur » : le code postal suffit et évite les variantes du nom
  if (cpl) w.push(`CODE_POSTAL='${cpl[1]}'`);
  else if (a.localite) w.push(`(UPPER(COM_NM) LIKE '%${likeFold(a.localite)}%' OR UPPER(ZONE_ADRES) LIKE '%${likeFold(a.localite)}%')`);
  const f = await query('adresses', { where: w.join(' AND '), outFields: 'ADR_NUMERO,ADR_BTE,RUE_NM,CODE_POSTAL,COM_NM,COM_INS',
    returnGeometry: 'true', outSR: '31370', resultRecordCount: '20', orderByFields: 'COM_NM,RUE_NM,ADR_NUMERO' }, fetchFn);
  const seen = new Set(), q = fold(a.rue);
  // Les rues dont le nom correspond exactement à la saisie passent en premier.
  const score = r => fold(r.RUE_NM) === q ? 0 : fold(r.RUE_NM).startsWith(q) ? 1 : 2;
  return f.map(x => ({ ...x.attributes, x: x.geometry.x, y: x.geometry.y }))
    .filter(r => { const k = `${r.RUE_NM}|${r.ADR_NUMERO}|${r.CODE_POSTAL}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => score(a) - score(b));
}

// Valeur réglementaire selon le CoDT. 'reglementaire' = dérogation nécessaire pour s'en écarter ;
// 'indicatif' = écart motivé possible ; 'a_confirmer' = statut juridique à vérifier au cas par cas.
const VALEUR = {
  pds: 'reglementaire', gcu: 'indicatif', rcb: 'indicatif', rcu: 'indicatif', sol: 'indicatif',
  sdc: 'indicatif', ssc: 'indicatif', scdcom: 'indicatif', rgbsr: 'a_confirmer', zpu: 'a_confirmer', lot: 'a_confirmer',
};
export const VALEUR_JURIDIQUE = VALEUR;

const DOC_KEYS = ['gcu', 'rcb', 'rcu', 'sol', 'sdc', 'ssc', 'scdcom', 'rgbsr', 'zpu', 'lot'];

// Analyse d'une parcelle : interroge les couches du SPW en parallèle. Une couche en erreur
// n'arrête pas l'analyse : elle est signalée dans `erreurs` (jamais remplacée par une valeur inventée).
export async function analyseParcel(feature, fetchFn) {
  const g = feature.geometry, a = feature.attributes;
  const sp = spatial(g);
  const date = new Date().toISOString();
  const keys = ['pds', 'alea', 'communes', ...DOC_KEYS];
  const res = await Promise.allSettled(keys.map(k => query(k, sp, fetchFn)));
  const bdesP = await Promise.allSettled([query('bdes', { where: `CAPAKEY='${a.CAPAKEY}'` }, fetchFn)]);
  const out = { capakey: a.CAPAKEY, commune: a.NOM_COMMUNE, division: a.DIV_NOM, section: a.SECT,
    surface_calculee_m2: Math.round(polyArea(g)), date_requete: date, couches: {}, erreurs: [] };
  keys.forEach((k, i) => {
    const r = res[i];
    if (r.status === 'rejected') { out.erreurs.push({ couche: k, message: String(r.reason && r.reason.message || r.reason) }); return; }
    out.couches[k] = { source: publicUrl(k), valeur: VALEUR[k] || null, objets: r.value.map(f => f.attributes) };
  });
  if (bdesP[0].status === 'fulfilled') out.couches.bdes = { source: publicUrl('bdes'), objets: bdesP[0].value.map(f => f.attributes) };
  else out.erreurs.push({ couche: 'bdes', message: String(bdesP[0].reason) });
  return out;
}

// Résumé lisible, classé en 4 catégories. Ne produit que des constats tirés des couches,
// jamais de prescription chiffrée (gabarit, densité…) qui n'aurait pas été extraite et validée.
export function resume(an) {
  const c = an.couches, items = [];
  const push = (cat, texte, source) => items.push({ cat, texte, source });
  const pds = (c.pds && c.pds.objets) || [];
  pds.forEach(z => push(/habitat/i.test(z.DESCRIPTION || '') ? 'possible' : 'confirmer',
    `Plan de secteur : zone ${z.DESCRIPTION || z.AFFECT}${z.ART_CODT ? ` (CoDT, ${String(z.ART_CODT).replace(/\.$/, '')})` : ''}. Valeur réglementaire : s'en écarter demande une dérogation.`, z.LIEN_WALLEX || c.pds.source));
  if (c.pds && !pds.length) push('confirmer', 'Aucune zone du plan de secteur trouvée sur la géométrie.', c.pds.source);
  const al = ((c.alea && c.alea.objets) || []).map(o => o.TYPEALEA || o.VALEUR).filter(Boolean);
  if (al.length) push(/lev|moyen/i.test(al.join(' ')) ? 'derogation' : 'possible', `Aléa d'inondation : ${[...new Set(al)].join(', ')}. Avis du gestionnaire de cours d'eau probable.`, c.alea.source);
  const bd = ((c.bdes && c.bdes.objets) || []);
  if (bd.length) push('confirmer', `Parcelle reprise à l'inventaire de la BDES (code POLLUE ${bd.map(b => b.POLLUE).join(', ')}). Consulter la fiche avant toute offre.`, bd[0].URL_BDES || c.bdes.source);
  for (const k of DOC_KEYS) {
    for (const o of ((c[k] && c[k].objets) || [])) {
      const code = o.CODECARTO || o.CODEUNIQUE;
      const label = o.LIBELLE || o.CODE_ADMIN || '';
      const v = VALEUR[k];
      push('confirmer', `${NOMS[k]} ${code}${label ? ` « ${label} »` : ''}${o.STATUT ? ` (${o.STATUT})` : ''}. Valeur ${v === 'indicatif' ? 'indicative (écart motivé possible)' : 'à confirmer'} ; prescriptions à lire dans le document.`, o.LIENDOC || c[k].source);
    }
  }
  return items;
}

export const NOMS = { gcu: 'Guide communal d’urbanisme', rcb: 'Ancien règlement communal de bâtisse', rcu: 'Ancien règlement communal d’urbanisme',
  sol: 'Schéma d’orientation local / ancien plan', sdc: 'Schéma de développement communal', ssc: 'Ancien schéma de structure communal',
  scdcom: 'Schéma communal de développement commercial', rgbsr: 'Règlement général sur les bâtisses en site rural', zpu: 'Zone protégée en matière d’urbanisme', lot: 'Permis de lotir / d’urbanisation' };
