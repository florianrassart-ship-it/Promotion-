// Terralis · glossaire (cahier § 30) et info-bulles sur les termes métier dans les pages.
// Définitions reprises du cahier des charges ; aucune n'est inventée.
export const GLOSSAIRE = [
  ['BDES', 'Banque de données de l’état des sols (Wallonie). Une parcelle sans information y est dite « transparente » ; les autres sont colorées (lavande ou pêche) selon l’information disponible.', /\bBDES\b/],
  ['Bilan promoteur', 'Comparaison des recettes attendues (ventes) et de toutes les dépenses ; ce qui reste est la marge.', /\b[Bb]ilan promoteur\b/],
  ['CadGIS', 'Application du SPF Finances pour consulter le plan cadastral.', /\bCadGIS\b/],
  ['CaPaKey', 'Identifiant unique d’une parcelle cadastrale belge, par exemple 92322D0030/00_000.', /\bCaPaKey\b/],
  ['Certificat d’urbanisme n° 1 et n° 2', 'Documents délivrés par la commune : le n° 1 renseigne la situation urbanistique d’un bien, le n° 2 se prononce aussi sur un projet précis.', /\b[Cc]ertificat d[’']urbanisme\b/],
  ['CoDT', 'Code du développement territorial, la réglementation wallonne de l’urbanisme.', /\bCoDT\b/],
  ['Compte à rebours', 'Calcul du prix maximum du terrain à partir du chiffre d’affaires, de la marge visée et des coûts.', /\b[Cc]ompte à rebours\b/],
  ['Conditions suspensives', 'Conditions qui doivent être réalisées pour qu’une vente devienne définitive (obtention du permis, par exemple).', /\b[Cc]onditions suspensives\b/],
  ['GCU', 'Guide communal d’urbanisme.', /\bGCU\b/],
  ['ICAR', 'Référentiel des adresses en Wallonie.', /\bICAR\b/],
  ['Jauge de complétude', 'Pourcentage qui indique si un dossier de projet est prêt pour un comité.', /\b[Jj]auge de complétude\b/],
  ['Marge sur chiffre d’affaires', 'Marge divisée par le chiffre d’affaires HTVA.', /\b[Mm]arge sur chiffre d[’']affaires\b/],
  ['PASH', 'Plan d’assainissement par sous-bassin hydrographique : dit si une parcelle relève de l’assainissement collectif ou autonome.', /\bPASH\b/],
  ['PCA', 'Ancien plan communal d’aménagement, devenu schéma d’orientation local sous le CoDT.', /\bPCA\b/],
  ['Permis d’urbanisation', 'Permis qui autorise la division d’un terrain en lots à bâtir.', /\b[Pp]ermis d[’']urbanisation\b/],
  ['Plan de secteur', 'Plan régional qui fixe l’affectation du sol (habitat, ZACC, agricole…).', /\b[Pp]lan de secteur\b/],
  ['Rentabilité sur coût', 'Marge divisée par le coût de revient total.', /\b[Mm]arge sur coût de revient\b|\b[Rr]entabilité sur coût\b/],
  ['Scénario retenu', 'Le scénario de programme qu’utilisent le bilan, la vue d’ensemble et les présentations.', /\b[Ss]cénario retenu\b/],
  ['Score de prospection', 'Note sur 100 calculée par Terralis pour classer les parcelles.', /\b[Ss]core de prospection\b/],
  ['SDT', 'Schéma de développement du territoire de la Wallonie ; il définit notamment des centralités.', /\bSDT\b/],
  ['SOL', 'Schéma d’orientation local.', /\bSOL\b/],
  ['SPW', 'Service public de Wallonie.', /\bSPW\b/],
  ['Statbel', 'Office belge de statistique.', /\bStatbel\b/],
  ['Version figée', 'Copie des données d’un projet à un instant donné, conservée avec une présentation ou une décision.', /\b[Vv]ersion figée\b/],
  ['ZACC', 'Zone d’aménagement communal concerté ; sa mise en œuvre suppose en principe un schéma d’orientation local.', /\bZACC\b/],
];
const SKIP = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'OPTION', 'TEXTAREA', 'SCRIPT', 'STYLE', 'ABBR', 'CODE', 'PRE', 'LABEL', 'H1', 'TITLE']);
// Première occurrence de chaque terme dans le conteneur, hors liens, boutons, champs, SVG et titres de page.
export function annoter(root, doc = document) {
  const vus = new Set([...root.querySelectorAll('abbr.gl')].map(a => a.dataset.t)); let n = 0;
  const walker = doc.createTreeWalker(root, 4, { acceptNode: t => {
    for (let e = t.parentElement; e && e !== root; e = e.parentElement) { if (SKIP.has(e.tagName) || e.namespaceURI === 'http://www.w3.org/2000/svg' || e.classList.contains('no-gl') || e.isContentEditable) return 2; }
    return t.nodeValue.trim().length > 2 ? 1 : 2; } });
  const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const t of nodes) {
    for (const [terme, def, re] of GLOSSAIRE) {
      if (vus.has(terme) || !t.parentNode) continue;
      const m = re.exec(t.nodeValue); if (!m) continue;
      const after = t.splitText(m.index); after.nodeValue = after.nodeValue.slice(m[0].length);
      const ab = doc.createElement('abbr'); ab.className = 'gl'; ab.dataset.t = terme; ab.dataset.def = def; ab.tabIndex = 0; ab.textContent = m[0];
      t.parentNode.insertBefore(ab, after); vus.add(terme); n++; break;
    }
  }
  return n;
}
