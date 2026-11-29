// Terralis · veille (cahier § 8) : empreinte des attributs surveillés d'une parcelle et comparaison « avant → après ».
// L'empreinte est tirée de l'analyse SPW en direct (spw.js analyseParcel) ; rien n'est déduit ni inventé.
const DOCS = { sol: 'Schéma d’orientation local / ancien PCA', lot: 'Permis d’urbanisation / de lotir', gcu: 'Guide communal d’urbanisme', rcu: 'Ancien règlement communal d’urbanisme',
  rcb: 'Ancien règlement communal de bâtisse', sdc: 'Schéma de développement communal', ssc: 'Ancien schéma de structure communal', scdcom: 'Schéma communal de développement commercial',
  rgbsr: 'Règlement général sur les bâtisses en site rural', zpu: 'Zone protégée en matière d’urbanisme' };
export const ATTRS = { affectation: 'Affectation au plan de secteur', alea: 'Aléa d’inondation', bdes: 'État des sols (BDES)', surface: 'Surface calculée', ...DOCS };
const uniq = a => [...new Set(a.filter(v => v != null && v !== ''))].map(String).sort();
const objs = (an, k) => (an.couches && an.couches[k] && an.couches[k].objets) || null;

export function empreinte(an) {
  const e = {};
  const pds = objs(an, 'pds'); if (pds) e.affectation = uniq(pds.map(z => z.DESCRIPTION || z.AFFECT));
  const al = objs(an, 'alea'); if (al) e.alea = uniq(al.map(o => o.TYPEALEA || o.VALEUR));
  const bd = objs(an, 'bdes'); if (bd) e.bdes = uniq(bd.map(b => b.POLLUE != null ? 'code ' + b.POLLUE : 'inscrite'));
  for (const k of Object.keys(DOCS)) { const o = objs(an, k); if (o) e[k] = uniq(o.map(x => [x.CODECARTO || x.CODEUNIQUE, x.LIBELLE].filter(Boolean).join(' · '))); }
  if (an.surface_calculee_m2 != null) e.surface = [String(an.surface_calculee_m2)];
  return e;
}
const txt = (k, v) => !v || !v.length ? 'aucun' : k === 'surface' ? `${Number(v[0]).toLocaleString('fr-BE')} m²` : v.join(', ');
// Différences entre deux empreintes. Une couche absente d'un côté (erreur de requête) n'est pas un changement.
// La surface ne compte qu'au-delà de 1 % (recalcul géométrique).
export function diff(avant, apres) {
  const out = []; if (!avant || !apres) return out;
  for (const k of Object.keys(ATTRS)) {
    if (!(k in avant) || !(k in apres)) continue;
    const a = avant[k], b = apres[k];
    if (k === 'surface') { const x = +a[0], y = +b[0]; if (x && Math.abs(y - x) / x <= 0.01) continue; }
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    out.push({ attr: k, libelle: ATTRS[k], avant: txt(k, a), apres: txt(k, b) });
  }
  return out;
}
export function titre(k, d) {
  if (d.length === 1) { const x = d[0]; return x.attr === 'lot' && x.avant === 'aucun' ? `Nouveau permis d’urbanisation sur ${k}` : x.attr === 'sol' && x.avant === 'aucun' ? `Nouveau schéma d’orientation local sur ${k}` : `${x.libelle} modifié sur ${k}`; }
  return `${d.length} changements sur ${k}`;
}
// Clé de dédoublonnage : même parcelle, même changement → une seule alerte.
export function cle(k, d) { return 'changement|' + k + '|' + d.map(x => x.attr + ':' + x.apres).join('|'); }
