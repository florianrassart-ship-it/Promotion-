// Prépare les données Statbel de la fiche « Marché et programme », commune par commune (Wallonie).
// Usage : node scripts/statbel.mjs <dossier des fichiers Statbel décompressés> [dossier de sortie, défaut web/data/statbel]
// Le dossier d'entrée contient les fichiers téléchargés tels quels depuis statbel.fgov.be/fr/open-data :
//   OPENDATA_SECTOREN_<année>.txt            population par secteur statistique
//   TF_PSNL_INC_TAX_SECTOR.txt               revenus fiscaux par secteur statistique
//   vastgoed_2010_9999.txt                   ventes de biens immobiliers par commune (prix médians, quartiles)
//   sh_statbel_statistical_sectors_31370_*.geojson   limites des secteurs (Lambert 72)
//   TF_SOC_POP_STRUCT_<année>.txt (le plus récent et celui d'il y a 10 ans)   population par commune, âge et sexe
//   terrains.json                            be.STAT, prix moyen au m² des terrains à bâtir par commune (vue fdcf25a8…)
// Aucun chiffre n'est calculé ni estimé ici : le script filtre, renomme et allège la géométrie.
// Exécuté chaque mois par .github/workflows/statbel.yml ; le résultat est publié avec le site.
import fs from 'node:fs';
import path from 'node:path';

export const SOURCES = {
  population: { titre: 'Statbel, population par secteur statistique', page: 'https://statbel.fgov.be/fr/open-data/population-par-secteur-statistique-13', licence: 'Licence ouverte Statbel' },
  revenus: { titre: 'Statbel, statistique fiscale des revenus par secteur statistique', page: 'https://statbel.fgov.be/fr/open-data/statistique-fiscale-des-revenus-par-secteur-statistique', licence: 'Licence ouverte Statbel' },
  prix: { titre: 'Statbel, ventes de biens immobiliers selon la nature du bien dans l\'acte de vente (données SPF Finances)', page: 'https://statbel.fgov.be/fr/open-data/ventes-de-biens-immobiliers-selon-la-nature-du-bien-dans-lacte-de-vente-belgique', licence: 'Licence ouverte Statbel' },
  structure: { titre: 'Statbel, population par lieu de résidence, nationalité, état civil, âge et sexe', page: 'https://statbel.fgov.be/fr/open-data/population-par-lieu-de-residence-nationalite-etat-civil-age-et-sexe-14', licence: 'Licence ouverte Statbel' },
  terrains: { titre: 'Statbel (be.STAT), prix moyen des ventes des terrains à bâtir par commune', page: 'https://bestat.statbel.fgov.be/bestat/api/views/fdcf25a8-f329-49a3-bb0d-6744e00cdca2/result/JSON', licence: 'Licence ouverte Statbel' },
  secteurs: { titre: 'Statbel, limites des secteurs statistiques', page: 'https://statbel.fgov.be/fr/open-data/secteurs-statistiques-2026', licence: 'Licence ouverte Statbel' },
};

// Communes wallonnes : Brabant wallon (25xxx), Hainaut (5xxxx), Liège (6xxxx), Luxembourg (8xxxx), Namur (9xxxx).
export const isWallon = ins => /^(25\d{3}|[5689]\d{4})$/.test(String(ins));

// Les fichiers Statbel sont tantôt en UTF-8, tantôt en Latin-1 : on essaie UTF-8 strict d'abord.
export function decode(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('latin1').decode(buf); }
}
export function rows(text, sep = '|') {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  const head = lines.shift().split(sep).map(s => s.trim());
  return lines.map(l => { const c = l.split(sep); const o = {}; head.forEach((h, i) => { o[h] = (c[i] ?? '').trim(); }); return o; });
}
const num = v => { if (v == null || v === '') return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };

