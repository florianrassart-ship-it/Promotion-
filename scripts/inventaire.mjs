// Inventaire de la réglementation communale wallonne à partir des couches publiques du SPW.
// Produit data/wallonie/inventaire_documents_communaux.csv et reglementation_par_commune.csv.
// Usage : node scripts/inventaire.mjs [dossier_sortie]
// Lancé chaque mois par .github/workflows/inventaire.yml.

const BASE = process.env.SPW_BASE || 'https://geoservices.wallonie.be/arcgis/rest/services';

// [clé, service, couche, catégorie inventaire, colonne du tableau par commune (fonction de NATURE)]
export const SOURCES = [
  ['gcu', 'AMENAGEMENT_TERRITOIRE/GCU', 0, 'GCU', () => 'GCU (CoDT)'],
  ['rcu', 'AMENAGEMENT_TERRITOIRE/GCU', 2, 'Ancien RCU', () => 'Anciens RCU'],
  ['rcb', 'AMENAGEMENT_TERRITOIRE/GCU', 1, 'Ancien RCB', () => 'Anciens RCB'],
  ['sol', 'AMENAGEMENT_TERRITOIRE/SOL', 0, 'SOL et anciens plans', n => /^(SOL|PROJET_SOL)$/.test(n) ? 'SOL (CoDT)' : /^PCA/.test(n) ? 'Anciens PCA' : 'Autres plans (RUE, PLD, SCD)'],
  ['sdc', 'AMENAGEMENT_TERRITOIRE/SDC', 0, 'SDC', () => 'SDC (CoDT)'],
  ['ssc', 'AMENAGEMENT_TERRITOIRE/SDC', 1, 'Ancien SSC', () => 'Anciens SSC'],
  ['sco', 'AMENAGEMENT_TERRITOIRE/SCDCOM', 0, 'Schema commercial', () => 'Schéma commercial'],
  ['rsr', 'AMENAGEMENT_TERRITOIRE/GRU', 4, 'RGBSR', () => 'RGBSR (villages)'],
  ['zpu', 'AMENAGEMENT_TERRITOIRE/GRU', 5, 'ZPU', () => 'ZPU'],
];
export const COLONNES = ['GCU (CoDT)', 'Anciens RCU', 'Anciens RCB', 'SOL (CoDT)', 'Anciens PCA', 'Autres plans (RUE, PLD, SCD)', 'SDC (CoDT)', 'Anciens SSC', 'Schéma commercial', 'RGBSR (villages)', 'ZPU', "Permis d'urbanisation"];

// Pagination stable (tri par OBJECTID) : évite les doublons constatés sans tri.
export async function fetchAll(service, layer, outFields, fetchFn = fetch, base = BASE) {
  const out = []; let offset = 0;
  for (;;) {
    const p = new URLSearchParams({ where: '1=1', outFields, returnGeometry: 'false', orderByFields: 'OBJECTID', resultOffset: String(offset), resultRecordCount: '2000', f: 'json' });
    const r = await fetchFn(`${base}/${service}/MapServer/${layer}/query?${p}`);
    if (!r.ok) throw new Error(`${service}/${layer} : HTTP ${r.status}`);
    const j = await r.json();
    if (j.error) throw new Error(`${service}/${layer} : ${j.error.message}`);
    const f = j.features || [];
    out.push(...f.map(x => x.attributes));
    if (!j.exceededTransferLimit && f.length < 2000) break;
    offset += f.length;
    if (!f.length) break;
  }
  return out;
}

export async function inventaire(fetchFn = fetch, base = BASE) {
  const communes = (await fetchAll('AMENAGEMENT_TERRITOIRE/PDS', 2, 'INS,NOM', fetchFn, base))
    .map(c => ({ ins: String(c.INS), nom: c.NOM })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const counts = Object.fromEntries(communes.map(c => [c.ins, Object.fromEntries(COLONNES.map(k => [k, 0]))]));
  const docs = [], seen = new Set();
  for (const [, service, layer, cat, col] of SOURCES) {
    const rows = await fetchAll(service, layer, '*', fetchFn, base);
    for (const a of rows) {
      const code = a.CODECARTO; if (!code || seen.has(code)) continue; seen.add(code);
      const ins = code.slice(0, 5), nature = a.NATURE || '';
      docs.push({ ins, code, cat, nature, libelle: (a.LIBELLE || '').trim(), histo: (a.HISTORIQUE || a.HISTO || '').trim(), lien: a.LIENDOC || '' });
      if (counts[ins]) counts[ins][col(nature)]++;
    }
  }
  const lots = new Set();
  for (const a of await fetchAll('AMENAGEMENT_TERRITOIRE/LOT', 0, 'CODEUNIQUE', fetchFn, base)) if (a.CODEUNIQUE) lots.add(a.CODEUNIQUE);
  for (const code of lots) { const ins = code.slice(0, 5); if (counts[ins]) counts[ins]["Permis d'urbanisation"]++; }
  return { communes, counts, docs, lots: lots.size };
}

const cell = v => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function toCsv(header, rows) { return '﻿' + [header, ...rows].map(r => r.map(cell).join(';')).join('\n') + '\n'; }

if (import.meta.url === `file://${process.argv[1]}`) {
  const { writeFileSync, mkdirSync } = await import('node:fs');
  const dir = process.argv[2] || 'data/wallonie';
  mkdirSync(dir, { recursive: true });
  const r = await inventaire();
  writeFileSync(`${dir}/inventaire_documents_communaux.csv`, toCsv(['INS', 'Code dossier', 'Catégorie', 'Nature', 'Libellé', 'Historique', 'Lien SPW'],
    r.docs.map(d => [d.ins, d.code, d.cat, d.nature, d.libelle, d.histo, d.lien])));
  writeFileSync(`${dir}/reglementation_par_commune.csv`, toCsv(['INS', 'Commune', ...COLONNES],
    r.communes.map(c => [c.ins, c.nom, ...COLONNES.map(k => r.counts[c.ins][k])])));
  console.log(`${r.communes.length} communes, ${r.docs.length} dossiers, ${r.lots} permis d'urbanisation`);
}
