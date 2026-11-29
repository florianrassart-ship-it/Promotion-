/* Terralis · « Préparer le comité ».
   1. dossier()  : rassemble les données de l'opération dans un seul objet structuré, chaque élément avec sa source.
   2. Claude ne rédige que le texte (schéma SCHEMA), en citant les sources du dossier ; texteAuto() fait la même
      chose sans IA, de façon déterministe.
   3. verifier() : signale toute source inconnue et tout chiffre d'un texte de l'IA absent du dossier.
   4. pptx()     : construit le .pptx ; tous les chiffres et tableaux viennent du dossier, jamais du texte.
   Fichier partagé par le site (window.TerralisComite), la fonction serveur et les tests Node. */
(function (g) {
  const C = g.TerralisCalc;
  const { eur, m2, pct, fmt } = C;
  const MODELE = 'claude-opus-5-5';

  /* ---------- valeurs de démonstration ---------- */
  const DEMO_SC = {
    A: ['coutMaison', 'prixMaison', 'viabLot', 'coutVoirie', 'coutDemo'],
    B: ['coutAppart', 'prixAppart', 'coutPark', 'prixPark', 'coutDemo'],
    C: ['prixLot', 'viabLot', 'coutVoirie', 'coutDemo'],
    D: ['coutReno', 'prixReno'],
  };
  const DEMO_FRAIS = ['hon', 'etudes', 'assur', 'impr', 'admin', 'comm', 'taux', 'duree'];
  // Clés qui pèsent sur le bilan du scénario et qui ont encore leur valeur de démonstration (H0).
  // Une valeur égale à la démonstration n'est plus « démo » si une source la couvre (bibliothèque de ratios, Statbel…).
  function clesDemo(h, sc, srcs) {
    const ks = [...(DEMO_SC[sc] || Object.values(DEMO_SC).flat()), ...DEMO_FRAIS];
    return [...new Set(ks)].filter(k => h && h[k] === C.H0[k] && !(srcs && srcs[k] && srcs[k].valeur === h[k]));
  }

  /* ---------- 1. dossier structuré ---------- */
  const r0 = n => Math.round(n);
  const dateFr = s => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
  const sgn = v => (v > 0 ? '+' : '') + pct(v);
  const stripHtml = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

  function sensibilite(sc, methode, h, ref) {
    if (!sc || !sc.n) return null;
    const L = (dC, dP) => { const b = C.bilan(sc, methode, h, dC, dP); return b ? b.L : null; };
    const dPs = [-0.10, -0.05, 0, 0.05], dCs = [-0.05, 0, 0.05, 0.10];
    const grille = dPs.map(dP => ({ dP, valeurs: dCs.map(dC => ({ dC, L: L(dC, dP) })) }));
    // seuil : variation qui ramène le prix maximum au prix de référence (prix demandé, sinon 0)
    const seuil = (f) => {
      let a = -0.9, b = 0.9; const fa = f(a) - ref, fb = f(b) - ref; if (fa * fb > 0) return null;
      for (let i = 0; i < 60; i++) { const m = (a + b) / 2; ((f(m) - ref) * fa > 0) ? (a = m) : (b = m); }
      return (a + b) / 2;
    };
    return { dPs, dCs, grille, reference: ref, seuilPrix: seuil(x => L(0, x)), seuilCout: seuil(x => L(x, 0)) };
  }

  // Tornade : effet d'une variation défavorable puis favorable de 10 % de chaque paramètre sur le prix maximum du terrain.
  const VAR_TORNADE = 0.10;
  function tornade(sc, methode, h) {
    const b0 = sc && sc.n ? C.bilan(sc, methode, h) : null;
    if (!b0) return null;
    const v = VAR_TORNADE;
    const L = (hm, dC = 0, dP = 0) => { const b = C.bilan(sc, methode, Object.assign({}, h, hm), dC, dP); return b ? b.L : null; };
    const k = (keys, f) => Object.fromEntries(keys.filter(x => h[x] != null).map(x => [x, h[x] * f]));
    const FRAIS = ['hon', 'etudes', 'assur', 'impr', 'admin'];
    const items = [
      ['Prix de vente', L({}, 0, -v), L({}, 0, v)],
      ['Coûts de construction', L({}, v, 0), L({}, -v, 0)],
      ['Honoraires, études, assurances, taxes et imprévus', L(k(FRAIS, 1 + v)), L(k(FRAIS, 1 - v))],
      ['Frais de commercialisation', L(k(['comm'], 1 + v)), L(k(['comm'], 1 - v))],
      ['Taux de financement', L(k(['taux'], 1 + v)), L(k(['taux'], 1 - v))],
      ['Durée de l\'opération', L(k(['duree'], 1 + v)), L(k(['duree'], 1 - v))],
      ['Droits d\'enregistrement et frais d\'acte', L(k(['droits', 'fraisActe'], 1 + v)), L(k(['droits', 'fraisActe'], 1 - v))],
    ].map(([libelle, bas, haut]) => ({ libelle, bas, haut, ecart: Math.abs((haut || 0) - (bas || 0)) }));
    items.sort((a, b) => b.ecart - a.ecart);
    return { base: b0.L, variation: v, items };
  }

  // Grille de décision : critères calculés par le code, seuils fixes et affichés (aucune appréciation de l'IA).
  const SEUILS = { margePrix: [0.10, 0.05], margeCout: [0.10, 0.05], ecartPrix: 0.10 };
  const STATUTS = { ok: 'Satisfait', attention: 'À surveiller', ko: 'Non satisfait', na: 'Non documenté' };
  function grilleDecision(d) {
    const c = d.chiffres, out = [];
    const add = (cle, critere, statut, constat, regle, source) => out.push({ cle, critere, statut, constat, regle, source: source || null });
    add('hyp', 'Hypothèses du bilan sourcées', d.alertes.sansSimulation ? 'na' : d.alertes.demo ? 'ko' : 'ok',
      d.alertes.sansSimulation ? 'Aucune simulation enregistrée.' : d.alertes.demo ? `Valeurs de démonstration : ${d.alertes.clesDemo.slice(0, 4).join(', ')}${d.alertes.clesDemo.length > 4 ? '…' : ''}.` : 'Toutes les hypothèses qui pèsent sur le bilan sont saisies ou sourcées.',
      'Aucune valeur de démonstration', (d.sources.find(s => /Hypothèses du bilan/.test(s.libelle)) || {}).id);
    if (c.prixMax) add('viable', 'Opération viable à la marge cible', c.prixMax.valeur > 0 ? 'ok' : 'ko', `Prix maximum du terrain : ${c.prixMax.affiche}.`, 'Prix maximum du terrain positif', c.prixMax.source);
    else add('viable', 'Opération viable à la marge cible', 'na', 'Bilan non calculé.', 'Prix maximum du terrain positif', null);
    if (c.prixMax && c.prixDemande) {
      const r = c.prixMax.valeur / c.prixDemande.valeur;
      add('prix', 'Prix demandé compatible avec le bilan', r >= 1 ? 'ok' : r >= 1 - SEUILS.ecartPrix ? 'attention' : 'ko',
        `Prix maximum ${c.prixMax.affiche} pour un prix demandé de ${c.prixDemande.affiche}.`, `Prix maximum ≥ prix demandé (à surveiller jusqu'à ${pct(SEUILS.ecartPrix)} en dessous)`, c.prixDemande.source);
    } else add('prix', 'Prix demandé compatible avec le bilan', 'na', 'Prix demandé par le vendeur non renseigné.', 'Prix maximum ≥ prix demandé', d.negociation && d.negociation.source);
    const z = d.sensibilite;
    const marge = (cle, critere, ch, seuils, sens) => {
      if (!z) return add(cle, critere, 'na', 'Sensibilité non calculable.', '', null);
      const ref = z.reference ? 'le prix demandé' : 'zéro';
      if (!ch) {
        const base = c.prixMax ? c.prixMax.valeur : null, ok = base != null && base > (z.reference || 0);
        return add(cle, critere, ok ? 'ok' : 'ko', ok ? `Le prix maximum reste au-dessus de ${ref} sur toute la plage testée.` : `Le prix maximum est déjà sous ${ref}.`, `Marge de sécurité d'au moins ${pct(seuils[0])}`, z.source);
      }
      const m = Math.abs(ch.valeur);
      const mauvais = sens * ch.valeur < 0; // la variation qui annule la marge va dans le « bon » sens : déjà sous la référence
      add(cle, critere, mauvais ? 'ko' : m >= seuils[0] ? 'ok' : m >= seuils[1] ? 'attention' : 'ko', `${ch.libelle} : ${ch.affiche}.`, `Au moins ${pct(seuils[0])} (à surveiller entre ${pct(seuils[1])} et ${pct(seuils[0])})`, ch.source);
    };
    marge('secPrix', 'Résistance à une baisse des prix de vente', c.seuilPrix, [SEUILS.margePrix[0], SEUILS.margePrix[1]], -1);
    marge('secCout', 'Résistance à une hausse des coûts', c.seuilCout, [SEUILS.margeCout[0], SEUILS.margeCout[1]], 1);
    const u = d.urbanisme;
    add('urba', 'Programme compatible avec l\'urbanisme', u.c3.length ? 'attention' : (u.c1.length ? 'ok' : 'na'),
      `${u.c1.length} élément(s) autorisé(s), ${u.c2.length} sous réserve, ${u.c3.length} relevant d'une dérogation ou d'une procédure, ${u.c4.length} à confirmer.`, 'Aucune dérogation ni procédure préalable', (u.c3[0] || u.c1[0] || {}).source);
    const mk = d.marche && d.marche.blocs ? d.marche.blocs.filter(b => !b.indisponible && (b.faits.length || b.graphiques.length || b.liste.length)) : [];
    add('marche', 'Marché et démographie documentés', mk.length ? 'ok' : 'na', mk.length ? `Données publiques jointes : ${mk.map(b => b.titre.toLowerCase()).join(', ')}.` : 'Aucune donnée de marché jointe au dossier.', 'Données publiques sourcées jointes', mk[0] && (mk[0].faits[0] || mk[0].graphiques[0] || {}).source);
    const bloq = (d.phases || []).filter(p => p.statut === 'bloquee');
    if ((d.phases || []).length) add('planning', 'Aucune phase bloquée', bloq.length ? 'ko' : 'ok', bloq.length ? `Phase(s) bloquée(s) : ${bloq.map(p => p.titre).join(', ')}.` : 'Aucune phase bloquée.', 'Aucune phase au statut « bloquée »', d.phases[0].source);
    const n = k => out.filter(x => x.statut === k).length;
    return { criteres: out, bilan: { ok: n('ok'), attention: n('attention'), ko: n('ko'), na: n('na') } };
  }

  // Données de marché fournies par le module Marché : chaque fait, graphique et élément de liste garde sa source.
  function normMarche(m, S, put) {
    if (!m || !Array.isArray(m.blocs)) return null;
    const sid = s => (s && s.libelle ? S(s.libelle, s.date, s.url, 'officielle') : null);
    const num = v => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
    const blocs = m.blocs.map(b => {
      const faits = (b.faits || []).filter(f => f && f.libelle).map(f => ({ cle: f.cle, libelle: f.libelle, valeur: num(f.valeur), affiche: String(f.affiche ?? ''), source: sid(f.source) }));
      faits.forEach((f, i) => { if (f.valeur != null) put(`m_${b.id}_${f.cle || i}`, f.libelle, f.valeur, f.affiche, f.source); });
      const graphiques = (b.graphiques || []).filter(g => g && Array.isArray(g.categories) && Array.isArray(g.series) && g.series.length).map(g => ({
        id: g.id, titre: g.titre || '', type: ['bar', 'barH', 'line', 'pie', 'doughnut', 'barEmpile'].includes(g.type) ? g.type : 'bar', unite: g.unite || '',
        categories: g.categories.map(String), series: g.series.map(s => ({ nom: String(s.nom || ''), couleur: /^#?[0-9a-f]{6}$/i.test(s.couleur || '') ? s.couleur.replace('#', '').toUpperCase() : null, valeurs: (s.valeurs || []).map(num) })), source: sid(g.source), note: g.note || '',
      }));
      const liste = (b.liste || []).filter(x => x && x.texte).map(x => ({ texte: String(x.texte), statut: x.statut || '', date: x.date || '', source: sid(x.source) }));
      return { id: String(b.id || ''), titre: String(b.titre || b.id || ''), indisponible: b.indisponible || null, conserve: b.conserve || null, note: b.note || '', faits, graphiques, liste };
    });
    return { date: m.date || null, commune: m.commune || '', blocs };
  }

  /* input : voir buildInput() dans index.html. Retourne un objet sérialisable. */
  function dossier(input) {
    const src = [], byKey = {};
    const S = (libelle, date, url, nature) => {
      const k = libelle + '|' + (url || '');
      if (!byKey[k]) { byKey[k] = { id: 'S' + (src.length + 1), libelle, date: date || null, url: url || null, nature: nature || 'officielle' }; src.push(byKey[k]); }
      return byKey[k].id;
    };
    const ex = input.extraction || null;
    const sCad = S('Parcellaire cadastral CADMAP 2025 (SPW)', ex, 'https://geoservices.wallonie.be/arcgis/rest/services/PLAN_REGLEMENT/CADMAP_2025_PARCELLES/MapServer', 'officielle');

    const parcelles = (input.parcelles || []).map(p => ({
      capakey: p.capakey, libelle: p.libelle || p.capakey, commune: p.commune || '', surface: p.surface || null,
      adresse: p.adresse || '', zone: p.zone || '', source: sCad, date: p.date || ex,
    }));
    const surface = parcelles.reduce((t, p) => t + (p.surface || 0), 0);

    const urbanisme = { c1: [], c2: [], c3: [], c4: [] };
    let nf = 0;
    // Un même constat sur plusieurs parcelles n'apparaît qu'une fois, avec les parcelles concernées (cahier § 29, correction 9).
    const lib = k => (parcelles.find(p => p.capakey === k) || { libelle: k }).libelle;
    const multi = (input.urbanisme || []).length > 1;
    const vus = {};
    for (const u of input.urbanisme || []) for (const cat of ['c1', 'c2', 'c3', 'c4']) for (const it of u[cat] || []) {
      const sid = it.source ? S(it.source.libelle, it.source.date || ex, it.source.url, 'officielle') : null;
      const texte = stripHtml(it.texte), cle = cat + '|' + texte;
      if (vus[cle]) { if (!vus[cle].parcelles.includes(u.capakey)) vus[cle].parcelles.push(u.capakey); if (!vus[cle].source) vus[cle].source = sid; continue; }
      const f = { id: 'F' + (++nf), parcelle: u.capakey, parcelles: [u.capakey], texte0: texte, texte, source: sid };
      vus[cle] = f; urbanisme[cat].push(f);
    }
    if (multi) for (const cat of ['c1', 'c2', 'c3', 'c4']) for (const f of urbanisme[cat]) {
      const ls = f.parcelles.map(lib); f.texte = `${ls.length > 1 ? ls.slice(0, -1).join(', ') + ' et ' + ls[ls.length - 1] : ls[0]} : ${f.texte0}`;
    }
    for (const cat of ['c1', 'c2', 'c3', 'c4']) for (const f of urbanisme[cat]) delete f.texte0;

    const sim = input.simulation || null;
    const h = sim ? sim.hypotheses : null;
    const demo = sim ? clesDemo(h, sim.scenario, sim.sources) : [];
    const srcLabels = sim && sim.sources ? [...new Set(Object.entries(sim.sources).filter(([k, v]) => v && v.valeur === h[k]).map(([, v]) => v.label))] : [];
    const sCalc = sim ? S(`Bilan Terralis « ${sim.label} » (${C.METHODS[sim.methode] || sim.methode})`, sim.date, null, 'calcul') : null;
    const sHyp = sim ? S(demo.length ? 'Hypothèses du bilan : valeurs de démonstration non sourcées' : srcLabels.length ? `Hypothèses du bilan : ${srcLabels.slice(0, 3).join(' ; ')}${srcLabels.length > 3 ? '…' : ''}` : 'Hypothèses du bilan saisies par l\'utilisateur', sim.date, null, demo.length ? 'demo' : 'saisie') : null;
    const n = input.negociation || {};
    const sNego = S('Dossier Terralis : négociation (saisie utilisateur)', input.date, null, 'saisie');
    const sPlan = S('Dossier Terralis : phases, tâches et notes (saisie utilisateur)', input.date, null, 'saisie');

    const chiffres = {};
    const put = (k, libelle, valeur, affiche, source) => { if (valeur == null || !Number.isFinite(+valeur)) return; chiffres[k] = { libelle, valeur: +valeur, affiche, source }; };
    put('surface', 'Surface cadastrale totale', surface, m2(surface), sCad);
    put('nbParcelles', 'Nombre de parcelles', parcelles.length, String(parcelles.length), sCad);
    let bilan = null, scenarios = null, sens = null, torn = null;
    if (sim) {
      const R = sim.resultat;
      put('prixMax', 'Prix maximum du terrain (vendeur)', R.L, R.L > 0 ? eur(R.L) : 'non viable', sCalc);
      put('ca', 'Chiffre d\'affaires HTVA', R.ca, eur(R.ca), sCalc);
      put('coutHorsFoncier', 'Coût hors foncier', R.C, eur(R.C), sCalc);
      put('coutRevient', 'Coût de revient total', R.PR, eur(R.PR), sCalc);
      put('marge', 'Marge', R.marge, eur(R.marge), sCalc);
      if (R.ca) put('margePct', 'Marge sur chiffre d\'affaires', R.marge / R.ca, pct(R.marge / R.ca), sCalc);
      const pg = sim.programme || {};
      put('logements', 'Programme : nombre d\'unités', pg.n, `${pg.n} ${pg.unit || ''}`.trim(), sCalc);
      put('shab', 'Surface habitable', pg.shab, m2(pg.shab), sCalc);
      put('sbp', 'Surface de plancher', pg.sbp, m2(pg.sbp), sCalc);
      if (input.sc) {
        const b = C.bilan(input.sc, sim.methode, h, sim.dC || 0, sim.dP || 0);
        if (b) bilan = { ca: b.ca, constr: b.constr, fees: b.fees, fin: b.fin, C: b.C, L: b.L, acq: b.acq, finL: b.finL, PR: b.PR, marge: b.marge, margeTxt: b.margeTxt, source: sCalc };
        const ref = n.prixDemande != null && n.prixDemande !== '' ? +n.prixDemande : 0;
        sens = sensibilite(input.sc, sim.methode, h, ref);
        torn = tornade(input.sc, sim.methode, h);
        if (torn) torn.source = sCalc;
        if (sens) {
          sens.source = sCalc;
          if (sens.seuilPrix != null) put('seuilPrix', ref ? 'Variation des prix de vente qui ramène le prix maximum au prix demandé' : 'Variation des prix de vente qui rend le projet non viable', sens.seuilPrix, sgn(sens.seuilPrix), sCalc);
          if (sens.seuilCout != null) put('seuilCout', ref ? 'Variation des coûts qui ramène le prix maximum au prix demandé' : 'Variation des coûts qui rend le projet non viable', sens.seuilCout, sgn(sens.seuilCout), sCalc);
        }
      }
      if (input.scenarios) scenarios = Object.entries(input.scenarios).map(([k, v]) => ({ k, nom: v.nom, n: v.n || 0, unit: v.unit || '', L: v.L ?? null, retenu: k === sim.scenario, na: v.na || null, source: sCalc }));
    }
    put('prixDemande', 'Prix demandé par le vendeur', n.prixDemande === '' ? null : n.prixDemande, eur(+n.prixDemande), sNego);
    put('prixCible', 'Prix cible', n.prixCible === '' ? null : n.prixCible, eur(+n.prixCible), sNego);
    put('prixMaxDecision', 'Prix maximum arrêté', n.prixMax === '' ? null : n.prixMax, eur(+n.prixMax), sNego);
    const offre = (n.evenements || []).filter(e => e.type === 'offre' && e.montant != null).slice(-1)[0];
    if (offre) put('derniereOffre', `Dernière offre (${dateFr(offre.date)})`, offre.montant, eur(offre.montant), sNego);

    // conditions suspensives proposées : liste juridique standard, complétée selon les constats
    const zacc = urbanisme.c3.some(f => /ZACC/.test(f.texte));
    const conditions = [
      { texte: 'Obtention d\'un certificat d\'urbanisme n° 2 favorable au programme', source: null },
      zacc ? { texte: 'Adoption d\'un schéma d\'orientation local couvrant la ZACC', source: urbanisme.c3.find(f => /ZACC/.test(f.texte)).source } : null,
      { texte: 'Extrait conforme de la banque de données de l\'état des sols (BDES) sans pollution incompatible avec le logement', source: null },
      { texte: 'Obtention d\'un permis d\'urbanisme (ou d\'urbanisation) définitif et purgé de recours', source: null },
      n.conditions ? { texte: n.conditions, source: sNego } : null,
    ].filter(Boolean);

    const marche = normMarche(input.marche, S, put);
    const marcheOk = !!(marche && marche.blocs.some(b => !b.indisponible));

    const hypotheses = h ? Object.keys(C.HL).filter(k => k in h).map(k => ({ k, libelle: C.HL[k][0], unite: C.HL[k][1], valeur: h[k], demo: demo.includes(k), affiche: C.PCT.has(k) ? pct(h[k]) : fmt(h[k], 2) + ' ' + C.HL[k][1] })) : [];

    const d = {
      version: 2,
      cible: input.cible, nom: input.nom, societe: input.societe || '', date: input.date, extraction: ex,
      decision: input.decision || '',
      alertes: { demo: demo.length > 0, clesDemo: demo.map(k => C.HL[k] ? C.HL[k][0] : k), sansSimulation: !sim, sansBilanDetaille: !!sim && !bilan },
      sources: src, parcelles, urbanisme, chiffres, bilan, scenarios, sensibilite: sens, tornade: torn, hypotheses, marche,
      simulation: sim ? { label: sim.label, date: sim.date, scenario: sim.scenario, scenarioNom: sim.scenarioNom, methode: sim.methode, methodeNom: C.METHODS[sim.methode] } : null,
      negociation: { conditions, source: sNego },
      phases: (input.phases || []).map(p => ({ titre: p.titre, statut: p.statut, echeance: p.echeance || '', jalon: p.jalon || '', jalonAtteint: !!p.jalonAtteint, source: sPlan })),
      taches: (input.taches || []).map(t => ({ titre: t.titre, echeance: t.echeance || '', source: sPlan })),
      notes: (input.notes || []).map(t => ({ texte: t, source: sPlan })),
      plan: input.plan || null,
      manques: [
        marcheOk ? null : 'Données de marché et démographie : non jointes au dossier (onglet Marché)',
        'Accès, gares, écoles et équipements proches : non calculés',
        'Photos de visite : non jointes',
      ].filter(Boolean),
    };
    d.grille = grilleDecision(d);
    return d;
  }

  // Version envoyée à Claude : sans la géométrie.
  function pourIA(d) { const x = JSON.parse(JSON.stringify(d)); delete x.plan; return x; }

  /* ---------- 2. texte : schéma, prompt, version automatique ---------- */
  const CHAMPS = [
    ['verdict_motif', 'Motif du verdict', 1],
    ['messages_cles', 'Messages clés', 3],
    ['lecture_site', 'Le site', 1],
    ['lecture_urbanisme', 'Lecture urbanistique', 1],
    ['lecture_programme', 'Programme retenu', 1],
    ['lecture_demographie', 'Démographie', 1],
    ['lecture_marche', 'Marché', 1],
    ['lecture_concurrence', 'Concurrence', 1],
    ['lecture_bilan', 'Lecture du bilan', 1],
    ['lecture_sensibilite', 'Lecture de la sensibilité', 1],
    ['recommandation_prix', 'Recommandation sur le prix', 1],
    ['prochaines_etapes', 'Prochaines étapes', 'n'],
    ['questions_commune', 'Questions à poser à la commune', 'n'],
    ['points_a_confirmer', 'Points à confirmer', 'n'],
    ['questions_comite', 'Questions attendues du comité', 'n'],
  ];
  const VERDICTS = [['favorable', 'Feu vert'], ['favorable_sous_conditions', 'Feu vert sous conditions'], ['defavorable', 'Refus'], ['indetermine', 'À arrêter par le porteur']];
  const NIVEAUX = ['faible', 'moyen', 'eleve', 'inconnu'];
  const claim = { type: 'object', properties: { texte: { type: 'string' }, sources: { type: 'array', items: { type: 'string' } } }, required: ['texte', 'sources'], additionalProperties: false };
  const SCHEMA = {
    type: 'object', additionalProperties: false,
    properties: Object.assign(
      { verdict: { type: 'string', enum: VERDICTS.map(v => v[0]) } },
      Object.fromEntries(CHAMPS.map(([k, , m]) => [k, m === 1 ? claim : { type: 'array', items: claim }])),
      { risques: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['texte', 'sources', 'probabilite', 'impact', 'parade'],
        properties: { texte: { type: 'string' }, sources: { type: 'array', items: { type: 'string' } }, probabilite: { type: 'string', enum: NIVEAUX }, impact: { type: 'string', enum: NIVEAUX }, parade: { type: 'string' } } } } }),
    required: ['verdict', ...CHAMPS.map(c => c[0]), 'risques'],
  };
  const SYSTEM = `Tu rédiges les textes d'une présentation destinée au comité d'investissement d'un promoteur immobilier en Wallonie (Belgique). Tu reçois le dossier de l'opération au format JSON. Les chiffres, tableaux et graphiques de la présentation sont produits par le logiciel à partir de ce dossier : tu n'écris que les textes.

Règles impératives :
1. N'utilise que les informations présentes dans le dossier. Ce qui n'y figure pas (marché, accès, écoles, état du terrain…) est « non documenté » : dis-le, n'invente rien.
2. N'écris aucun chiffre absent du dossier. Pour un montant, une surface, un pourcentage ou une date, recopie exactement la valeur du champ « affiche » de chiffres, ou le texte du dossier. Ne calcule rien, n'arrondis rien, n'estime rien.
3. Chaque texte indique dans « sources » les identifiants (S1, S2…) des sources du dossier qui le fondent. Une affirmation qu'aucune source ne fonde ne s'écrit pas : place le manque dans points_a_confirmer.
4. Si alertes.demo est vrai, le bilan repose sur des valeurs de démonstration non sourcées : écris-le dans verdict_motif et dans lecture_bilan, choisis le verdict « indetermine » et ne recommande aucune offre ferme.
5. Aucune donnée sur les propriétaires ou des personnes physiques.
6. Le verdict reste une proposition au comité. « favorable_sous_conditions » liste ses conditions dans verdict_motif. Le verdict est cohérent avec la grille de décision (champ grille, calculée par le logiciel) : jamais « favorable » si un critère est « ko ».
7. marche contient, s'il est présent, les données publiques (démographie, prix de transaction, concurrence) avec leurs sources : lecture_demographie, lecture_marche et lecture_concurrence s'appuient dessus et comparent, sans calcul, les prix de vente des hypothèses aux prix observés. Bloc absent ou « indisponible » : écris que la donnée n'est pas documentée.
8. questions_comite : 4 à 6 questions qu'un comité d'investissement poserait sur ce dossier, chacune au format « Question ? Réponse. », la réponse étant fondée sur le dossier (ou indiquant que le point n'est pas documenté).
9. Style : français professionnel, phrases courtes, sans superlatif. messages_cles : 3 éléments d'une phrase. risques : 3 à 6, avec une parade concrète. lecture_* : 2 à 4 phrases. prochaines_etapes et questions_commune : 3 à 6 éléments.`;
  const promptUtilisateur = d => `Voici le dossier de l'opération « ${d.nom} ». Rédige les textes selon le schéma demandé.\n\n${JSON.stringify(pourIA(d))}`;

  const cl = (texte, sources, origine = 'auto') => ({ texte, sources: sources.filter(Boolean), origine });
  function texteAuto(d) {
    const c = d.chiffres, s = d.simulation, src = k => c[k] && c[k].source;
    const msgs = [];
    if (c.prixMax) msgs.push(cl(`Prix maximum du terrain calculé : ${c.prixMax.affiche} (${s.methodeNom}, ${s.label}).`, [src('prixMax'), src('prixMax') && d.chiffres.prixMax.source]));
    if (c.logements) msgs.push(cl(`Programme retenu : ${s.scenarioNom.toLowerCase()}, ${c.logements.affiche}${c.shab ? `, ${c.shab.affiche} habitables` : ''}.`, [src('logements')]));
    msgs.push(cl(`Terrain de ${c.surface.affiche} sur ${c.nbParcelles.affiche} parcelle(s).`, [src('surface')]));
    const hypSrc = d.sources.find(x => x.nature === 'demo' || x.nature === 'saisie' && /Hypothèses/.test(x.libelle));
    const risques = [];
    if (d.alertes.demo) risques.push({ texte: `Le bilan repose sur des valeurs de démonstration non sourcées (${d.alertes.clesDemo.slice(0, 4).join(', ')}${d.alertes.clesDemo.length > 4 ? '…' : ''}).`, sources: [hypSrc && hypSrc.id].filter(Boolean), probabilite: 'eleve', impact: 'eleve', parade: 'Remplacer ces valeurs par les ratios de la société avant toute décision.', origine: 'auto' });
    for (const f of [...d.urbanisme.c3, ...d.urbanisme.c4].slice(0, 5)) risques.push({ texte: f.texte, sources: [f.source].filter(Boolean), probabilite: 'inconnu', impact: 'inconnu', parade: 'À définir par le porteur du dossier.', origine: 'auto' });
    const urb = d.urbanisme;
    const bloc = id => (d.marche && d.marche.blocs.find(b => b.id === id && !b.indisponible)) || null;
    const faitsTxt = b => b.faits.slice(0, 3).map(f => `${f.libelle} : ${f.affiche}`).join(' ; ');
    const bDemo = bloc('demographie'), bPrix = bloc('prix'), bConc = bloc('concurrence');
    const z = d.sensibilite, tor = d.tornade;
    const l10 = z ? ((z.grille.find(r => r.dP === -0.10) || { valeurs: [] }).valeurs.find(v => v.dC === 0) || {}).L : null;
    const qs = [];
    if (c.prixMax) qs.push(cl(`Jusqu'où pouvons-nous payer le terrain ? Prix maximum calculé : ${c.prixMax.affiche} (${s.methodeNom.toLowerCase()})${c.prixDemande ? `, pour un prix demandé de ${c.prixDemande.affiche}` : ''}.`, [src('prixMax'), src('prixDemande')]));
    if (l10 != null) qs.push(cl(`Que se passe-t-il si les prix de vente baissent de 10 % ? Le prix maximum du terrain passe à ${l10 > 0 ? eur(l10) : 'un montant négatif (non viable)'}.`, [z.source]));
    const Lx = v => (v > 0 ? eur(v) : 'un montant négatif (non viable)');
    if (tor && tor.items[0]) qs.push(cl(`Quel paramètre pèse le plus sur le prix du terrain ? ${tor.items[0].libelle} : une variation défavorable de 10 % ramène le prix maximum à ${Lx(tor.items[0].bas)}, une variation favorable le porte à ${Lx(tor.items[0].haut)}.`, [tor.source]));
    qs.push(cl(`Le programme est-il autorisé par l'urbanisme ? ${urb.c1.length} élément(s) autorisé(s), ${urb.c3.length} relevant d'une dérogation ou d'une procédure, ${urb.c4.length} à confirmer auprès de la commune.`, [...new Set([...urb.c1, ...urb.c3, ...urb.c4].map(f => f.source))]));
    qs.push(cl(`Comment l'offre nous protège-t-elle ? Par ${d.negociation.conditions.length} condition(s) suspensive(s), dont l'obtention d'un permis définitif et purgé de recours.`, [d.negociation.source]));
    return {
      verdict: 'indetermine',
      champs: {
        verdict_motif: cl(d.alertes.demo ? 'Verdict à arrêter par le porteur : le bilan repose encore sur des valeurs de démonstration.' : 'Verdict à arrêter par le porteur du dossier.', [hypSrc && hypSrc.id]),
        messages_cles: msgs.slice(0, 3),
        lecture_site: cl(`${c.nbParcelles.affiche} parcelle(s) pour ${c.surface.affiche}${d.parcelles[0] && d.parcelles[0].commune ? `, à ${d.parcelles[0].commune}` : ''}. Accès, équipements et photos de visite ne sont pas encore documentés.`, [src('surface')]),
        lecture_urbanisme: cl(`${urb.c1.length} élément(s) autorisé(s), ${urb.c2.length} sous réserve, ${urb.c3.length} relevant d'une dérogation ou d'une procédure, ${urb.c4.length} à confirmer auprès de la commune.`, [...new Set([...urb.c1, ...urb.c2, ...urb.c3, ...urb.c4].map(f => f.source))]),
        lecture_programme: s ? cl(`Scénario retenu : ${s.scenarioNom}. Les autres scénarios sont comparés dans le tableau, avec la même méthode et les mêmes hypothèses.`, [src('prixMax')]) : cl('Aucune simulation enregistrée dans le dossier.', []),
        lecture_demographie: bDemo && bDemo.faits.length ? cl(`${faitsTxt(bDemo)}.`, bDemo.faits.slice(0, 3).map(f => f.source)) : cl('Démographie non documentée dans le dossier : ouvrez l\'onglet Marché du projet pour la joindre.', []),
        lecture_marche: bPrix && bPrix.faits.length ? cl(`${faitsTxt(bPrix)}. Les prix de vente retenus dans le bilan sont listés à côté, à comparer à ces observations.`, [...bPrix.faits.slice(0, 3).map(f => f.source), hypSrc && hypSrc.id]) : cl('Aucune donnée de marché n\'est jointe au dossier. Les prix de vente utilisés sont ceux des hypothèses du bilan, listés en annexe.', [hypSrc && hypSrc.id]),
        lecture_concurrence: bConc && (bConc.liste.length || bConc.faits.length) ? cl(`${bConc.faits.length ? faitsTxt(bConc) + '. ' : ''}Le tableau détaille ${bConc.liste.length} projet(s) ou avis recensé(s) à proximité.`, [...bConc.faits.slice(0, 3).map(f => f.source), ...bConc.liste.slice(0, 3).map(x => x.source)]) : cl('Concurrence non documentée dans le dossier.', []),
        lecture_bilan: c.prixMax ? cl(`Chiffre d'affaires HTVA ${c.ca.affiche}, coût hors foncier ${c.coutHorsFoncier.affiche}, prix maximum du terrain ${c.prixMax.affiche}.${d.alertes.demo ? ' Valeurs de démonstration : à remplacer.' : ''}`, [src('prixMax'), hypSrc && hypSrc.id]) : cl('Bilan non disponible.', []),
        lecture_sensibilite: c.seuilPrix || c.seuilCout ? cl([c.seuilPrix && `${c.seuilPrix.libelle} : ${c.seuilPrix.affiche}.`, c.seuilCout && `${c.seuilCout.libelle} : ${c.seuilCout.affiche}.`].filter(Boolean).join(' '), [src('seuilPrix') || src('seuilCout')]) : cl('Sensibilité non calculable sans simulation complète.', []),
        recommandation_prix: c.prixMax ? cl(`Ne pas dépasser le prix maximum calculé de ${c.prixMax.affiche}${c.prixDemande ? `, face à un prix demandé de ${c.prixDemande.affiche}` : ''}. Offre à assortir des conditions suspensives listées.`, [src('prixMax'), src('prixDemande')]) : cl('Prix maximum non calculé.', []),
        prochaines_etapes: (d.taches.length ? d.taches.slice(0, 5).map(t => cl(t.titre + (t.echeance ? ` (échéance ${dateFr(t.echeance)})` : ''), [t.source])) : [cl('Compléter les points à confirmer avant la décision.', [])]),
        questions_commune: urb.c4.slice(0, 6).map(f => cl(`Confirmer : ${f.texte.replace(/\s*Source :.*$/, '')}`, [f.source])),
        points_a_confirmer: [...urb.c4.slice(0, 4).map(f => cl(f.texte, [f.source])), ...d.manques.map(m => cl(m, []))],
        questions_comite: qs.slice(0, 6),
      },
      risques: risques.slice(0, 6),
    };
  }
  function depuisIA(o) {
    const champs = {};
    for (const [k, , m] of CHAMPS) champs[k] = m === 1 ? Object.assign({}, o[k], { origine: 'ia' }) : (o[k] || []).map(x => Object.assign({}, x, { origine: 'ia' }));
    return { verdict: o.verdict, champs, risques: (o.risques || []).map(r => Object.assign({}, r, { origine: 'ia' })) };
  }

  /* ---------- 3. vérification ---------- */
  const digits = s => String(s).replace(/\D/g, '');
  function nombresAutorises(d) {
    const ok = new Set();
    const addNum = v => {
      if (!Number.isFinite(v)) return;
      const cands = [v, Math.round(v), Math.round(v * 100), Math.round(v * 1000) / 10, Math.round(v / 1000), Math.round(v / 100) / 10];
      for (const c of cands) { ok.add(digits(c)); ok.add(digits(fmt(c))); ok.add(digits(fmt(c, 1))); ok.add(digits(fmt(c, 2))); }
    };
    const walk = x => {
      if (x == null) return;
      if (typeof x === 'number') addNum(x);
      else if (typeof x === 'string') { for (const m of x.match(/\d[\d\s  .,]*\d|\d/g) || []) { ok.add(digits(m)); for (const p of m.split(/[^\d]+/)) if (p) ok.add(p); } }
      else if (Array.isArray(x)) x.forEach(walk);
      else if (typeof x === 'object') Object.values(x).forEach(walk);
    };
    walk(pourIA(d));
    for (let i = 0; i <= 12; i++) ok.add(String(i)); // décomptes simples (« 3 risques »)
    ok.delete('');
    return ok;
  }
  function chiffresInconnus(texte, ok) {
    const out = [];
    for (const m of String(texte || '').match(/\d[\d\s  .,]*\d|\d/g) || []) {
      const t = m.trim(); const dd = digits(t);
      if (!ok.has(dd)) out.push(t);
    }
    return out;
  }
  function verifier(t, d) {
    const ids = new Set(d.sources.map(s => s.id)); const ok = nombresAutorises(d); const pb = [];
    const check = (champ, i, x) => {
      if (!x || x.origine !== 'ia') return;
      const bad = (x.sources || []).filter(s => !ids.has(s));
      if (bad.length) pb.push({ champ, i, type: 'source', detail: `Source inconnue : ${bad.join(', ')}` });
      if (!(x.sources || []).length) pb.push({ champ, i, type: 'source', detail: 'Aucune source citée' });
      const nums = chiffresInconnus(x.texte, ok).concat(x.parade ? chiffresInconnus(x.parade, ok) : []);
      if (nums.length) pb.push({ champ, i, type: 'chiffre', detail: `Chiffre absent du dossier : ${nums.join(', ')}` });
    };
    for (const [k, , m] of CHAMPS) { const v = t.champs[k]; if (m === 1) check(k, null, v); else (v || []).forEach((x, i) => check(k, i, x)); }
    (t.risques || []).forEach((x, i) => check('risques', i, x));
    if (!VERDICTS.some(v => v[0] === t.verdict)) pb.push({ champ: 'verdict', i: null, type: 'verdict', detail: 'Verdict inconnu' });
    const nKo = d.grille ? d.grille.bilan.ko : 0;
    if (t.verdict === 'favorable' && nKo && t.verdictOrigine !== 'utilisateur') pb.push({ champ: 'verdict', i: null, type: 'grille', detail: `Verdict « Feu vert » alors que ${nKo} critère(s) de la grille de décision ne sont pas satisfaits : choisissez le verdict vous-même ou corrigez le dossier` });
    if (d.alertes.demo && t.verdict !== 'indetermine' && t.verdictOrigine !== 'utilisateur') pb.push({ champ: 'verdict', i: null, type: 'demo', detail: 'Bilan en valeurs de démonstration : verdict à laisser « à arrêter » ou à choisir vous-même' });
    return pb;
  }

  /* ---------- 4. PowerPoint ---------- */
  const COL = { navy: '25364A', ink: '1F2D3D', muted: '5F6B78', faint: '84909D', line: 'E7EBEF', soft: 'F3F5F7', blue: '7FA9D1', blueBg: 'EAF2FA', blue6: '3D6B98', sage: '8EAF9B', sageBg: 'EDF5EF', sage7: '46705A', sand: 'F5F1E9', red: 'B42318', redBg: 'FDECEA', rose: 'C9706A', amber: 'B7791F', amberBg: 'FBF4E6' };
  const FONT = 'Calibri';
  const VCOL = { favorable: '2F7D4F', favorable_sous_conditions: COL.amber, defavorable: COL.red, indetermine: COL.faint };
  const SCOL = { ok: ['2F7D4F', COL.sageBg], attention: [COL.amber, COL.amberBg], ko: [COL.red, COL.redBg], na: [COL.faint, COL.soft] };
  const PALETTE = [COL.navy, COL.blue, COL.sage, 'D9B77E', COL.blue6, 'B8C1CB'];
  const ECHELLES = ['257DE0', 'F47230', '00B894', 'F2A600', 'EE7FAC']; // couleurs des 5 échelles du module Marché (daltonisme)
  const lvl = { faible: 'Faible', moyen: 'Moyen', eleve: 'Élevé', inconnu: 'Non évalué' };

  // Sections de la présentation, dans l'ordre. dispo(d) : la section a des données ; sinon elle n'est pas proposée par défaut.
  const bloc = (d, id) => (d.marche && d.marche.blocs || []).find(b => b.id === id) || null;
  const blocOk = (d, id) => { const b = bloc(d, id); return !!(b && !b.indisponible && (b.faits.length || b.graphiques.length || b.liste.length)); };
  const SECTIONS = [
    ['garde', 'Page de garde', () => true],
    ['synthese', 'Synthèse et recommandation', () => true],
    ['grille', 'Grille de décision', d => !!d.grille],
    ['site', 'Le site', () => true],
    ['urbanisme', 'Urbanisme', () => true],
    ['demographie', 'Démographie', d => blocOk(d, 'demographie')],
    ['marche', 'Marché et prix de vente', d => blocOk(d, 'prix') || (d.hypotheses || []).length > 0],
    ['concurrence', 'Concurrence', d => blocOk(d, 'concurrence')],
    ['programme', 'Programme et scénarios', d => !!d.scenarios],
    ['bilan', 'Bilan promoteur', d => !!d.bilan],
    ['sensibilite', 'Sensibilité', d => !!d.sensibilite],
    ['prix', 'Prix d\'acquisition', () => true],
    ['risques', 'Risques', () => true],
    ['planning', 'Planning', d => (d.phases || []).length > 0],
    ['questions', 'Questions attendues du comité', () => true],
    ['etapes', 'Prochaines étapes', () => true],
    ['annexes', 'Annexes : sources et hypothèses', () => true],
  ];
  const sectionsParDefaut = d => SECTIONS.filter(([, , ok]) => ok(d)).map(([k]) => k);

  // Données des graphiques, calculées à partir du dossier (partagées par le PowerPoint et l'aperçu de l'application).
  function graphes(d) {
    const out = {};
    const b = d.bilan;
    if (b && b.L > 0) {
      const frais = Object.values(b.fees).reduce((x, y) => x + y, 0), fonc = b.acq + b.finL;
      // cascade : chiffre d'affaires, puis chaque poste retranché, jusqu'au prix maximum du terrain
      const etapes = [['Chiffre d\'affaires HTVA', b.ca, 'total'], ['Construction', b.constr, 'cout'], ['Frais et honoraires', frais, 'cout'], ['Frais financiers', b.fin, 'cout'], ['Marge', b.marge, 'marge'], ['Droits et portage du foncier', fonc, 'cout'], ['Prix maximum du terrain', b.L, 'terrain']];
      let reste = b.ca; const base = [], total = [], cout = [], marge = [], terrain = [];
      for (const [, v, t] of etapes) {
        if (t === 'total') { base.push(0); total.push(v); cout.push(0); marge.push(0); terrain.push(0); continue; }
        if (t === 'terrain') { base.push(0); total.push(0); cout.push(0); marge.push(0); terrain.push(v); continue; }
        reste -= v; base.push(Math.max(0, reste)); total.push(0); cout.push(t === 'cout' ? v : 0); marge.push(t === 'marge' ? v : 0); terrain.push(0);
      }
      out.cascade = { categories: etapes.map(e => e[0]), valeurs: etapes.map(e => e[1]), base, total, cout, marge, terrain };
    }
    if (d.scenarios) { const sc = d.scenarios.filter(x => x.n); if (sc.length) out.scenarios = { categories: sc.map(x => `${x.k} · ${x.nom}`), valeurs: sc.map(x => Math.round(x.L || 0)), retenu: sc.findIndex(x => x.retenu) }; }
    if (d.tornade) out.tornade = { categories: d.tornade.items.map(x => x.libelle), bas: d.tornade.items.map(x => Math.round((x.bas ?? d.tornade.base) - d.tornade.base)), haut: d.tornade.items.map(x => Math.round((x.haut ?? d.tornade.base) - d.tornade.base)), base: d.tornade.base, variation: d.tornade.variation };
    const c = d.chiffres, ech = [['prixDemande', 'Prix demandé'], ['prixCible', 'Prix cible'], ['derniereOffre', 'Dernière offre'], ['prixMaxDecision', 'Prix maximum arrêté'], ['prixMax', 'Prix maximum calculé']].filter(([k]) => c[k] && c[k].valeur > 0);
    if (ech.length) out.prix = { categories: ech.map(e => e[1]), valeurs: ech.map(([k]) => Math.round(c[k].valeur)), cles: ech.map(e => e[0]) };
    return out;
  }

  function pptx(PptxGenJS, d, t, opts = {}) {
    const P = new PptxGenJS(); P.layout = 'LAYOUT_WIDE'; P.author = d.societe || 'Terralis'; P.company = d.societe || ''; P.title = `Comité · ${d.nom}`;
    const W = 13.333, H = 7.5, M = 0.55, BOT = H - 0.72;
    const t0 = t || {}; t = Object.assign({ champs: {}, risques: [] }, t0); t.champs = Object.assign({}, t0.champs || {});
    for (const [k, , m] of CHAMPS) if (t.champs[k] == null) t.champs[k] = m === 1 ? { texte: '', sources: [] } : [];
    const G = graphes(d);
    const keys = (opts.sections && opts.sections.length ? SECTIONS.filter(([k]) => opts.sections.includes(k)) : SECTIONS.filter(([, , ok]) => ok(d))).map(([k]) => k);
    const srcLabel = id => { const s = d.sources.find(x => x.id === id); return s ? `${s.id} ${s.libelle}${s.date ? ' (' + dateFr(s.date) + ')' : ''}` : id; };
    const fs = (txt, base, min = 9) => { const L = String(txt || '').length; return Math.max(min, base - Math.floor(Math.max(0, L - 220) / 90)); };
    let num = 0;
    function slide(titre, used, sous) {
      const s = P.addSlide(); num++; s.background = { color: 'FFFFFF' };
      let y0 = 0.38;
      if (d.alertes.demo) {
        s.addShape(P.ShapeType.rect, { x: 0, y: 0, w: W, h: 0.42, fill: { color: COL.red }, line: { color: COL.red } });
        s.addText('BILAN FONDÉ SUR DES VALEURS DE DÉMONSTRATION NON SOURCÉES : chiffres indicatifs, à ne pas présenter comme une décision.', { x: M, y: 0, w: W - 2 * M, h: 0.42, fontFace: FONT, fontSize: 11, bold: true, color: 'FFFFFF', valign: 'middle' });
        y0 = 0.6;
      }
      if (titre) {
        s.addShape(P.ShapeType.rect, { x: M, y: y0 + 0.08, w: 0.07, h: 0.42, fill: { color: COL.blue }, line: { color: COL.blue } });
        s.addText(titre, { x: M + 0.2, y: y0, w: W - 2 * M - 3.2, h: 0.58, fontFace: FONT, fontSize: 24, bold: true, color: COL.navy, margin: 0, valign: 'middle', fit: 'shrink' });
        s.addText(d.nom, { x: W - M - 3, y: y0, w: 3, h: 0.58, fontFace: FONT, fontSize: 9, color: COL.faint, align: 'right', valign: 'middle', margin: 0, fit: 'shrink' });
        if (sous) s.addText(sous, { x: M + 0.2, y: y0 + 0.56, w: W - 2 * M - 0.2, h: 0.3, fontFace: FONT, fontSize: 11, color: COL.muted, margin: 0, fit: 'shrink' });
      }
      const ids = [...new Set((used || []).filter(Boolean))];
      const foot = (ids.length ? 'Sources : ' + ids.map(srcLabel).join(' · ') : 'Sources : voir annexes') + (d.extraction ? ` · Données SPW extraites le ${dateFr(d.extraction)}` : '');
      s.addShape(P.ShapeType.line, { x: M, y: H - 0.62, w: W - 2 * M, h: 0, line: { color: COL.line, width: 0.75 } });
      s.addText(foot, { x: M, y: H - 0.58, w: W - 2 * M - 1.6, h: 0.42, fontFace: FONT, fontSize: 7.5, color: COL.faint, valign: 'top', margin: 0, fit: 'shrink' });
      s.addText(`${d.societe ? d.societe + ' · ' : ''}${num}`, { x: W - M - 1.5, y: H - 0.58, w: 1.5, h: 0.3, fontFace: FONT, fontSize: 8, color: COL.faint, align: 'right', margin: 0 });
      s._y = y0 + (sous ? 1.0 : 0.8); return s;
    }
    const txtOf = c => (c && c.texte) || '';
    const srcOf = c => (c && c.sources) || [];
    const list = arr => (arr || []).map(c => txtOf(c)).filter(Boolean);
    const bullets = (s, items, x, y, w, h, size = 13) => {
      if (!items.length) { s.addText('Non documenté.', { x, y, w, h: 0.4, fontFace: FONT, fontSize: size, color: COL.faint, italic: true, margin: 0 }); return; }
      s.addText(items.map(it => ({ text: it, options: { bullet: { indent: 14 }, paraSpaceAfter: 6 } })), { x, y, w, h, fontFace: FONT, fontSize: fs(items.join(' '), size), color: COL.ink, valign: 'top', margin: 0, fit: 'shrink' });
    };
    const para = (s, txt, x, y, w, h, size = 13, color = COL.ink) => s.addText(txt || 'Non documenté.', { x, y, w, h, fontFace: FONT, fontSize: fs(txt, size), color: txt ? color : COL.faint, italic: !txt, valign: 'top', margin: 0, fit: 'shrink' });
    const label = (s, txt, x, y, w) => s.addText(txt, { x, y, w, h: 0.3, fontFace: FONT, fontSize: 12, bold: true, color: COL.navy, margin: 0 });
    const lecture = (s, txt, x, y, w, h, size = 12) => {
      s.addShape(P.ShapeType.rect, { x, y, w: 0.05, h, fill: { color: COL.sage }, line: { color: COL.sage } });
      para(s, txt, x + 0.18, y, w - 0.18, h, size);
    };
    const hdr = cells => cells.map(c => ({ text: c, options: { bold: true, color: COL.navy, fill: { color: COL.soft } } }));
    const table = (s, rows, x, y, w, colW, size = 10) => s.addTable(rows, { x, y, w, colW, fontFace: FONT, fontSize: size, color: COL.ink, border: { type: 'solid', color: COL.line, pt: 0.75 }, valign: 'middle', margin: 0.05, autoPage: false });
    const ch = d.chiffres;
    const kpi = (s, x, y, w, lab, val, accent, sub) => {
      s.addShape(P.ShapeType.roundRect, { x, y, w, h: 1.05, fill: { color: accent ? COL.blueBg : COL.soft }, line: { color: accent ? COL.blue : COL.line }, rectRadius: 0.08 });
      s.addText(lab, { x: x + 0.16, y: y + 0.08, w: w - 0.32, h: 0.28, fontFace: FONT, fontSize: 9.5, color: COL.muted, margin: 0, fit: 'shrink' });
      s.addText(val || '—', { x: x + 0.16, y: y + 0.36, w: w - 0.32, h: 0.44, fontFace: FONT, fontSize: 20, bold: true, color: COL.navy, margin: 0, fit: 'shrink' });
      if (sub) s.addText(sub, { x: x + 0.16, y: y + 0.78, w: w - 0.32, h: 0.22, fontFace: FONT, fontSize: 8.5, color: COL.faint, margin: 0, fit: 'shrink' });
    };
    const pastille = (s, statut, x, y, w = 1.25, h = 0.3) => {
      const [fg, bg] = SCOL[statut] || SCOL.na;
      s.addShape(P.ShapeType.roundRect, { x, y, w, h, fill: { color: bg }, line: { color: fg, width: 0.75 }, rectRadius: 0.12 });
      s.addText(STATUTS[statut] || statut, { x, y, w, h, fontFace: FONT, fontSize: 9, bold: true, color: fg, align: 'center', valign: 'middle', margin: 0 });
    };
    const axes = { fontFace: FONT, catAxisLabelFontFace: FONT, valAxisLabelFontFace: FONT, catAxisLabelFontSize: 9, valAxisLabelFontSize: 9, catAxisLabelColor: COL.muted, valAxisLabelColor: COL.muted, valGridLine: { color: COL.line, size: 0.5 }, catGridLine: { style: 'none' }, catAxisLineShow: false, valAxisLineShow: false, legendFontSize: 9, legendFontFace: FONT, legendColor: COL.muted, dataLabelFontSize: 8, dataLabelColor: COL.ink, dataLabelFontFace: FONT };
    const chart = (s, type, data, x, y, w, h, o = {}) => s.addChart(type, data, Object.assign({ x, y, w, h }, axes, o));
    const EUR = '#,##0" €"';
    // graphique générique du module Marché
    const graphique = (s, g, x, y, w, h, couleurs) => {
      const keep = g.categories.map((_, i) => g.series.some(se => se.valeurs[i] != null));
      const cats = g.categories.filter((_, i) => keep[i]);
      if (!cats.length) { s.addText(`${g.titre} : pas de valeur publiée.`, { x, y, w, h: 0.4, fontFace: FONT, fontSize: 10, italic: true, color: COL.faint, margin: 0 }); return; }
      const series = g.series.map(se => ({ name: se.nom || g.titre, labels: cats, values: se.valeurs.filter((_, i) => keep[i]).map(v => (v == null ? 0 : v)) }));
      const cols = g.series.map((se, i) => se.couleur || (couleurs || PALETTE)[i % (couleurs || PALETTE).length]);
      const fmt0 = /€/.test(g.unite) ? EUR : g.unite === '%' ? '0.0" %"' : (series.some(se => se.values.some(v => v % 1)) ? '#,##0.0#' : '#,##0');
      s.addText(g.titre, { x, y, w, h: 0.3, fontFace: FONT, fontSize: 11, bold: true, color: COL.navy, margin: 0, fit: 'shrink' });
      const ch0 = { pie: P.ChartType.pie, doughnut: P.ChartType.doughnut, line: P.ChartType.line }[g.type] || P.ChartType.bar;
      const one = series.length === 1;
      chart(s, ch0, series, x, y + 0.3, w, h - 0.62, {
        barDir: g.type === 'barH' ? 'bar' : 'col', barGrouping: g.type === 'barEmpile' ? 'stacked' : 'clustered', barGapWidthPct: 60,
        chartColors: one ? [cols[0]] : cols, showLegend: !one, legendPos: 'b', showValue: one && cats.length <= 8, dataLabelFormatCode: fmt0, valAxisLabelFormatCode: fmt0,
        catAxisLabelFontSize: cats.some(c => c.length > 14) ? 8 : 9, lineSize: 2, lineDataSymbolSize: 5, valAxisMinVal: ch0 === P.ChartType.bar && series.every(se => se.values.every(v => v >= 0)) ? 0 : undefined,
      });
      const pied = [g.note, g.source ? `Source : ${srcLabel(g.source)}` : ''].filter(Boolean).join(' · ');
      s.addText(pied, { x, y: y + h - 0.3, w, h: 0.3, fontFace: FONT, fontSize: 7.5, color: COL.faint, margin: 0, valign: 'top', fit: 'shrink' });
    };
    const faitsBande = (s, faits, y) => {
      const f = faits.slice(0, 4); if (!f.length) return y;
      const w = (W - 2 * M - 0.2 * (f.length - 1)) / f.length;
      f.forEach((x, i) => {
        const xx = M + i * (w + 0.2);
        s.addShape(P.ShapeType.roundRect, { x: xx, y, w, h: 0.9, fill: { color: COL.soft }, line: { color: COL.line }, rectRadius: 0.06 });
        s.addText(x.affiche, { x: xx + 0.14, y: y + 0.06, w: w - 0.28, h: 0.42, fontFace: FONT, fontSize: 18, bold: true, color: COL.navy, margin: 0, fit: 'shrink' });
        s.addText(x.libelle, { x: xx + 0.14, y: y + 0.48, w: w - 0.28, h: 0.38, fontFace: FONT, fontSize: 8.5, color: COL.muted, margin: 0, valign: 'top', fit: 'shrink' });
      });
      return y + 1.05;
    };
    const indispo = (s, b, y, quoi) => {
      s.addShape(P.ShapeType.roundRect, { x: M, y, w: W - 2 * M, h: 0.7, fill: { color: COL.sand }, line: { color: COL.line }, rectRadius: 0.06 });
      s.addText(b && b.indisponible ? `${quoi} : source indisponible (${b.indisponible}). Aucune valeur de remplacement n'est affichée.` : `${quoi} : non jointe au dossier. Ouvrez l'onglet Marché du projet pour la récupérer depuis les données publiques.`, { x: M + 0.2, y, w: W - 2 * M - 0.4, h: 0.7, fontFace: FONT, fontSize: 12, color: COL.ink, valign: 'middle', margin: 0 });
    };

    const SEC = {};
    // Page de garde
    SEC.garde = () => {
      const s = slide('', []);
      s.addShape(P.ShapeType.rect, { x: 0, y: d.alertes.demo ? 0.42 : 0, w: 0.22, h: H, fill: { color: COL.blue }, line: { color: COL.blue } });
      s.addText('Comité d\'investissement', { x: 1, y: 1.4, w: 11, h: 0.5, fontFace: FONT, fontSize: 16, color: COL.muted, margin: 0 });
      s.addText(d.nom, { x: 1, y: 1.95, w: 11.3, h: 1.1, fontFace: FONT, fontSize: 38, bold: true, color: COL.navy, margin: 0, fit: 'shrink' });
      s.addText(`${d.parcelles.length} parcelle(s) · ${ch.surface ? ch.surface.affiche : ''}${d.parcelles[0] && d.parcelles[0].commune ? ' · ' + d.parcelles[0].commune : ''} · ${dateFr(d.date)}`, { x: 1, y: 3.1, w: 11, h: 0.4, fontFace: FONT, fontSize: 14, color: COL.muted, margin: 0 });
      s.addShape(P.ShapeType.roundRect, { x: 1, y: 4.1, w: 11.3, h: 1.4, fill: { color: COL.blueBg }, line: { color: COL.blue }, rectRadius: 0.08 });
      s.addText([{ text: 'Décision demandée\n', options: { fontSize: 11, color: COL.muted, bold: true } }, { text: d.decision || 'À préciser par le porteur du dossier.', options: { fontSize: 18, color: COL.navy } }], { x: 1.25, y: 4.2, w: 10.8, h: 1.2, fontFace: FONT, valign: 'middle', margin: 0 });
      if (d.societe) s.addText(d.societe, { x: 1, y: 6.0, w: 8, h: 0.4, fontFace: FONT, fontSize: 13, bold: true, color: COL.navy, margin: 0 });
      s.addText(`Version ${opts.version || 'non enregistrée'}`, { x: 8, y: 6.0, w: 4.3, h: 0.4, fontFace: FONT, fontSize: 10, color: COL.faint, align: 'right', margin: 0 });
    };
    // Synthèse : verdict, chiffres clés, messages, grille résumée
    SEC.synthese = () => {
      const v = t.verdict, vl = (VERDICTS.find(x => x[0] === v) || [0, v])[1];
      const gr = d.grille;
      const s = slide('Synthèse et recommandation', [...srcOf(t.champs.verdict_motif), ...t.champs.messages_cles.flatMap(srcOf), ch.prixMax && ch.prixMax.source]);
      const y = s._y;
      s.addShape(P.ShapeType.roundRect, { x: M, y, w: 3.4, h: 0.62, fill: { color: VCOL[v] || COL.faint }, line: { color: VCOL[v] || COL.faint }, rectRadius: 0.1 });
      s.addText([{ text: 'Proposition au comité', options: { fontSize: 8.5, bold: false, breakLine: true, align: 'center' } }, { text: vl, options: { fontSize: 16, bold: true, align: 'center' } }], { x: M, y, w: 3.4, h: 0.62, fontFace: FONT, color: 'FFFFFF', align: 'center', valign: 'middle', margin: 0 });
      para(s, txtOf(t.champs.verdict_motif), M + 3.6, y, W - 2 * M - 3.6, 0.66, 12, COL.ink);
      const kw = (W - 2 * M - 0.6) / 4;
      const mPct = ch.margePct ? ch.margePct.affiche + ' du CA' : '';
      kpi(s, M, y + 0.9, kw, 'Prix maximum du terrain', ch.prixMax && ch.prixMax.affiche, true, ch.prixDemande ? `prix demandé ${ch.prixDemande.affiche}` : '');
      kpi(s, M + (kw + 0.2), y + 0.9, kw, 'Chiffre d\'affaires HTVA', ch.ca && ch.ca.affiche, false, ch.shab ? `${ch.shab.affiche} habitables` : '');
      kpi(s, M + 2 * (kw + 0.2), y + 0.9, kw, 'Marge', ch.marge && ch.marge.affiche, false, mPct);
      kpi(s, M + 3 * (kw + 0.2), y + 0.9, kw, 'Programme', ch.logements && ch.logements.affiche, false, d.simulation ? d.simulation.scenarioNom : '');
      label(s, 'Messages clés', M, y + 2.2, 6.3);
      bullets(s, list(t.champs.messages_cles).slice(0, 3), M, y + 2.55, 6.3, 2.4, 13);
      const x2 = M + 6.7, w2 = W - M - x2;
      label(s, gr ? `Grille de décision : ${gr.bilan.ok} satisfait(s) sur ${gr.criteres.length}` : 'Grille de décision', x2, y + 2.2, w2);
      if (gr) gr.criteres.slice(0, 8).forEach((c, i) => {
        const yy = y + 2.58 + i * 0.3, [fg] = SCOL[c.statut] || SCOL.na;
        s.addShape(P.ShapeType.ellipse, { x: x2, y: yy + 0.07, w: 0.14, h: 0.14, fill: { color: fg }, line: { color: fg } });
        s.addText(`${c.critere}`, { x: x2 + 0.25, y: yy, w: w2 - 1.6, h: 0.28, fontFace: FONT, fontSize: 10.5, color: COL.ink, margin: 0, valign: 'middle', fit: 'shrink' });
        s.addText(STATUTS[c.statut], { x: x2 + w2 - 1.35, y: yy, w: 1.35, h: 0.28, fontFace: FONT, fontSize: 9, bold: true, color: fg, align: 'right', margin: 0, valign: 'middle' });
      });
    };
    // Grille de décision détaillée
    SEC.grille = () => {
      const gr = d.grille; if (!gr) return;
      const s = slide('Grille de décision', gr.criteres.map(c => c.source), 'Critères calculés par Terralis à partir du dossier, selon des seuils fixes. Ils éclairent la décision, ils ne la prennent pas.');
      const tiles = [['ok', gr.bilan.ok], ['attention', gr.bilan.attention], ['ko', gr.bilan.ko], ['na', gr.bilan.na]];
      const tw = (W - 2 * M - 0.6) / 4;
      tiles.forEach(([k, n], i) => {
        const [fg, bg] = SCOL[k]; const x = M + i * (tw + 0.2);
        s.addShape(P.ShapeType.roundRect, { x, y: s._y, w: tw, h: 0.75, fill: { color: bg }, line: { color: bg }, rectRadius: 0.06 });
        s.addText([{ text: String(n), options: { fontSize: 22, bold: true, color: fg } }, { text: '  ' + STATUTS[k], options: { fontSize: 11, color: fg } }], { x: x + 0.2, y: s._y, w: tw - 0.4, h: 0.75, fontFace: FONT, valign: 'middle', margin: 0 });
      });
      const rows = [hdr(['Critère', 'Statut', 'Constat', 'Règle appliquée', 'Source'])].concat(gr.criteres.map(c => {
        const [fg, bg] = SCOL[c.statut] || SCOL.na;
        return [{ text: c.critere, options: { bold: true } }, { text: STATUTS[c.statut], options: { bold: true, color: fg, fill: { color: bg }, align: 'center' } }, c.constat, { text: c.regle, options: { color: COL.muted } }, c.source || '—'];
      }));
      const w = W - 2 * M; table(s, rows, M, s._y + 0.95, w, [w * 0.22, w * 0.11, w * 0.38, w * 0.23, w * 0.06], gr.criteres.length > 7 ? 9 : 10);
    };
    // Le site
    SEC.site = () => {
      const s = slide('Le site', [d.parcelles[0] && d.parcelles[0].source, ...srcOf(t.champs.lecture_site)]);
      const y = s._y, pw = 5.6, ph = 4.7;
      s.addShape(P.ShapeType.rect, { x: M, y, w: pw, h: ph, fill: { color: COL.soft }, line: { color: COL.line } });
      const pl = d.plan;
      if (pl && pl.site && pl.site.length) {
        const all = [...pl.site, ...(pl.voisins || [])].flat();
        const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
        const [x0, x1, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        const k = Math.min((pw - 0.4) / (x1 - x0 || 1), (ph - 0.6) / (y2 - y1 || 1));
        const ox = M + 0.2 + ((pw - 0.4) - (x1 - x0) * k) / 2, oy = y + 0.2 + ((ph - 0.6) - (y2 - y1) * k) / 2;
        const draw = (ring, fill, line, lw) => {
          const bx = Math.min(...ring.map(p => p[0])), by = Math.max(...ring.map(p => p[1]));
          const rx = ox + (bx - x0) * k, ry = oy + (y2 - by) * k;
          const rw = Math.max(0.01, (Math.max(...ring.map(p => p[0])) - bx) * k), rh = Math.max(0.01, (by - Math.min(...ring.map(p => p[1]))) * k);
          const pts = ring.map(([px, py], i) => (i === 0 ? { x: (px - bx) * k, y: (by - py) * k, moveTo: true } : { x: (px - bx) * k, y: (by - py) * k }));
          pts.push({ close: true });
          s.addShape(P.ShapeType.custGeom, { x: rx, y: ry, w: rw, h: rh, points: pts, fill: fill ? { color: fill, transparency: 15 } : { type: 'none' }, line: { color: line, width: lw } });
        };
        (pl.voisins || []).forEach(r => draw(r, 'FFFFFF', 'B8C1CB', 0.5));
        pl.site.forEach(r => draw(r, COL.blue, COL.navy, 1.5));
        const sb = 50 * k;
        s.addShape(P.ShapeType.line, { x: M + 0.25, y: y + ph - 0.3, w: sb, h: 0, line: { color: COL.navy, width: 1.5 } });
        s.addText('50 m · nord en haut · plan cadastral, sans valeur juridique', { x: M + 0.3 + sb, y: y + ph - 0.42, w: pw - sb - 0.5, h: 0.25, fontFace: FONT, fontSize: 8, color: COL.muted, margin: 0 });
      } else s.addText('Plan non disponible pour ces parcelles.', { x: M, y: y + ph / 2 - 0.2, w: pw, h: 0.4, fontFace: FONT, fontSize: 11, color: COL.faint, align: 'center', margin: 0 });
      const x2 = M + pw + 0.3, w2 = W - M - x2;
      const kw = (w2 - 0.3) / 3;
      kpi(s, x2, y, kw, 'Surface cadastrale', ch.surface && ch.surface.affiche, true);
      kpi(s, x2 + kw + 0.15, y, kw, 'Parcelles', ch.nbParcelles && ch.nbParcelles.affiche);
      kpi(s, x2 + 2 * (kw + 0.15), y, kw, 'Commune', (d.parcelles[0] && d.parcelles[0].commune) || '—');
      const rows = [hdr(['Parcelle', 'Surface', 'Zone', 'Adresse'])].concat(d.parcelles.slice(0, 6).map(p => [`${p.libelle}\n${p.capakey}`, p.surface ? m2(p.surface) : '—', p.zone || '—', p.adresse || '—']));
      if (d.parcelles.length > 6) rows.push([`+ ${d.parcelles.length - 6} autre(s) parcelle(s)`, '', '', '']);
      table(s, rows, x2, y + 1.25, w2, [w2 * 0.32, w2 * 0.17, w2 * 0.16, w2 * 0.35], 9);
      lecture(s, txtOf(t.champs.lecture_site), x2, y + 3.45, w2, 0.9, 12);
      s.addText('Photos de visite, accès, gares et écoles : non documentés par Terralis à ce stade.', { x: x2, y: y + 4.45, w: w2, h: 0.3, fontFace: FONT, fontSize: 9, italic: true, color: COL.faint, margin: 0 });
    };
    // Urbanisme
    SEC.urbanisme = () => {
      const u = d.urbanisme;
      const s = slide('Urbanisme', [...u.c1, ...u.c2, ...u.c3, ...u.c4].map(f => f.source).concat(srcOf(t.champs.lecture_urbanisme)));
      const y = s._y, cw = (W - 2 * M - 0.45) / 4;
      [['c1', 'Autorisé', COL.sageBg, COL.sage7], ['c2', 'Sous réserve', COL.blueBg, COL.blue6], ['c3', 'Dérogation ou procédure', COL.redBg, COL.red], ['c4', 'À confirmer', COL.sand, COL.amber]].forEach(([k, l, bg, fg], i) => {
        const x = M + i * (cw + 0.15);
        s.addShape(P.ShapeType.roundRect, { x, y, w: cw, h: 3.75, fill: { color: bg }, line: { color: COL.line }, rectRadius: 0.06 });
        s.addText([{ text: String(u[k].length), options: { fontSize: 22, bold: true, color: fg } }, { text: '  ' + l, options: { fontSize: 11, bold: true, color: COL.navy } }], { x: x + 0.14, y: y + 0.06, w: cw - 0.28, h: 0.5, fontFace: FONT, valign: 'middle', margin: 0 });
        const its = u[k].slice(0, 4).map(f => `${f.texte} [${f.source || 'sans source'}]`);
        if (u[k].length > 4) its.push(`+ ${u[k].length - 4} autre(s), voir annexes`);
        if (its.length) s.addText(its.map(x => ({ text: x, options: { bullet: { indent: 10 }, paraSpaceAfter: 4 } })), { x: x + 0.1, y: y + 0.6, w: cw - 0.2, h: 3.05, fontFace: FONT, fontSize: fs(its.join(' '), 9.5, 7), color: COL.ink, valign: 'top', margin: 0, fit: 'shrink' });
        else s.addText('Rien d\'établi.', { x: x + 0.12, y: y + 0.6, w: cw - 0.24, h: 0.3, fontFace: FONT, fontSize: 9.5, italic: true, color: COL.faint, margin: 0 });
      });
      lecture(s, txtOf(t.champs.lecture_urbanisme), M, y + 3.95, W - 2 * M, 0.7, 12);
    };
    // Démographie (module Marché)
    SEC.demographie = () => {
      const b = bloc(d, 'demographie');
      const gs = b && !b.indisponible ? b.graphiques : [];
      const s = slide('Démographie et territoire', [...(b && !b.indisponible ? [...b.faits.map(f => f.source), ...gs.map(g => g.source)] : []), ...srcOf(t.champs.lecture_demographie)], b && b.conserve ? `Données conservées de la dernière consultation réussie (${b.conserve}).` : '');
      if (!b || b.indisponible) { indispo(s, b, s._y, 'Démographie'); lecture(s, txtOf(t.champs.lecture_demographie), M, s._y + 1.0, W - 2 * M, 0.9); return; }
      let y = faitsBande(s, b.faits, s._y);
      // priorité : âges, évolution, revenus, ménages, taille
      const ordre = ['ages', 'evol', 'revenus', 'menages', 'taille'];
      const sel = [...gs].sort((a, c) => (ordre.indexOf(a.id) + 1 || 9) - (ordre.indexOf(c.id) + 1 || 9)).slice(0, 3);
      const hh = BOT - y - 0.95, n = sel.length || 1, gw = (W - 2 * M - 0.3 * (n - 1)) / n;
      sel.forEach((g, i) => graphique(s, g, M + i * (gw + 0.3), y, gw, hh, g.series.length > 1 ? ECHELLES : [ECHELLES[0]]));
      lecture(s, txtOf(t.champs.lecture_demographie), M, BOT - 0.82, W - 2 * M, 0.75, 11.5);
      // graphiques restants : page suivante
      const reste = [...gs].filter(g => !sel.includes(g));
      if (reste.length) {
        const s2 = slide('Démographie et territoire (suite)', reste.map(g => g.source));
        const n2 = Math.min(3, reste.length), gw2 = (W - 2 * M - 0.3 * (n2 - 1)) / n2;
        reste.slice(0, 3).forEach((g, i) => graphique(s2, g, M + i * (gw2 + 0.3), s2._y, gw2, BOT - s2._y - 0.1, g.series.length > 1 ? ECHELLES : [ECHELLES[0]]));
      }
    };
    // Marché et prix de vente
    SEC.marche = () => {
      const b = bloc(d, 'prix'), ok = b && !b.indisponible;
      const prixK = ['prixMaison', 'prixAppart', 'prixPark', 'prixLot', 'prixReno'];
      const hp = d.hypotheses.filter(x => prixK.includes(x.k));
      const hs = d.sources.find(x => /Hypothèses du bilan/.test(x.libelle));
      const s = slide('Marché et prix de vente', [...(ok ? [...b.faits.map(f => f.source), ...b.graphiques.map(g => g.source)] : []), hs && hs.id, ...srcOf(t.champs.lecture_marche)], b && b.conserve ? `Données conservées de la dernière consultation réussie (${b.conserve}).` : '');
      let y = s._y;
      if (!ok) { indispo(s, b, y, 'Prix de transaction'); y += 0.95; }
      const wl = ok && b.graphiques.length ? 7.2 : 0;
      if (wl) graphique(s, b.graphiques[0], M, y, wl, BOT - y - 1.0);
      const x2 = M + (wl ? wl + 0.35 : 0), w2 = W - M - x2;
      label(s, 'Prix de vente retenus dans le bilan', x2, y, w2);
      const rows = [hdr(['Hypothèse', 'Valeur', 'Origine'])].concat(hp.map(x => [x.libelle, x.affiche, x.demo ? 'Démonstration' : 'Saisie ou sourcée'].map(c => x.demo ? { text: c, options: { color: COL.red } } : c)));
      if (hp.length) table(s, rows, x2, y + 0.38, w2, [w2 * 0.52, w2 * 0.24, w2 * 0.24], 10);
      if (ok && b.faits.length) {
        const yy = y + 0.5 + 0.3 * (hp.length + 1) + 0.25;
        label(s, 'Prix observés (médianes)', x2, yy, w2);
        bullets(s, b.faits.slice(0, 4).map(f => `${f.libelle} : ${f.affiche}`), x2, yy + 0.35, w2, Math.max(0.6, BOT - 1.05 - yy - 0.35), 10);
      }
      lecture(s, txtOf(t.champs.lecture_marche), M, BOT - 0.85, W - 2 * M, 0.78, 11.5);
    };
    // Concurrence
    SEC.concurrence = () => {
      const b = bloc(d, 'concurrence'), ok = b && !b.indisponible;
      const s = slide('Concurrence et projets proches', [...(ok ? [...b.faits.map(f => f.source), ...b.graphiques.map(g => g.source), ...b.liste.map(x => x.source)] : []), ...srcOf(t.champs.lecture_concurrence)], ok && b.note ? b.note : '');
      if (!ok) { indispo(s, b, s._y, 'Concurrence'); lecture(s, txtOf(t.champs.lecture_concurrence), M, s._y + 1.0, W - 2 * M, 0.9); return; }
      const y = s._y, gw = b.graphiques.length ? 4.6 : 0;
      if (gw) { let yy = y; if (b.faits.length) { kpi(s, M, y, gw, b.faits[0].libelle, b.faits[0].affiche, true); yy += 1.2; } graphique(s, b.graphiques[0], M, yy, gw, BOT - yy - 1.0); }
      const x2 = M + (gw ? gw + 0.35 : 0), w2 = W - M - x2;
      const L = b.liste.slice(0, 9);
      const rows = [hdr(['Projet, avis ou permis', 'Statut', 'Date', 'Source'])].concat(L.map(x => [x.texte, x.statut || '—', x.date ? dateFr(x.date) : '—', x.source || '—']));
      if (!L.length) rows.push(['Aucun projet ni avis recensé par les sources consultées.', '', '', '']);
      if (b.liste.length > L.length) rows.push([`+ ${b.liste.length - L.length} autre(s), voir l'onglet Marché`, '', '', '']);
      table(s, rows, x2, y, w2, [w2 * 0.6, w2 * 0.16, w2 * 0.14, w2 * 0.1], L.length > 6 ? 8 : 9);
      lecture(s, txtOf(t.champs.lecture_concurrence), M, BOT - 0.85, W - 2 * M, 0.78, 11.5);
    };
    // Programme
    SEC.programme = () => {
      const s = slide('Programme retenu face aux autres scénarios', [(d.scenarios || [])[0] && d.scenarios[0].source, ...srcOf(t.champs.lecture_programme)], d.simulation ? `Même méthode (${d.simulation.methodeNom.toLowerCase()}) et mêmes hypothèses pour chaque scénario.` : '');
      if (d.scenarios) {
        const rows = [hdr(['Scénario', 'Programme', 'Prix maximum du terrain', ''])].concat(d.scenarios.map(x => [`${x.k} · ${x.nom}`, x.n ? `${x.n} ${x.unit}` : (x.na || 'Sans objet'), x.n ? (x.L > 0 ? eur(x.L) : 'non viable') : '—', x.retenu ? 'Retenu' : ''].map((c, i) => x.retenu ? { text: c, options: { bold: true, fill: { color: COL.blueBg } } } : c)));
        table(s, rows, M, s._y, 6.6, [2.2, 1.9, 1.7, 0.8], 11);
        if (G.scenarios) {
          s.addText('Prix maximum du terrain par scénario', { x: M + 7, y: s._y, w: W - 2 * M - 7, h: 0.3, fontFace: FONT, fontSize: 11, bold: true, color: COL.navy, margin: 0 });
          const rv = a => [...a].reverse();
          chart(s, P.ChartType.bar, [{ name: 'Prix maximum du terrain', labels: rv(G.scenarios.categories), values: rv(G.scenarios.valeurs) }], M + 7, s._y + 0.3, W - 2 * M - 7, 3.2,
            { barDir: 'bar', catAxisLabelPos: 'low', chartColors: rv(G.scenarios.valeurs.map((_, i) => i === G.scenarios.retenu ? COL.navy : COL.blue)), showValue: true, dataLabelFormatCode: EUR, valAxisLabelFormatCode: EUR, valAxisHidden: true, valGridLine: { style: 'none' }, barGapWidthPct: 50 });
        }
      } else para(s, 'Aucune comparaison de scénarios disponible.', M, s._y, 8, 0.5);
      lecture(s, txtOf(t.champs.lecture_programme), M, BOT - 1.1, W - 2 * M, 1.0, 13);
    };
    // Bilan
    SEC.bilan = () => {
      const b = d.bilan;
      const s = slide('Bilan promoteur et coût de revient', [b && b.source, ...srcOf(t.champs.lecture_bilan), ...(d.alertes.demo ? [(d.sources.find(x => x.nature === 'demo') || {}).id] : [])], b ? `${b.margeTxt} · ${d.simulation ? d.simulation.methodeNom : ''}` : '');
      if (!b) { para(s, d.alertes.sansSimulation ? 'Aucune simulation enregistrée : enregistrez un bilan dans le dossier avant de préparer le comité.' : 'Décomposition indisponible pour cette simulation (parcelles analysées hors zone test).', M, s._y, 10, 1); return; }
      const F = b.fees;
      const r = (l, v, bold, fill) => [{ text: l, options: { bold: !!bold, fill: fill ? { color: fill } : undefined } }, { text: eur(v), options: { align: 'right', bold: !!bold, fill: fill ? { color: fill } : undefined } }];
      const rows = [hdr(['Poste', 'Montant']),
        r('Chiffre d\'affaires HTVA', b.ca, true, COL.blueBg), r('Construction et démolition', b.constr), r('Honoraires', F.hon), r('Études', F.etudes), r('Assurances', F.assur),
        r('Taxes et charges d\'urbanisme', F.admin), r('Imprévus', F.impr), r('Commercialisation', F.comm), r('Frais financiers', b.fin),
        r('Coût hors foncier', b.C, true, COL.soft), r('Prix maximum du terrain', b.L, true, COL.sand), r('Droits et frais d\'acquisition', b.acq), r('Portage du foncier', b.finL), r('Coût de revient total', b.PR, true, COL.soft), r('Marge', b.marge, true, COL.sageBg)];
      table(s, rows, M, s._y, 5.6, [3.7, 1.9], 9.5);
      const x2 = M + 6.0, w2 = W - M - x2;
      if (G.cascade) {
        const g = G.cascade;
        s.addText('Du chiffre d\'affaires au prix du terrain', { x: x2, y: s._y, w: w2, h: 0.3, fontFace: FONT, fontSize: 11, bold: true, color: COL.navy, margin: 0 });
        chart(s, P.ChartType.bar, [
          { name: 'base', labels: g.categories, values: g.base }, { name: 'Chiffre d\'affaires', labels: g.categories, values: g.total },
          { name: 'Coûts', labels: g.categories, values: g.cout }, { name: 'Marge', labels: g.categories, values: g.marge }, { name: 'Terrain', labels: g.categories, values: g.terrain }],
        x2, s._y + 0.3, w2, 3.2, { barDir: 'col', barGrouping: 'stacked', chartColors: ['FFFFFF', COL.navy, COL.blue, COL.sage, 'D9B77E'], showLegend: false, valAxisLabelFormatCode: '#,##0', valGridLine: { color: COL.line, size: 0.5 }, barGapWidthPct: 40, catAxisLabelFontSize: 8 });
        s.addText('Montants HTVA en euros. Chaque barre retranche un poste du chiffre d\'affaires ; la dernière est le prix maximum payable pour le terrain.', { x: x2, y: s._y + 3.5, w: w2, h: 0.3, fontFace: FONT, fontSize: 8, color: COL.faint, margin: 0, fit: 'shrink' });
      } else s.addShape(P.ShapeType.roundRect, { x: x2, y: s._y, w: w2, h: 0.8, fill: { color: COL.redBg }, line: { color: COL.line }, rectRadius: 0.06 }), s.addText('Prix maximum du terrain négatif : l\'opération ne dégage pas la marge cible avec ces hypothèses.', { x: x2 + 0.2, y: s._y, w: w2 - 0.4, h: 0.8, fontFace: FONT, fontSize: 12, color: COL.red, valign: 'middle', margin: 0 });
      lecture(s, txtOf(t.champs.lecture_bilan), x2, s._y + 3.9, w2, BOT - s._y - 3.95, 12);
    };
    // Sensibilité
    SEC.sensibilite = () => {
      const z = d.sensibilite;
      const s = slide('Sensibilité du prix du terrain', [z && z.source, ...srcOf(t.champs.lecture_sensibilite)]);
      if (!z) { para(s, 'Sensibilité non calculable sans simulation complète.', M, s._y, 10, 0.5); return; }
      const ref = z.reference || 0;
      const cell = L => L == null ? COL.soft : L <= ref ? COL.redBg : L <= ref * 1.1 + (ref ? 0 : Math.abs(d.bilan ? d.bilan.L : 0) * 0.1) ? COL.amberBg : COL.sageBg;
      const rows = [hdr(['Prix de vente \\ Coûts', ...z.dCs.map(c => (c > 0 ? '+' : '') + pct(c))])].concat(z.grille.map(r => [{ text: (r.dP > 0 ? '+' : '') + pct(r.dP), options: { bold: true, fill: { color: COL.soft } } }, ...r.valeurs.map(v => ({ text: v.L > 0 ? eur(v.L) : 'non viable', options: { align: 'right', fill: { color: cell(v.L) }, color: v.L > ref ? COL.ink : COL.red, bold: r.dP === 0 && v.dC === 0 } }))]));
      label(s, 'Prix maximum du terrain selon les prix de vente et les coûts', M, s._y, 6.4);
      table(s, rows, M, s._y + 0.35, 6.4, [1.4, 1.25, 1.25, 1.25, 1.25], 10.5);
      s.addText(`Vert : au-dessus de ${ref ? 'du prix demandé' : 'zéro'} avec plus de 10 % d'avance ; orange : moins de 10 % ; rouge : en dessous${ref ? ' du prix demandé' : ''}.`, { x: M, y: s._y + 2.05, w: 6.4, h: 0.35, fontFace: FONT, fontSize: 8.5, color: COL.muted, margin: 0, fit: 'shrink' });
      const seu = [ch.seuilPrix && `${ch.seuilPrix.libelle} : ${ch.seuilPrix.affiche}`, ch.seuilCout && `${ch.seuilCout.libelle} : ${ch.seuilCout.affiche}`].filter(Boolean);
      label(s, 'Points de rupture', M, s._y + 2.5, 6.4);
      bullets(s, seu, M, s._y + 2.85, 6.4, 1.1, 11.5);
      const x2 = M + 6.8, w2 = W - M - x2;
      if (G.tornade) {
        const g = G.tornade, cats = [...g.categories].reverse(), bas = [...g.bas].reverse(), haut = [...g.haut].reverse();
        label(s, `Effet d'une variation de ${pct(g.variation)} de chaque paramètre`, x2, s._y, w2);
        chart(s, P.ChartType.bar, [{ name: 'Variation défavorable', labels: cats, values: bas }, { name: 'Variation favorable', labels: cats, values: haut }], x2, s._y + 0.35, w2, 3.6,
          { barDir: 'bar', barGrouping: 'stacked', chartColors: [COL.rose, COL.sage], showLegend: true, legendPos: 'b', valAxisLabelFormatCode: '#,##0', catAxisLabelFontSize: 8, barGapWidthPct: 35, catAxisLabelPos: 'low' });
        s.addText(`Écart du prix maximum du terrain par rapport au calcul de base (${eur(g.base)}), en euros.`, { x: x2, y: s._y + 3.95, w: w2, h: 0.3, fontFace: FONT, fontSize: 8, color: COL.faint, margin: 0, fit: 'shrink' });
      }
      lecture(s, txtOf(t.champs.lecture_sensibilite), M, BOT - 0.85, W - 2 * M, 0.78, 11.5);
    };
    // Prix d'acquisition
    SEC.prix = () => {
      const s = slide('Prix d\'acquisition', [ch.prixMax && ch.prixMax.source, d.negociation.source, ...srcOf(t.champs.recommandation_prix), ...d.negociation.conditions.map(c => c.source)]);
      const y = s._y;
      if (G.prix && G.prix.valeurs.length > 1) {
        label(s, 'Positionnement des prix', M, y, 6.4);
        chart(s, P.ChartType.bar, [{ name: 'Montant', labels: [...G.prix.categories].reverse(), values: [...G.prix.valeurs].reverse() }], M, y + 0.3, 6.4, 3.0,
          { barDir: 'bar', chartColors: [...G.prix.cles].reverse().map(k => k === 'prixMax' ? COL.navy : k === 'prixDemande' ? 'D9B77E' : COL.blue), showValue: true, dataLabelFormatCode: EUR, valAxisHidden: true, valGridLine: { style: 'none' }, barGapWidthPct: 45, catAxisLabelFontSize: 10 });
      } else {
        const r = (l, k) => [l, { text: ch[k] ? ch[k].affiche : '—', options: { align: 'right', bold: k === 'prixMax' } }];
        table(s, [hdr(['', 'Montant']), r('Prix maximum calculé', 'prixMax'), r('Prix maximum arrêté', 'prixMaxDecision'), r('Prix demandé', 'prixDemande'), r('Prix cible', 'prixCible'), r(ch.derniereOffre ? ch.derniereOffre.libelle : 'Dernière offre', 'derniereOffre')], M, y, 5.6, [3.4, 2.2], 12);
      }
      label(s, 'Conditions suspensives proposées', M + 6.8, y, W - 2 * M - 6.8);
      bullets(s, d.negociation.conditions.map(c => c.texte), M + 6.8, y + 0.4, W - 2 * M - 6.8, 2.8, 12);
      lecture(s, txtOf(t.champs.recommandation_prix), M, y + 3.55, W - 2 * M, Math.min(1.1, BOT - y - 3.6), 13);
    };
    // Risques : matrice probabilité × impact et tableau
    SEC.risques = () => {
      const R = t.risques || [];
      const s = slide('Contraintes et risques', R.flatMap(srcOf));
      const y = s._y, gx = M + 0.55, cs = 1.05, NV = ['faible', 'moyen', 'eleve'];
      label(s, 'Matrice probabilité × impact', M, y, 4);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        const sev = i + j, bg = sev >= 3 ? COL.redBg : sev === 2 ? COL.amberBg : COL.sageBg;
        s.addShape(P.ShapeType.rect, { x: gx + i * cs, y: y + 0.4 + (2 - j) * cs, w: cs, h: cs, fill: { color: bg }, line: { color: 'FFFFFF', width: 2 } });
      }
      NV.forEach((n, i) => {
        s.addText(lvl[n], { x: gx + i * cs, y: y + 0.42 + 3 * cs, w: cs, h: 0.25, fontFace: FONT, fontSize: 8.5, color: COL.muted, align: 'center', margin: 0 });
        s.addText(lvl[n], { x: M - 0.05, y: y + 0.4 + (2 - i) * cs, w: 0.58, h: cs, fontFace: FONT, fontSize: 8.5, color: COL.muted, align: 'right', valign: 'middle', margin: 0 });
      });
      s.addText('Probabilité →', { x: gx, y: y + 0.68 + 3 * cs, w: 3 * cs, h: 0.25, fontFace: FONT, fontSize: 8.5, bold: true, color: COL.muted, align: 'center', margin: 0 });
      s.addText('Impact ↑', { x: M - 0.05, y: y + 0.42 + 3 * cs, w: 0.6, h: 0.25, fontFace: FONT, fontSize: 8.5, bold: true, color: COL.muted, margin: 0 });
      const occ = {};
      R.forEach((r, n) => {
        const i = NV.indexOf(r.probabilite), j = NV.indexOf(r.impact); if (i < 0 || j < 0) return;
        const c = occ[i + '|' + j] = (occ[i + '|' + j] || 0) + 1, dx = ((c - 1) % 3) * 0.32, dy = Math.floor((c - 1) / 3) * 0.32;
        const sev = i + j, fg = sev >= 3 ? COL.red : sev === 2 ? COL.amber : COL.sage7;
        s.addShape(P.ShapeType.ellipse, { x: gx + i * cs + 0.12 + dx, y: y + 0.4 + (2 - j) * cs + 0.12 + dy, w: 0.28, h: 0.28, fill: { color: fg }, line: { color: 'FFFFFF' } });
        s.addText(String(n + 1), { x: gx + i * cs + 0.12 + dx, y: y + 0.4 + (2 - j) * cs + 0.12 + dy, w: 0.28, h: 0.28, fontFace: FONT, fontSize: 9, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', margin: 0 });
      });
      const nEv = R.filter(r => !NV.includes(r.probabilite) || !NV.includes(r.impact)).map(r => R.indexOf(r) + 1);
      if (nEv.length) s.addText(`Non évalués : n° ${nEv.join(', ')}`, { x: M, y: y + 1.0 + 3 * cs, w: 3.9, h: 0.3, fontFace: FONT, fontSize: 9, italic: true, color: COL.faint, margin: 0 });
      const x2 = M + 4.3, w2 = W - M - x2;
      const rows = [hdr(['N°', 'Risque', 'Prob.', 'Impact', 'Parade prévue', 'Source'])].concat(R.map((r, n) => [String(n + 1), r.texte, lvl[r.probabilite] || r.probabilite, lvl[r.impact] || r.impact, r.parade || '', (r.sources || []).join(', ') || '—']));
      if (rows.length === 1) rows.push(['', 'Aucun risque recensé.', '', '', '', '']);
      table(s, rows, x2, y, w2, [w2 * 0.05, w2 * 0.38, w2 * 0.09, w2 * 0.09, w2 * 0.31, w2 * 0.08], R.length > 5 ? 8 : 9);
    };
    // Planning : frise des échéances
    SEC.planning = () => {
      const s = slide('Planning', [(d.phases[0] || {}).source]);
      const st = { a_venir: 'À venir', en_cours: 'En cours', bloquee: 'Bloquée', terminee: 'Terminée' };
      const stc = { a_venir: COL.faint, en_cours: COL.blue6, bloquee: COL.red, terminee: COL.sage7 };
      const dated = d.phases.filter(p => p.echeance);
      let yT = s._y;
      if (dated.length >= 2) {
        const ts = dated.map(p => Date.parse(p.echeance)), now = Date.parse(d.date || new Date().toISOString());
        const t0 = Math.min(now, ...ts), t1 = Math.max(now, ...ts), span = (t1 - t0) || 1;
        const x0 = M + 0.9, x1 = W - M - 0.9, yl = s._y + 1.45, X = tt => x0 + (tt - t0) / span * (x1 - x0);
        s.addShape(P.ShapeType.line, { x: x0, y: yl, w: x1 - x0, h: 0, line: { color: COL.line, width: 3 } });
        s.addShape(P.ShapeType.line, { x: X(now), y: yl - 0.25, w: 0, h: 0.85, line: { color: COL.amber, width: 1.25, dashType: 'dash' } });
        s.addText('Aujourd\'hui', { x: X(now) - 0.6, y: yl + 0.62, w: 1.2, h: 0.22, fontFace: FONT, fontSize: 8, color: COL.amber, align: 'center', margin: 0 });
        dated.forEach((p, i) => {
          const x = X(Date.parse(p.echeance)), up = i % 2 === 0, far = i % 4 >= 2, c = stc[p.statut] || COL.faint;
          s.addShape(P.ShapeType.ellipse, { x: x - 0.1, y: yl - 0.1, w: 0.2, h: 0.2, fill: { color: c }, line: { color: 'FFFFFF', width: 1 } });
          s.addText([{ text: p.titre + '\n', options: { bold: true, color: COL.navy } }, { text: `${dateFr(p.echeance)} · ${st[p.statut] || p.statut}`, options: { color: c } }], { x: Math.min(Math.max(x - 0.9, M), W - M - 1.8), y: up ? yl - 0.78 - (far ? 0.55 : 0) : yl + 0.16 + (far ? 0.55 : 0), w: 1.8, h: 0.6, fontFace: FONT, fontSize: 8.5, align: 'center', valign: up ? 'bottom' : 'top', margin: 0, fit: 'shrink' });
        });
        yT = s._y + 3.05;
      }
      const rows = [hdr(['Phase', 'Statut', 'Échéance', 'Jalon'])].concat(d.phases.map(p => [p.titre, { text: st[p.statut] || p.statut, options: { color: stc[p.statut] || COL.ink, bold: true } }, p.echeance ? dateFr(p.echeance) : '—', `${p.jalonAtteint ? '✓ ' : ''}${p.jalon}`].map(c => p.statut === 'en_cours' ? (typeof c === 'string' ? { text: c, options: { bold: true, fill: { color: COL.blueBg } } } : Object.assign(c, { options: Object.assign(c.options, { fill: { color: COL.blueBg } }) })) : c)));
      if (rows.length === 1) rows.push(['Planning non renseigné (dossier d\'opportunité).', '', '', '']);
      const w = W - 2 * M; table(s, rows, M, yT, w, [w * 0.3, w * 0.13, w * 0.13, w * 0.44], dated.length >= 2 ? 9 : 11);
      s.addText('Séquence type : certificat d\'urbanisme, acquisition sous conditions, permis, chantier, commercialisation. Les échéances viennent du dossier ; une phase sans date n\'a pas d\'échéance fixée.', { x: M, y: BOT - 0.4, w: W - 2 * M, h: 0.35, fontFace: FONT, fontSize: 8.5, color: COL.muted, margin: 0 });
    };
    // Questions attendues du comité
    SEC.questions = () => {
      const Q = (t.champs.questions_comite || []).filter(q => q && q.texte).slice(0, 6);
      const s = slide('Questions attendues du comité', Q.flatMap(srcOf), 'Réponses préparées à partir du dossier.');
      if (!Q.length) { para(s, '', M, s._y, 10, 0.5); return; }
      const cw = (W - 2 * M - 0.3) / 2, rh = (BOT - s._y - 0.2 * 2) / 3;
      Q.forEach((q, i) => {
        const x = M + (i % 2) * (cw + 0.3), y = s._y + Math.floor(i / 2) * (rh + 0.2);
        const m = q.texte.match(/^(.*?\?)\s*(.*)$/s), qq = m ? m[1] : q.texte, rr = m ? m[2] : '';
        s.addShape(P.ShapeType.roundRect, { x, y, w: cw, h: rh, fill: { color: i % 4 === 0 || i % 4 === 3 ? COL.soft : 'FFFFFF' }, line: { color: COL.line }, rectRadius: 0.06 });
        s.addText([{ text: qq + '\n', options: { bold: true, color: COL.navy, fontSize: 12.5 } }, { text: rr, options: { color: COL.ink, fontSize: 11.5 } }], { x: x + 0.2, y: y + 0.1, w: cw - 0.4, h: rh - 0.2, fontFace: FONT, valign: 'top', margin: 0, fit: 'shrink', paraSpaceAfter: 4 });
      });
    };
    // Prochaines étapes
    SEC.etapes = () => {
      const s = slide('Prochaines étapes et questions à la commune', [...t.champs.prochaines_etapes.flatMap(srcOf), ...t.champs.questions_commune.flatMap(srcOf), ...t.champs.points_a_confirmer.flatMap(srcOf)]);
      const hw = (W - 2 * M - 0.4) / 2;
      label(s, 'Prochaines étapes', M, s._y, hw);
      const et = list(t.champs.prochaines_etapes).slice(0, 6);
      if (!et.length) para(s, '', M, s._y + 0.4, hw, 0.4);
      et.forEach((e, i) => {
        const y = s._y + 0.42 + i * 0.42;
        s.addShape(P.ShapeType.ellipse, { x: M, y: y + 0.02, w: 0.3, h: 0.3, fill: { color: COL.navy }, line: { color: COL.navy } });
        s.addText(String(i + 1), { x: M, y: y + 0.02, w: 0.3, h: 0.3, fontFace: FONT, fontSize: 10, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', margin: 0 });
        s.addText(e, { x: M + 0.42, y, w: hw - 0.42, h: 0.36, fontFace: FONT, fontSize: 11.5, color: COL.ink, valign: 'middle', margin: 0, fit: 'shrink' });
      });
      label(s, 'Questions à poser à la commune', M + hw + 0.4, s._y, hw);
      bullets(s, list(t.champs.questions_commune), M + hw + 0.4, s._y + 0.4, hw, 2.4, 11.5);
      label(s, 'Points à confirmer', M, s._y + 3.0, W - 2 * M);
      bullets(s, list(t.champs.points_a_confirmer), M, s._y + 3.35, W - 2 * M, BOT - s._y - 3.4, 11);
    };
    // Annexes
    SEC.annexes = () => {
      const s = slide('Annexes : sources, dates et hypothèses', []);
      const w1 = 6.6;
      const S0 = d.sources.slice(0, 22);
      const rows = [hdr(['Id', 'Source', 'Date'])].concat(S0.map(x => [x.id, x.url ? { text: x.libelle, options: { hyperlink: { url: x.url } } } : x.libelle, x.date ? dateFr(x.date) : '—']));
      if (d.sources.length > S0.length) rows.push(['', `+ ${d.sources.length - S0.length} autre(s) source(s), citées en pied de page`, '']);
      table(s, rows, M, s._y, w1, [0.5, w1 - 1.7, 1.2], d.sources.length > 10 ? 7 : 9);
      const hp = d.hypotheses.filter(x => x.demo || ['prixMaison', 'prixAppart', 'prixLot', 'prixReno', 'coutMaison', 'coutAppart', 'coutReno', 'margeCA', 'margeCout', 'droits', 'tva'].includes(x.k)).slice(0, 16);
      const x2 = M + w1 + 0.3, w2 = W - M - x2;
      table(s, [hdr(['Hypothèse', 'Valeur', 'Origine'])].concat(hp.map(x => [x.libelle, x.affiche, x.demo ? { text: 'Démonstration', options: { color: COL.red } } : 'Saisie'])), x2, s._y, w2, [w2 * 0.55, w2 * 0.23, w2 * 0.22], 7.5);
      if (d.simulation) s.addText(C.formulaTxt(d.simulation.methode), { x: x2, y: BOT - 1.35, w: w2, h: 0.75, fontFace: 'Consolas', fontSize: 7, color: COL.muted, valign: 'top', margin: 0, fit: 'shrink' });
      const orig = [t.champs.verdict_motif, ...CHAMPS.slice(1).flatMap(([k]) => [].concat(t.champs[k] || [])), ...(t.risques || [])].map(c => c && c.origine);
      const nIA = orig.filter(o => o === 'ia').length, nU = orig.filter(o => o === 'utilisateur').length, nA = orig.filter(o => o === 'auto').length;
      s.addText(`Textes : ${nIA ? `${nIA} rédigé(s) par Claude (${opts.modele || MODELE}) et relu(s)` : ''}${nIA && (nU || nA) ? ', ' : ''}${nU ? `${nU} saisi(s) ou corrigé(s) par l'utilisateur` : ''}${nU && nA ? ', ' : ''}${nA ? `${nA} généré(s) automatiquement sans IA` : ''}. Chiffres, tableaux, graphiques et grille de décision : calculés par Terralis à partir du dossier. Version ${opts.version || 'non enregistrée'}, ${dateFr(d.date)}.`, { x: M, y: BOT - 0.5, w: W - 2 * M, h: 0.45, fontFace: FONT, fontSize: 8.5, color: COL.muted, margin: 0, fit: 'shrink' });
    };

    for (const k of keys) SEC[k]();
    P.terralisSections = keys;
    return P;
  }

  /* ---------- 5. Aperçu dans l'application (miniatures HTML et SVG, mêmes données que le PowerPoint) ---------- */
  const X = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const HX = c => '#' + c;
  // barres verticales ou horizontales ; séries [{ valeurs, couleur }] ; couleurs par point possibles (couleurs[])
  function svgBarres(cats, series, o = {}) {
    const W0 = 280, H0 = 120, hor = !!o.horizontal, pad = hor ? 4 : 2;
    const vals = series.flatMap(s => s.valeurs).filter(v => v != null);
    const mx = Math.max(0, ...vals), mn = Math.min(0, ...vals), span = (mx - mn) || 1;
    const n = cats.length, k = series.length, out = [];
    if (hor) {
      const bh = (H0 - pad * 2) / n, z = 70 + (0 - mn) / span * (W0 - 76);
      cats.forEach((c, i) => {
        out.push(`<text x="66" y="${pad + bh * i + bh / 2 + 3}" text-anchor="end" font-size="7" fill="#5F6B78">${X(String(c).length > 15 ? String(c).slice(0, 14) + '…' : c)}</text>`);
        series.forEach((s, j) => { const v = s.valeurs[i]; if (v == null) return; const x1 = 70 + (v - mn) / span * (W0 - 76); out.push(`<rect x="${Math.min(z, x1)}" y="${pad + bh * i + bh * 0.15 + j * bh * 0.7 / k}" width="${Math.max(1, Math.abs(x1 - z))}" height="${bh * 0.7 / k}" fill="${HX((o.couleurs && o.couleurs[i]) || s.couleur || PALETTE[j % PALETTE.length])}"/>`); });
      });
      out.push(`<line x1="${z}" x2="${z}" y1="0" y2="${H0}" stroke="#D9DFE5"/>`);
    } else {
      const bw = (W0 - 8) / n, z = H0 - 14 - (0 - mn) / span * (H0 - 20);
      cats.forEach((c, i) => {
        series.forEach((s, j) => { const v = s.valeurs[i]; if (v == null) return; const b0 = o.base ? o.base[i] : 0; const y1 = H0 - 14 - (v + b0 - mn) / span * (H0 - 20), y0 = H0 - 14 - (b0 - mn) / span * (H0 - 20); out.push(`<rect x="${4 + bw * i + bw * 0.15 + (o.empile ? 0 : j * bw * 0.7 / k)}" y="${Math.min(y0, y1)}" width="${o.empile ? bw * 0.7 : bw * 0.7 / k}" height="${Math.max(1, Math.abs(y1 - y0))}" fill="${HX((o.couleurs && o.couleurs[i]) || s.couleur || PALETTE[j % PALETTE.length])}"/>`); });
        out.push(`<text x="${4 + bw * i + bw / 2}" y="${H0 - 3}" text-anchor="middle" font-size="7" fill="#5F6B78">${X(String(c).slice(0, 12))}</text>`);
      });
      out.push(`<line x1="0" x2="${W0}" y1="${z}" y2="${z}" stroke="#D9DFE5"/>`);
    }
    return `<svg viewBox="0 0 ${W0} ${H0}" class="cm-svg" role="img" aria-label="${X(o.titre || 'graphique')}">${out.join('')}</svg>`;
  }
  function apercu(d, t) {
    t = t || { champs: {}, risques: [] };
    const c = d.chiffres, G = graphes(d), A = {}, val = k => X(c[k] ? c[k].affiche : '—');
    const kp = (l, v) => `<div class="cm-k"><span>${X(l)}</span><b>${v}</b></div>`;
    const dot = st => `<i class="cm-dot cm-${st}"></i>`;
    const vl = (VERDICTS.find(x => x[0] === t.verdict) || [0, 'À arrêter'])[1];
    A.garde = `<div class="cm-cover"><small>Comité d'investissement</small><b>${X(d.nom)}</b><span>${X(d.decision || '')}</span></div>`;
    A.synthese = `<span class="cm-verdict cm-v-${X(t.verdict)}">${X(vl)}</span><div class="cm-ks">${kp('Prix max. terrain', val('prixMax'))}${kp('CA HTVA', val('ca'))}${kp('Marge', val('marge'))}${kp('Programme', val('logements'))}</div>`;
    A.grille = d.grille ? `<ul class="cm-l">${d.grille.criteres.map(x => `<li>${dot(x.statut)}${X(x.critere)}</li>`).join('')}</ul>` : '';
    if (d.plan && d.plan.site && d.plan.site.length) {
      const all = [...d.plan.site, ...(d.plan.voisins || [])].flat(), xs = all.map(p => p[0]), ys = all.map(p => p[1]);
      const x0 = Math.min(...xs), y1 = Math.max(...ys), w = (Math.max(...xs) - x0) || 1, h = (y1 - Math.min(...ys)) || 1, k = Math.min(270 / w, 110 / h);
      const pth = r => 'M' + r.map(([x, y]) => `${((x - x0) * k + 5).toFixed(1)},${((y1 - y) * k + 5).toFixed(1)}`).join('L') + 'Z';
      A.site = `<svg viewBox="0 0 280 120" class="cm-svg">${(d.plan.voisins || []).map(r => `<path d="${pth(r)}" fill="#fff" stroke="#B8C1CB" stroke-width=".6"/>`).join('')}${d.plan.site.map(r => `<path d="${pth(r)}" fill="#7FA9D1" stroke="#25364A" stroke-width="1.2"/>`).join('')}</svg>`;
    } else A.site = `<div class="cm-ks">${kp('Surface', val('surface'))}${kp('Parcelles', val('nbParcelles'))}</div>`;
    const u = d.urbanisme;
    A.urbanisme = `<div class="cm-ks">${[['c1', 'Autorisé', 'ok'], ['c2', 'Sous réserve', 'na'], ['c3', 'Dérogation', 'ko'], ['c4', 'À confirmer', 'attention']].map(([k, l, st]) => kp(l, `${dot(st)}${u[k].length}`)).join('')}</div>`;
    const blocG = (id, gid) => { const b = bloc(d, id); if (!b || b.indisponible) return `<p class="cm-vide">${b && b.indisponible ? 'Source indisponible : ' + X(b.indisponible) : 'Non jointe : ouvrez l\'onglet Marché du projet.'}</p>`; const g = b.graphiques.find(x => !gid || x.id === gid) || b.graphiques[0]; return g ? `<p class="cm-gt">${X(g.titre)}</p>${svgBarres(g.categories, g.series.map((s, i) => ({ valeurs: s.valeurs, couleur: s.couleur || (id === 'demographie' && g.series.length > 1 ? ECHELLES[i % 5] : id === 'demographie' ? ECHELLES[0] : null) })), { titre: g.titre })}` : `<ul class="cm-l">${b.faits.slice(0, 4).map(f => `<li>${X(f.libelle)} : <b>${X(f.affiche)}</b></li>`).join('')}</ul>`; };
    A.demographie = blocG('demographie', 'ages');
    A.marche = bloc(d, 'prix') && !bloc(d, 'prix').indisponible ? blocG('prix') : `<ul class="cm-l">${(d.hypotheses || []).filter(x => /^prix/.test(x.k)).slice(0, 4).map(x => `<li>${X(x.libelle)} : <b>${X(x.affiche)}</b></li>`).join('')}</ul>`;
    { const b = bloc(d, 'concurrence'); A.concurrence = b && !b.indisponible ? `<ul class="cm-l">${b.faits.slice(0, 1).map(f => `<li>${X(f.libelle)} : <b>${X(f.affiche)}</b></li>`).join('')}${b.liste.slice(0, 3).map(x => `<li>${X(x.texte)}</li>`).join('')}</ul>` : blocG('concurrence'); }
    A.programme = G.scenarios ? svgBarres(G.scenarios.categories, [{ valeurs: G.scenarios.valeurs }], { horizontal: true, couleurs: G.scenarios.valeurs.map((_, i) => i === G.scenarios.retenu ? COL.navy : COL.blue), titre: 'Prix maximum par scénario' }) : '<p class="cm-vide">Aucune comparaison.</p>';
    A.bilan = G.cascade ? svgBarres(G.cascade.categories.map(x => x.split(' ')[0]), [{ valeurs: G.cascade.total }, { valeurs: G.cascade.cout, couleur: COL.blue }, { valeurs: G.cascade.marge, couleur: COL.sage }, { valeurs: G.cascade.terrain, couleur: 'D9B77E' }], { empile: true, base: G.cascade.base, titre: 'Cascade du bilan' }) : `<p class="cm-vide">${d.bilan ? 'Prix maximum négatif : non viable.' : 'Aucun bilan.'}</p>`;
    { const z = d.sensibilite; A.sensibilite = z ? `<table class="cm-hm">${z.grille.map(r => `<tr>${r.valeurs.map(v => `<td class="${v.L == null ? '' : v.L <= (z.reference || 0) ? 'ko' : v.L <= (z.reference || 0) * 1.1 ? 'attention' : 'ok'}"></td>`).join('')}</tr>`).join('')}</table>` : '<p class="cm-vide">Non calculable.</p>'; }
    A.prix = G.prix ? svgBarres(G.prix.categories, [{ valeurs: G.prix.valeurs }], { horizontal: true, couleurs: G.prix.cles.map(k => k === 'prixMax' ? COL.navy : k === 'prixDemande' ? 'D9B77E' : COL.blue), titre: 'Positionnement des prix' }) : '<p class="cm-vide">Prix non renseignés.</p>';
    { const NV = ['faible', 'moyen', 'eleve'], R = t.risques || []; let cells = ''; for (let j = 2; j >= 0; j--) for (let i = 0; i < 3; i++) { const n = R.map((r, q) => (NV.indexOf(r.probabilite) === i && NV.indexOf(r.impact) === j ? q + 1 : 0)).filter(Boolean); cells += `<span class="cm-m${i + j >= 3 ? ' ko' : i + j === 2 ? ' attention' : ' ok'}">${n.join(' ')}</span>`; } A.risques = `<div class="cm-mx">${cells}</div><small>${R.length} risque(s)</small>`; }
    A.planning = `<ul class="cm-l">${(d.phases || []).slice(0, 5).map(p => `<li>${dot({ terminee: 'ok', en_cours: 'na', bloquee: 'ko' }[p.statut] || 'na')}${X(p.titre)}${p.echeance ? ' · ' + X(dateFr(p.echeance)) : ''}</li>`).join('')}</ul>`;
    A.questions = `<ul class="cm-l">${((t.champs && t.champs.questions_comite) || []).slice(0, 3).map(q => `<li>${X(String(q.texte || '').split('?')[0])} ?</li>`).join('')}</ul>`;
    A.etapes = `<ul class="cm-l">${((t.champs && t.champs.prochaines_etapes) || []).slice(0, 4).map(q => `<li>${X(q.texte)}</li>`).join('')}</ul>`;
    A.annexes = `<p class="cm-vide">${d.sources.length} source(s) datée(s), hypothèses et formule du bilan.</p>`;
    return A;
  }

  g.TerralisComite = { MODELE, SCHEMA, SYSTEM, CHAMPS, VERDICTS, NIVEAUX, clesDemo, dossier, pourIA, promptUtilisateur, texteAuto, depuisIA, verifier, nombresAutorises, chiffresInconnus, sensibilite, tornade, grilleDecision, SEUILS, STATUTS, SECTIONS, sectionsParDefaut, graphes, apercu, pptx };
})(typeof window !== 'undefined' ? window : globalThis);