// Types de biens Statbel → clés courtes.
export function typeBien(fr) {
  const t = String(fr || '').toLowerCase();
  if (/^appartement/.test(t)) return 'appartements';
  if (/2 ou 3/.test(t)) return 'maisons_2_3';
  if (/^maisons avec 4/.test(t)) return 'maisons_4';
  if (/toutes les maisons/.test(t)) return 'maisons';
  return null;
}

// Douglas-Peucker (tolérance en mètres) pour alléger les limites de secteurs.
export function simplify(pts, tol) {
  if (pts.length <= 4) return pts;
  // Anneau fermé : on le coupe au point le plus éloigné du départ, puis on simplifie les deux moitiés.
  const [fx, fy] = pts[0], [lx, ly] = pts[pts.length - 1];
  if (fx === lx && fy === ly) {
    let k = 1, md = -1; pts.forEach((p, i) => { const d = Math.hypot(p[0] - fx, p[1] - fy); if (d > md) { md = d; k = i; } });
    const out = [...dp(pts.slice(0, k + 1), tol).slice(0, -1), ...dp(pts.slice(k), tol)];
    return out.length >= 4 ? out : pts;
  }
  return dp(pts, tol);
}
function dp(pts, tol) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
export const fold = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Tranches d'âge affichées (bornes incluses).
export const AGES = [['0-17', 0, 17], ['18-24', 18, 24], ['25-44', 25, 44], ['45-64', 45, 64], ['65-79', 65, 79], ['80+', 80, 200]];
const tranche = a => (AGES.find(([, lo, hi]) => a >= lo && a <= hi) || [null])[0];
const roundRing = r => r.map(([x, y]) => [Math.round(x), Math.round(y)]);

