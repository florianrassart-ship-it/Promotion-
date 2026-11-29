// Terralis · import en masse de parcelles (cahier § 29, ajouts V1) : fichier CSV de CaPaKey ou d'adresses.
// Lecture seulement : chaque ligne est ensuite résolue au cadastre (SPW) par l'écran ; rien n'est deviné.
const CAPA = /\b(\d{5}[A-Z]\d{4}\/\d{2}[A-Z_]\d{3})\b/;
export function sep(line) { const c = { ';': 0, ',': 0, '\t': 0 }; let q = false; for (const ch of line) { if (ch === '"') q = !q; else if (!q && ch in c) c[ch]++; } return Object.entries(c).sort((a, b) => b[1] - a[1])[0][1] ? Object.entries(c).sort((a, b) => b[1] - a[1])[0][0] : ';'; }
export function splitLine(line, s) { const out = []; let cur = '', q = false; for (let i = 0; i < line.length; i++) { const ch = line[i]; if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; } else if (ch === s && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; } out.push(cur.trim()); return out; }
// CaPaKey tolérante : espaces retirés, majuscules ; « 92322 D 0030/00 _000 » devient « 92322D0030/00_000 ».
export function normCapa(v) { const m = String(v || '').toUpperCase().replace(/\s+/g, '').match(CAPA); return m ? m[1] : null; }
const HEAD = { capakey: /capa|parcelle|cadastr|ref/i, adresse: /adres|rue|street|address/i, numero: /^(n°?|num|numero|numéro|no)$/i, cp: /^(cp|code ?postal|postal|zip)$/i, commune: /commune|localit|ville|city/i, note: /note|remarque|comment|apporteur|source/i };
export function parse(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return { lignes: [], colonnes: [] };
  const s = sep(lines[0]); const first = splitLine(lines[0], s);
  const hasHead = !first.some(c => normCapa(c)) && first.some(c => Object.values(HEAD).some(r => r.test(c)));
  const cols = hasHead ? first : first.map((_, i) => 'Colonne ' + (i + 1));
  const idx = {}; if (hasHead) for (const [k, r] of Object.entries(HEAD)) { const i = first.findIndex(c => r.test(c)); if (i >= 0 && !Object.values(idx).includes(i)) idx[k] = i; }
  const lignes = (hasHead ? lines.slice(1) : lines).map((l, n) => {
    const v = splitLine(l, s); const get = k => idx[k] != null ? (v[idx[k]] || '').trim() : '';
    const k = normCapa(get('capakey')) || v.map(normCapa).find(Boolean) || null;
    let adresse = get('adresse'); if (adresse && get('numero')) adresse += ' ' + get('numero'); const loc = [get('cp'), get('commune')].filter(Boolean).join(' ');
    if (adresse && loc) adresse += ', ' + loc;
    if (!k && !adresse && !hasHead) adresse = v.filter(Boolean).join(', ');
    return { n: n + 1 + (hasHead ? 1 : 0), brut: l, capakey: k, adresse: k ? '' : adresse, note: get('note') };
  });
  return { lignes, colonnes: cols, separateur: s, entete: hasHead };
}
