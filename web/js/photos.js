// Terralis · photos du site (cahier § 6). Stockage dans ce navigateur (IndexedDB) en attendant la base en ligne.
// Lecture EXIF : date de prise de vue et position GPS, telles qu'enregistrées par l'appareil.
export const ETIQUETTES = [['rue', 'Vue depuis la rue'], ['interieur', 'Intérieur de la parcelle'], ['voisinage', 'Voisinage'], ['acces', 'Accès'], ['probleme', 'Problème repéré'], ['aerienne', 'Vue aérienne générée'], ['situation', 'Plan de situation généré']];
export const MAX_MO = 20, MAX_PX = 2560;

/* ---------- EXIF (JPEG, segment APP1) ---------- */
export function exif(buf) {
  const v = new DataView(buf); const out = {};
  if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return out;
  let o = 2;
  while (o + 4 < v.byteLength) {
    const m = v.getUint16(o); const len = v.getUint16(o + 2);
    if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) { tiff(v, o + 10, out); break; }
    if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) break; o += 2 + len;
  }
  return out;
}
function tiff(v, t, out) {
  const le = v.getUint16(t) === 0x4949; const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
  const ifd = off => { const n = u16(t + off); const e = {}; for (let i = 0; i < n; i++) { const p = t + off + 2 + i * 12; e[u16(p)] = { type: u16(p + 2), count: u32(p + 4), p: p + 8 }; } return e; };
  const ascii = x => { const p = x.count > 4 ? t + u32(x.p) : x.p; let s = ''; for (let i = 0; i < x.count - 1; i++) s += String.fromCharCode(v.getUint8(p + i)); return s; };
  const rats = x => { const p = t + u32(x.p); return Array.from({ length: x.count }, (_, i) => u32(p + i * 8) / (u32(p + i * 8 + 4) || 1)); };
  const i0 = ifd(u32(t + 4));
  if (i0[0x8769]) { const ex = ifd(u32(i0[0x8769].p)); const d = ex[0x9003] || ex[0x9004]; if (d) { const m = ascii(d).match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/); if (m) out.date = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`; } }
  if (!out.date && i0[0x0132]) { const m = ascii(i0[0x0132]).match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/); if (m) out.date = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`; }
  if (i0[0x8825]) {
    const g = ifd(u32(i0[0x8825].p)); const ref = x => x ? String.fromCharCode(v.getUint8(x.p)) : '';
    if (g[2] && g[4]) { const dms = a => a[0] + a[1] / 60 + a[2] / 3600; let lat = dms(rats(g[2])), lon = dms(rats(g[4]));
      if (ref(g[1]) === 'S') lat = -lat; if (ref(g[3]) === 'W') lon = -lon;
      if (Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon)) { out.lat = +lat.toFixed(7); out.lon = +lon.toFixed(7); } }
  }
}

/* ---------- IndexedDB ---------- */
let dbp = null;
function idb() { return dbp || (dbp = new Promise((ok, ko) => { const r = indexedDB.open('terralis-photos', 1); r.onupgradeneeded = () => { const s = r.result.createObjectStore('photos', { keyPath: 'id' }); s.createIndex('op', 'op'); }; r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); })); }
const tx = async (mode, f) => { const d = await idb(); return new Promise((ok, ko) => { const t = d.transaction('photos', mode); const s = t.objectStore('photos'); const r = f(s); t.oncomplete = () => ok(r && 'result' in r ? r.result : undefined); t.onerror = () => ko(t.error); }); };
export const put = p => tx('readwrite', s => s.put(p));
export const del = id => tx('readwrite', s => s.delete(id));
export const get = id => tx('readonly', s => s.get(id));
export async function list(op) { const l = await tx('readonly', s => s.index('op').getAll(op)); return (l || []).sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0) || String(a.ajout).localeCompare(String(b.ajout))); }

/* ---------- image réduite (2 560 px) ---------- */
export async function reduire(blob, max = MAX_PX) {
  const bmp = await createImageBitmap(blob); const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const out = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.86)); return { blob: out, w: c.width, h: c.height, w0: bmp.width, h0: bmp.height };
}