export function build(files, opts = {}) {
  const tol = opts.tol ?? 3, now = opts.now || new Date().toISOString();
  const communes = {};
  const C = (ins, nom) => (communes[ins] ||= { ins, nom: nom || '', prix: [], secteurs: {} });
  const S = (ins, code) => (C(ins).secteurs[code] ||= { code });
  const meta = { genere: now, sources: {} };

  // 1. population par secteur
  const pop = rows(files.population.text);
  const popAnnee = (files.population.name.match(/(\d{4})/) || [])[1] || null;
  for (const r of pop) {
    if (!isWallon(r.CD_REFNIS) || /ZZZZ$/.test(r.CD_SECTOR)) continue;
    const c = C(r.CD_REFNIS, r.TX_DESCR_FR); const s = S(r.CD_REFNIS, r.CD_SECTOR);
    s.nom = r.TX_DESCR_SECTOR_FR || s.nom; s.population = num(r.TOTAL); s.ha = num(r['OPPERVLAKTE IN HM²']);
    c.nom = c.nom || r.TX_DESCR_FR;
  }
  meta.sources.population = { ...SOURCES.population, fichier: files.population.name, periode: popAnnee ? `1er janvier ${popAnnee}` : null };

  // 2. revenus fiscaux par secteur : on garde les trois dernières années disponibles
  const rev = rows(files.revenus.text);
  const ans = [...new Set(rev.map(r => +r.CD_YEAR).filter(Boolean))].sort((a, b) => b - a).slice(0, 3);
  for (const r of rev) {
    if (!isWallon(r.CD_MUNTY_REFNIS) || /ZZZZ$/.test(r.CD_SECTOR) || !ans.includes(+r.CD_YEAR)) continue;
    const s = S(r.CD_MUNTY_REFNIS, r.CD_SECTOR); if (!s.nom && r.TX_SECTOR_DESCR_FR) s.nom = r.TX_SECTOR_DESCR_FR;
    (s.revenus ||= []).push({ annee: +r.CD_YEAR, declarations: num(r.MS_NBR_NON_ZERO_INC), median: num(r.MS_MEDIAN_NET_TAXABLE_INC), moyen: num(r.MS_AVG_TOT_NET_TAXABLE_INC) });
  }
  meta.sources.revenus = { ...SOURCES.revenus, fichier: files.revenus.name, periode: ans.length ? `revenus ${ans[ans.length - 1]} à ${ans[0]}` : null };

  // 3. prix de transaction par commune (niveau 5), toutes surfaces ; périodes annuelles et semestrielles
  const px = rows(files.prix.text);
  let maxP = '';
  for (const r of px) {
    if (r.CD_niveau_refnis !== '5' || !isWallon(r.CD_REFNIS) || !/total/i.test(r.CD_CLASS_SURFACE) || !/^(Y|S1|S2)$/.test(r.CD_PERIOD)) continue;
    const t = typeBien(r.CD_TYPE_FR); if (!t) continue;
    const c = C(r.CD_REFNIS); if (!c.nom) c.nom = r.CD_REFNIS_FR;
    c.prix.push([+r.CD_YEAR, r.CD_PERIOD, t, num(r.MS_TOTAL_TRANSACTIONS), num(r.MS_P_25), num(r.MS_P_50_median), num(r.MS_P_75)]);
    const k = `${r.CD_YEAR}-${r.CD_PERIOD === 'Y' ? 'S2' : r.CD_PERIOD}`; if (k > maxP) maxP = k;
  }
  meta.sources.prix = { ...SOURCES.prix, fichier: files.prix.name, periode: maxP ? `jusqu'au ${maxP.endsWith('S1') ? '1er' : '2e'} semestre ${maxP.slice(0, 4)}` : null };

  // 3 bis. population par commune et âge (fichiers « structure » : le plus récent et celui d'il y a environ 10 ans)
  const nomsParFold = {};
  for (const f of files.structure || []) {
    const an = +(f.name.match(/(\d{4})/) || [])[1];
    for (const r of rows(f.text)) {
      const ins = r.CD_MUNTY_REFNIS; if (!isWallon(ins)) continue;
      const n = num(r.MS_POPULATION); if (n == null) continue;
      const c = C(ins, r.TX_MUNTY_DESCR_FR); if (!c.nom) c.nom = r.TX_MUNTY_DESCR_FR;
      nomsParFold[fold(r.TX_MUNTY_DESCR_FR)] ||= ins;
      if (r.CD_PROV_REFNIS) { c.province = r.CD_PROV_REFNIS; c.provinceNom = r.TX_PROV_DESCR_FR || c.provinceNom; }
      const y = ((c.population ||= {})[an] ||= { total: 0, ages: Object.fromEntries(AGES.map(a => [a[0], 0])) });
      y.total += n; const t = tranche(+r.CD_AGE); if (t) y.ages[t] += n;
    }
  }
  const anStruct = (files.structure || []).map(f => +(f.name.match(/(\d{4})/) || [])[1]).sort();
  if (anStruct.length) meta.sources.structure = { ...SOURCES.structure, fichier: (files.structure || []).map(f => f.name).join(', '), periode: anStruct.map(a => `1er janvier ${a}`).join(' et ') };

  // 3 ter. terrains à bâtir (be.STAT) : la série publiée s'arrête à la dernière année diffusée par Statbel
  if (files.terrains) {
    for (const r of files.terrains.json.facts || []) {
      if (!/wallonne/i.test(r['Région'] || '')) continue;
      const ins = nomsParFold[fold(r.Commune)] || Object.values(communes).find(c => fold(c.nom) === fold(r.Commune))?.ins;
      if (!ins) continue; const v = num(r['Prix moyen par m²']); if (v == null) continue;
      (C(ins).terrains ||= []).push([+r['Année'], Math.round(v * 100) / 100]);
    }
    const ys = Object.values(communes).flatMap(c => (c.terrains || []).map(t => t[0]));
    meta.sources.terrains = { ...SOURCES.terrains, fichier: files.terrains.name, periode: ys.length ? `années ${Math.min(...ys)} à ${Math.max(...ys)} (dernière année publiée par Statbel)` : null };
  }

  // 4. limites des secteurs (Lambert 72), allégées
  const gj = files.secteurs.json;
  for (const f of gj.features) {
    const p = f.properties || {}; if (!isWallon(p.cd_munty_refnis)) continue;
    const s = S(p.cd_munty_refnis, p.cd_sector); s.nom = s.nom || p.tx_sector_descr_fr; if (s.ha == null) s.ha = p.ms_area_ha != null ? Math.round(p.ms_area_ha * 100) / 100 : null;
    const C0 = C(p.cd_munty_refnis); if (!C0.nom) C0.nom = p.tx_munty_descr_fr;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    s.rings = polys.flatMap(poly => poly.map(r => simplify(roundRing(r), tol)));
  }
  meta.sources.secteurs = { ...SOURCES.secteurs, fichier: files.secteurs.name, periode: (gj.features[0]?.properties?.dt_situation) || null };

  for (const c of Object.values(communes)) {
    if (c.terrains) c.terrains.sort((a, b) => a[0] - b[0]);
    c.prix.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]) || a[2].localeCompare(b[2]));
    c.secteurs = Object.values(c.secteurs).sort((a, b) => a.code.localeCompare(b.code));
    c.secteurs.forEach(s => s.revenus && s.revenus.sort((a, b) => b.annee - a.annee));
  }
  return { meta, communes };
}

