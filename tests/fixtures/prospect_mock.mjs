// Faux services du SPW pour tester la recherche par critères sans réseau.
// Commune d'essai 99999, six parcelles en rangée (y de 0 à 50 m), une rue au sud (y < 0, non cadastrée).
//   P1 3 000 m² en habitat, vide, rue au sud               → retenue
//   P2 2 500 m² en habitat, bâtiment sur 40 %              → exclue (part bâtie)
//   P3 2 000 m² en habitat, aléa élevé sur la moitié       → exclue (inondation)
//   P4   500 m² en habitat                                 → écartée (surface)
//   P5 3 000 m² en zone agricole                           → écartée (zone)
//   P6 1 500 m² en habitat, BDES et permis d'urbanisation  → retenue, avec points d'attention
const sq = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
export const PARCELLES = [
  ['99999A0001/00A000', sq(0, 0, 60, 50)],
  ['99999A0002/00A000', sq(60, 0, 50, 50)],
  ['99999A0003/00A000', sq(110, 0, 40, 50)],
  ['99999A0004/00A000', sq(150, 0, 10, 50)],
  ['99999A0005/00A000', sq(160, 0, 60, 50)],
  ['99999A0006/00A000', sq(220, 0, 30, 50)],
  // arrière : parcelles mitoyennes au nord (petites, écartées par la surface)
  ...[0, 1, 2, 3, 4].map(i => [`99999A01${i}0/00A000`, sq(i * 50, 50, 50, 10)]),
].map(([k, r]) => ({ attributes: { CAPAKEY: k, DIV_NOM: 'ESSAI 1 DIV', SECT: 'A' }, geometry: { rings: [r] } }));
const ZONES = [
  { attributes: { AFFECT: 'H01', DESCRIPTION: 'Habitat' }, geometry: { rings: [sq(-10, -5, 170, 70)] } },
  { attributes: { AFFECT: 'H01', DESCRIPTION: 'Habitat' }, geometry: { rings: [sq(220, -5, 40, 70)] } },
];
const BATIMENTS = [{ attributes: { OBJECTID: 1 }, geometry: { rings: [sq(60, 0, 50, 20)] } }];
const ALEA = [{ attributes: { CODEALEA: 30, VALEUR: 'Aléa élevé', TYPEALEA: 'Débordement' }, geometry: { rings: [sq(110, 0, 20, 50)] } }];
const LOTS = [{ attributes: { CODEUNIQUE: '99999-LTS-0001-00', STATUT: 'PERMIS', LIENDOC: 'https://example.org/lot' }, geometry: { rings: [sq(215, -2, 40, 60)] } }];
const BDES = [{ attributes: { CAPAKEY: '99999A0006/00A000', POLLUE: 1, URL_BDES: 'https://bdes.spw.wallonie.be/' } }];

const bb = rings => { const xs = rings.flat().map(p => p[0]), ys = rings.flat().map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const ov = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
export const calls = [];
function answer(path, sp) {
  const off = +(sp.get('resultOffset') || 0);
  const g = sp.get('geometry'); let box = null;
  if (g) { const o = JSON.parse(g); box = o.rings ? bb(o.rings) : [o.xmin, o.ymin, o.xmax, o.ymax]; }
  const inBox = fs => box ? fs.filter(f => ov(bb(f.geometry.rings), box)) : fs;
  const page = fs => ({ features: off ? [] : fs, exceededTransferLimit: false });
  if (/CADMAP_2025_PARCELLES\/MapServer\/0\//.test(path)) {
    if (sp.get('outStatistics')) return { features: [{ attributes: { COMMUNE: '99999', NOM_COMMUNE: 'Commune d\'essai', N: PARCELLES.length } }, { attributes: { COMMUNE: '92142', NOM_COMMUNE: 'Gembloux', N: 18618 } }] };
    const w = sp.get('where') || '';
    if (/CAPAKEY='/.test(w)) { const k = w.match(/CAPAKEY='([^']+)'/)[1]; return { features: PARCELLES.filter(f => f.attributes.CAPAKEY === k).map(f => ({ ...f, attributes: { ...f.attributes, NOM_COMMUNE: 'Commune d\'essai' } })) }; }
    if (sp.get('returnCountOnly')) return { count: /99999/.test(w) ? PARCELLES.length : 0 };
    return page(/99999/.test(w) ? PARCELLES : []);
  }
  if (/CADMAP_2025_PARCELLES\/MapServer\/1\//.test(path)) return page(inBox(BATIMENTS));
  if (/PDS\/MapServer\/22\//.test(path)) return page(inBox(ZONES));
  if (/ALEA_INOND\/MapServer\/2\//.test(path)) return page(inBox(ALEA));
  if (/LOT\/MapServer\/0\//.test(path)) return page(inBox(LOTS));
  if (/BDES_INVENTAIRE\/MapServer\/0\//.test(path)) { const w = sp.get('where') || ''; return { features: BDES.filter(b => w.includes(b.attributes.CAPAKEY)) }; }
  return { features: [] };
}
export async function mockFetch(u) {
  const url = new URL(u, 'http://localhost'); calls.push(url.pathname);
  const body = answer(url.pathname, url.searchParams);
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
}
export function answerFor(u) { const url = new URL(u, 'http://localhost'); return answer(url.pathname, url.searchParams); }