function listFiles(dir, re) {
  const all = []; const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : all.push(p); });
  walk(dir); return all.filter(p => re.test(path.basename(p))).sort();
}
function findFile(dir, re) {
  const f = listFiles(dir, re).pop();
  if (!f) throw new Error(`Fichier introuvable dans ${dir} : ${re}`); return f;
}

export function run(inDir, outDir) {
  const read = re => { const p = findFile(inDir, re); return { name: path.basename(p), text: decode(fs.readFileSync(p)) }; };
  const g = findFile(inDir, /statistical_sectors.*\.geojson$|^sectors\.geojson$/i);
  const files = {
    population: read(/^OPENDATA_SECTOREN_\d{4}\.(txt|csv)$/i), revenus: read(/^TF_PSNL_INC_TAX_SECTOR\.txt$/i), prix: read(/^vastgoed_2010_9999\.txt$/i),
    secteurs: { name: path.basename(g), json: JSON.parse(fs.readFileSync(g, 'utf8')) },
    structure: listFiles(inDir, /^TF_SOC_POP_STRUCT_\d{4}\.txt$/i).map(p => ({ name: path.basename(p), text: decode(fs.readFileSync(p)) })),
  };
  const tj = listFiles(inDir, /^terrains\.json$/i)[0];
  if (tj) files.terrains = { name: 'be.STAT fdcf25a8-f329-49a3-bb0d-6744e00cdca2', json: JSON.parse(fs.readFileSync(tj, 'utf8')) };
  const { meta, communes } = build(files);
  const cDir = path.join(outDir, 'communes'); fs.mkdirSync(cDir, { recursive: true });
  for (const f of fs.readdirSync(cDir)) if (f.endsWith('.json')) fs.unlinkSync(path.join(cDir, f));
  for (const c of Object.values(communes)) fs.writeFileSync(path.join(cDir, c.ins + '.json'), JSON.stringify({ ...c, sources: meta.sources }));
  // « genere » n'est écrit que dans index.json (ligne à part) pour que l'action ne publie rien quand les données n'ont pas changé.
  // Résumé de chaque commune pour les analyses à plusieurs échelles (rayons, province), sans recalcul côté site.
  const index = { ...meta, communes: Object.fromEntries(Object.values(communes).map(c => [c.ins, { nom: c.nom, province: c.province || null, provinceNom: c.provinceNom || null, population: c.population || null }])) };
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 1));
  return { n: Object.keys(communes).length, meta };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [inDir, outDir = 'web/data/statbel'] = process.argv.slice(2);
  if (!inDir) { console.error('Usage : node scripts/statbel.mjs <dossier Statbel> [sortie]'); process.exit(1); }
  const r = run(inDir, outDir);
  console.log(`${r.n} communes écrites dans ${outDir}`); for (const [k, s] of Object.entries(r.meta.sources)) console.log(`  ${k} : ${s.fichier} (${s.periode})`);
}
