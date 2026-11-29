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
    let bilan = null, scenarios = null, sens = null;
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

    const hypotheses = h ? Object.keys(C.HL).filter(k => k in h).map(k => ({ k, libelle: C.HL[k][0], unite: C.HL[k][1], valeur: h[k], demo: demo.includes(k), affiche: C.PCT.has(k) ? pct(h[k]) : fmt(h[k], 2) + ' ' + C.HL[k][1] })) : [];

    return {
      version: 1,
      cible: input.cible, nom: input.nom, societe: input.societe || '', date: input.date, extraction: ex,
      decision: input.decision || '',
      alertes: { demo: demo.length > 0, clesDemo: demo.map(k => C.HL[k] ? C.HL[k][0] : k), sansSimulation: !sim, sansBilanDetaille: !!sim && !bilan },
      sources: src, parcelles, urbanisme, chiffres, bilan, scenarios, sensibilite: sens, hypotheses,
      simulation: sim ? { label: sim.label, date: sim.date, scenario: sim.scenario, scenarioNom: sim.scenarioNom, methode: sim.methode, methodeNom: C.METHODS[sim.methode] } : null,
      negociation: { conditions, source: sNego },
      phases: (input.phases || []).map(p => ({ titre: p.titre, statut: p.statut, echeance: p.echeance || '', jalon: p.jalon || '', jalonAtteint: !!p.jalonAtteint, source: sPlan })),
      taches: (input.taches || []).map(t => ({ titre: t.titre, echeance: t.echeance || '', source: sPlan })),
      notes: (input.notes || []).map(t => ({ texte: t, source: sPlan })),
      plan: input.plan || null,
      manques: [
        'Données de marché (prix de référence de la commune) : non connectées',
        'Accès, gares, écoles et équipements proches : non calculés',
        'Photos de visite : non jointes',
      ],
    };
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
    ['lecture_marche', 'Marché', 1],
    ['lecture_bilan', 'Lecture du bilan', 1],
    ['lecture_sensibilite', 'Lecture de la sensibilité', 1],
    ['recommandation_prix', 'Recommandation sur le prix', 1],
    ['prochaines_etapes', 'Prochaines étapes', 'n'],
    ['questions_commune', 'Questions à poser à la commune', 'n'],
    ['points_a_confirmer', 'Points à confirmer', 'n'],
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
6. Le verdict reste une proposition au comité. « favorable_sous_conditions » liste ses conditions dans verdict_motif.
7. Style : français professionnel, phrases courtes, sans superlatif. messages_cles : 3 éléments d'une phrase. risques : 3 à 6, avec une parade concrète. lecture_* : 2 à 4 phrases. prochaines_etapes et questions_commune : 3 à 6 éléments.`;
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
    return {
      verdict: 'indetermine',
      champs: {
        verdict_motif: cl(d.alertes.demo ? 'Verdict à arrêter par le porteur : le bilan repose encore sur des valeurs de démonstration.' : 'Verdict à arrêter par le porteur du dossier.', [hypSrc && hypSrc.id]),
        messages_cles: msgs.slice(0, 3),
        lecture_site: cl(`${c.nbParcelles.affiche} parcelle(s) pour ${c.surface.affiche}${d.parcelles[0] && d.parcelles[0].commune ? `, à ${d.parcelles[0].commune}` : ''}. Accès, équipements et photos de visite ne sont pas encore documentés.`, [src('surface')]),
        lecture_urbanisme: cl(`${urb.c1.length} élément(s) autorisé(s), ${urb.c2.length} sous réserve, ${urb.c3.length} relevant d'une dérogation ou d'une procédure, ${urb.c4.length} à confirmer auprès de la commune.`, [...new Set([...urb.c1, ...urb.c2, ...urb.c3, ...urb.c4].map(f => f.source))]),
        lecture_programme: s ? cl(`Scénario retenu : ${s.scenarioNom}. Les autres scénarios sont comparés dans le tableau, avec la même méthode et les mêmes hypothèses.`, [src('prixMax')]) : cl('Aucune simulation enregistrée dans le dossier.', []),
        lecture_marche: cl('Aucune donnée de marché n\'est connectée à Terralis. Les prix de vente utilisés sont ceux des hypothèses du bilan, listés en annexe.', [hypSrc && hypSrc.id]),
        lecture_bilan: c.prixMax ? cl(`Chiffre d'affaires HTVA ${c.ca.affiche}, coût hors foncier ${c.coutHorsFoncier.affiche}, prix maximum du terrain ${c.prixMax.affiche}.${d.alertes.demo ? ' Valeurs de démonstration : à remplacer.' : ''}`, [src('prixMax'), hypSrc && hypSrc.id]) : cl('Bilan non disponible.', []),
        lecture_sensibilite: c.seuilPrix || c.seuilCout ? cl([c.seuilPrix && `${c.seuilPrix.libelle} : ${c.seuilPrix.affiche}.`, c.seuilCout && `${c.seuilCout.libelle} : ${c.seuilCout.affiche}.`].filter(Boolean).join(' '), [src('seuilPrix') || src('seuilCout')]) : cl('Sensibilité non calculable sans simulation complète.', []),
        recommandation_prix: c.prixMax ? cl(`Ne pas dépasser le prix maximum calculé de ${c.prixMax.affiche}${c.prixDemande ? `, face à un prix demandé de ${c.prixDemande.affiche}` : ''}. Offre à assortir des conditions suspensives listées.`, [src('prixMax'), src('prixDemande')]) : cl('Prix maximum non calculé.', []),
        prochaines_etapes: (d.taches.length ? d.taches.slice(0, 5).map(t => cl(t.titre + (t.echeance ? ` (échéance ${dateFr(t.echeance)})` : ''), [t.source])) : [cl('Compléter les points à confirmer avant la décision.', [])]),
        questions_commune: urb.c4.slice(0, 6).map(f => cl(`Confirmer : ${f.texte.replace(/\s*Source :.*$/, '')}`, [f.source])),
        points_a_confirmer: [...urb.c4.slice(0, 4).map(f => cl(f.texte, [f.source])), ...d.manques.map(m => cl(m, []))],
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
    if (d.alertes.demo && t.verdict !== 'indetermine' && t.verdictOrigine !== 'utilisateur') pb.push({ champ: 'verdict', i: null, type: 'demo', detail: 'Bilan en valeurs de démonstration : verdict à laisser « à arrêter » ou à choisir vous-même' });
    return pb;
  }

  /* ---------- 4. PowerPoint ---------- */
  const COL = { navy: '25364A', ink: '1F2D3D', muted: '5F6B78', faint: '84909D', line: 'E7EBEF', soft: 'F3F5F7', blue: '7FA9D1', blueBg: 'EAF2FA', sage: '8EAF9B', sageBg: 'EDF5EF', sand: 'F5F1E9', red: 'B42318', redBg: 'FDECEA', amber: 'B7791F' };
  const FONT = 'Calibri';
  const VCOL = { favorable: '2F7D4F', favorable_sous_conditions: COL.amber, defavorable: COL.red, indetermine: COL.faint };
  const lvl = { faible: 'Faible', moyen: 'Moyen', eleve: 'Élevé', inconnu: 'Non évalué' };

  function pptx(PptxGenJS, d, t, opts = {}) {
    const P = new PptxGenJS(); P.layout = 'LAYOUT_WIDE'; P.author = d.societe || 'Terralis'; P.company = d.societe || ''; P.title = `Comité · ${d.nom}`;
    const W = 13.333, H = 7.5, M = 0.55;
    const srcLabel = id => { const s = d.sources.find(x => x.id === id); return s ? `${s.id} ${s.libelle}${s.date ? ' (' + dateFr(s.date) + ')' : ''}` : id; };
    const fs = (txt, base, min = 9) => { const L = String(txt || '').length; return Math.max(min, base - Math.floor(Math.max(0, L - 220) / 90)); };
    let num = 0;
    function slide(titre, used) {
      const s = P.addSlide(); num++; s.background = { color: 'FFFFFF' };
      let y0 = 0.35;
      if (d.alertes.demo) {
        s.addShape(P.ShapeType.rect, { x: 0, y: 0, w: W, h: 0.42, fill: { color: COL.red }, line: { color: COL.red } });
        s.addText('BILAN FONDÉ SUR DES VALEURS DE DÉMONSTRATION NON SOURCÉES : chiffres indicatifs, à ne pas présenter comme une décision.', { x: M, y: 0, w: W - 2 * M, h: 0.42, fontFace: FONT, fontSize: 11, bold: true, color: 'FFFFFF', valign: 'middle' });
        y0 = 0.6;
      }
      s.addText(titre, { x: M, y: y0, w: W - 2 * M, h: 0.6, fontFace: FONT, fontSize: 24, bold: true, color: COL.navy, margin: 0 });
      const ids = [...new Set((used || []).filter(Boolean))];
      const foot = (ids.length ? 'Sources : ' + ids.map(srcLabel).join(' · ') : 'Sources : voir annexes') + (d.extraction ? ` · Données SPW extraites le ${dateFr(d.extraction)}` : '');
      s.addShape(P.ShapeType.line, { x: M, y: H - 0.62, w: W - 2 * M, h: 0, line: { color: COL.line, width: 0.75 } });
      s.addText(foot, { x: M, y: H - 0.58, w: W - 2 * M - 1.6, h: 0.42, fontFace: FONT, fontSize: 7.5, color: COL.faint, valign: 'top', margin: 0, fit: 'shrink' });
      s.addText(`${d.societe ? d.societe + ' · ' : ''}${num}`, { x: W - M - 1.5, y: H - 0.58, w: 1.5, h: 0.3, fontFace: FONT, fontSize: 8, color: COL.faint, align: 'right', margin: 0 });
      s._y = y0 + 0.75; return s;
    }
    const txtOf = c => (c && c.texte) || '';
    const srcOf = c => (c && c.sources) || [];
    const list = arr => (arr || []).map(c => txtOf(c)).filter(Boolean);
    const bullets = (s, items, x, y, w, h, size = 13) => {
      if (!items.length) { s.addText('Non documenté.', { x, y, w, h: 0.4, fontFace: FONT, fontSize: size, color: COL.faint, italic: true, margin: 0 }); return; }
      s.addText(items.map(it => ({ text: it, options: { bullet: { indent: 14 }, paraSpaceAfter: 6 } })), { x, y, w, h, fontFace: FONT, fontSize: fs(items.join(' '), size), color: COL.ink, valign: 'top', margin: 0, fit: 'shrink' });
    };
    const para = (s, txt, x, y, w, h, size = 13, color = COL.ink) => s.addText(txt || 'Non documenté.', { x, y, w, h, fontFace: FONT, fontSize: fs(txt, size), color: txt ? color : COL.faint, italic: !txt, valign: 'top', margin: 0, fit: 'shrink' });
    const hdr = cells => cells.map(c => ({ text: c, options: { bold: true, color: COL.navy, fill: { color: COL.soft } } }));
    const table = (s, rows, x, y, w, colW, size = 10) => s.addTable(rows, { x, y, w, colW, fontFace: FONT, fontSize: size, color: COL.ink, border: { type: 'solid', color: COL.line, pt: 0.75 }, valign: 'middle', margin: 0.05, autoPage: false });
    const ch = d.chiffres;
    const kpi = (s, x, y, w, label, k, accent) => {
      s.addShape(P.ShapeType.roundRect, { x, y, w, h: 1.05, fill: { color: accent ? COL.blueBg : COL.soft }, line: { color: COL.line }, rectRadius: 0.08 });
      s.addText(label, { x: x + 0.18, y: y + 0.1, w: w - 0.36, h: 0.3, fontFace: FONT, fontSize: 10, color: COL.muted, margin: 0 });
      s.addText(ch[k] ? ch[k].affiche : '—', { x: x + 0.18, y: y + 0.42, w: w - 0.36, h: 0.5, fontFace: FONT, fontSize: 22, bold: true, color: COL.navy, margin: 0 });
    };

    // 1. Page de garde
    {
      const s = slide('', []);
      s.addShape(P.ShapeType.rect, { x: 0, y: d.alertes.demo ? 0.42 : 0, w: 0.22, h: H, fill: { color: COL.blue }, line: { color: COL.blue } });
      s.addText('Comité d\'investissement', { x: 1, y: 1.4, w: 11, h: 0.5, fontFace: FONT, fontSize: 16, color: COL.muted, margin: 0 });
      s.addText(d.nom, { x: 1, y: 1.95, w: 11.3, h: 1.1, fontFace: FONT, fontSize: 38, bold: true, color: COL.navy, margin: 0, fit: 'shrink' });
      s.addText(`${d.parcelles.length} parcelle(s) · ${ch.surface ? ch.surface.affiche : ''}${d.parcelles[0] && d.parcelles[0].commune ? ' · ' + d.parcelles[0].commune : ''} · ${dateFr(d.date)}`, { x: 1, y: 3.1, w: 11, h: 0.4, fontFace: FONT, fontSize: 14, color: COL.muted, margin: 0 });
      s.addShape(P.ShapeType.roundRect, { x: 1, y: 4.1, w: 11.3, h: 1.4, fill: { color: COL.blueBg }, line: { color: COL.blue }, rectRadius: 0.08 });
      s.addText([{ text: 'Décision demandée\n', options: { fontSize: 11, color: COL.muted, bold: true } }, { text: d.decision || 'À préciser par le porteur du dossier.', options: { fontSize: 18, color: COL.navy } }], { x: 1.25, y: 4.2, w: 10.8, h: 1.2, fontFace: FONT, valign: 'middle', margin: 0 });
      if (d.societe) s.addText(d.societe, { x: 1, y: 6.0, w: 8, h: 0.4, fontFace: FONT, fontSize: 13, bold: true, color: COL.navy, margin: 0 });
    }
    // 2. Synthèse
    {
      const v = t.verdict, vl = (VERDICTS.find(x => x[0] === v) || [0, v])[1];
      const s = slide('Synthèse', [...srcOf(t.champs.verdict_motif), ...t.champs.messages_cles.flatMap(srcOf), ...t.risques.slice(0, 3).flatMap(srcOf), ch.prixMax && ch.prixMax.source]);
      const y = s._y;
      s.addShape(P.ShapeType.roundRect, { x: M, y, w: 3.4, h: 0.55, fill: { color: VCOL[v] || COL.faint }, line: { color: VCOL[v] || COL.faint }, rectRadius: 0.1 });
      s.addText(vl, { x: M, y, w: 3.4, h: 0.55, fontFace: FONT, fontSize: 16, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', margin: 0 });
      para(s, txtOf(t.champs.verdict_motif), M + 3.6, y, W - 2 * M - 3.6, 0.6, 12, COL.muted);
      const kw = (W - 2 * M - 0.4) / 3;
      kpi(s, M, y + 0.85, kw, 'Prix maximum du terrain', 'prixMax', true);
      kpi(s, M + kw + 0.2, y + 0.85, kw, 'Chiffre d\'affaires HTVA', 'ca');
      kpi(s, M + 2 * (kw + 0.2), y + 0.85, kw, 'Marge', 'marge');
      s.addText('Messages clés', { x: M, y: y + 2.1, w: 6, h: 0.3, fontFace: FONT, fontSize: 12, bold: true, color: COL.navy, margin: 0 });
      bullets(s, list(t.champs.messages_cles).slice(0, 3), M, y + 2.45, 5.9, 2.2, 13);
      s.addText('Principaux risques', { x: M + 6.3, y: y + 2.1, w: 5.9, h: 0.3, fontFace: FONT, fontSize: 12, bold: true, color: COL.navy, margin: 0 });
      bullets(s, t.risques.slice(0, 3).map(txtOf), M + 6.3, y + 2.45, W - 2 * M - 6.3, 2.2, 13);
    }
    // 3. Le site
    {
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
        const sb = 50 * k; // barre d'échelle 50 m
        s.addShape(P.ShapeType.line, { x: M + 0.25, y: y + ph - 0.3, w: sb, h: 0, line: { color: COL.navy, width: 1.5 } });
        s.addText('50 m · nord en haut · plan cadastral, sans valeur juridique', { x: M + 0.3 + sb, y: y + ph - 0.42, w: pw - sb - 0.5, h: 0.25, fontFace: FONT, fontSize: 8, color: COL.muted, margin: 0 });
      } else s.addText('Plan non disponible pour ces parcelles.', { x: M, y: y + ph / 2 - 0.2, w: pw, h: 0.4, fontFace: FONT, fontSize: 11, color: COL.faint, align: 'center', margin: 0 });
      const rows = [hdr(['Parcelle', 'Surface', 'Zone', 'Adresse'])].concat(d.parcelles.slice(0, 8).map(p => [`${p.libelle}\n${p.capakey}`, p.surface ? m2(p.surface) : '—', p.zone || '—', p.adresse || '—']));
      if (d.parcelles.length > 8) rows.push([`+ ${d.parcelles.length - 8} autre(s) parcelle(s)`, '', '', '']);
      const x2 = M + pw + 0.3, w2 = W - M - x2;
      table(s, rows, x2, y, w2, [w2 * 0.32, w2 * 0.17, w2 * 0.16, w2 * 0.35], 9);
      para(s, txtOf(t.champs.lecture_site), x2, y + 3.0, w2, 1.0, 12);
      s.addText('Photos de visite, accès, gares et écoles : non documentés par Terralis à ce stade.', { x: x2, y: y + 4.2, w: w2, h: 0.4, fontFace: FONT, fontSize: 9, italic: true, color: COL.faint, margin: 0 });
    }
    // 4. Urbanisme
    {
      const u = d.urbanisme;
      const s = slide('Urbanisme', [...u.c1, ...u.c2, ...u.c3, ...u.c4].map(f => f.source).concat(srcOf(t.champs.lecture_urbanisme)));
      const y = s._y, cw = (W - 2 * M - 0.45) / 4;
      [['c1', 'Autorisé', COL.sageBg], ['c2', 'Sous réserve', COL.blueBg], ['c3', 'Dérogation ou procédure', COL.redBg], ['c4', 'À confirmer', COL.sand]].forEach(([k, l, bg], i) => {
        const x = M + i * (cw + 0.15);
        s.addShape(P.ShapeType.roundRect, { x, y, w: cw, h: 3.6, fill: { color: bg }, line: { color: COL.line }, rectRadius: 0.06 });
        s.addText(`${l} (${u[k].length})`, { x: x + 0.12, y: y + 0.08, w: cw - 0.24, h: 0.32, fontFace: FONT, fontSize: 11, bold: true, color: COL.navy, margin: 0 });
        const its = u[k].slice(0, 4).map(f => `${f.texte} [${f.source || 'sans source'}]`);
        if (u[k].length > 4) its.push(`+ ${u[k].length - 4} autre(s), voir annexes`);
        if (its.length) s.addText(its.map(x => ({ text: x, options: { bullet: { indent: 10 }, paraSpaceAfter: 4 } })), { x: x + 0.1, y: y + 0.45, w: cw - 0.2, h: 3.05, fontFace: FONT, fontSize: fs(its.join(' '), 9.5, 7), color: COL.ink, valign: 'top', margin: 0, fit: 'shrink' });
        else s.addText('Rien d\'établi.', { x: x + 0.12, y: y + 0.45, w: cw - 0.24, h: 0.3, fontFace: FONT, fontSize: 9.5, italic: true, color: COL.faint, margin: 0 });
      });
      para(s, txtOf(t.champs.lecture_urbanisme), M, y + 3.8, W - 2 * M, 1.0, 12);
    }
    // 5. Risques
    {
      const s = slide('Contraintes et risques', t.risques.flatMap(srcOf));
      const rows = [hdr(['Risque', 'Probabilité', 'Impact', 'Parade prévue', 'Source'])].concat(t.risques.map(r => [r.texte, lvl[r.probabilite] || r.probabilite, lvl[r.impact] || r.impact, r.parade || '', (r.sources || []).join(', ') || '—']));
      if (rows.length === 1) rows.push(['Aucun risque recensé.', '', '', '', '']);
      const w = W - 2 * M; table(s, rows, M, s._y, w, [w * 0.40, w * 0.1, w * 0.1, w * 0.32, w * 0.08], rows.length > 6 ? 8.5 : 10);
    }
    // 6. Programme
    {
      const s = slide('Programme retenu face aux autres scénarios', [(d.scenarios || [])[0] && d.scenarios[0].source, ...srcOf(t.champs.lecture_programme)]);
      if (d.scenarios) {
        const rows = [hdr(['Scénario', 'Programme', `Prix maximum du terrain (${d.simulation.methodeNom.toLowerCase()})`, ''])].concat(d.scenarios.map(x => [`${x.k} · ${x.nom}`, x.n ? `${x.n} ${x.unit}` : (x.na || 'Sans objet'), x.n ? (x.L > 0 ? eur(x.L) : 'non viable') : '—', x.retenu ? 'Retenu' : ''].map((c, i) => x.retenu ? { text: c, options: { bold: true, fill: { color: COL.blueBg } } } : c)));
        const w = W - 2 * M; table(s, rows, M, s._y, w, [w * 0.34, w * 0.24, w * 0.28, w * 0.14], 12);
      } else para(s, 'Aucune comparaison de scénarios disponible.', M, s._y, 8, 0.5);
      para(s, txtOf(t.champs.lecture_programme), M, s._y + 2.9, W - 2 * M, 1.2, 13);
    }
    // 7. Marché
    {
      const prixK = ['prixMaison', 'prixAppart', 'prixPark', 'prixLot', 'prixReno'];
      const hp = d.hypotheses.filter(x => prixK.includes(x.k));
      const hs = d.sources.find(x => /Hypothèses du bilan/.test(x.libelle));
      const s = slide('Marché', [hs && hs.id, ...srcOf(t.champs.lecture_marche)]);
      s.addShape(P.ShapeType.roundRect, { x: M, y: s._y, w: W - 2 * M, h: 0.7, fill: { color: COL.sand }, line: { color: COL.line }, rectRadius: 0.06 });
      s.addText('Aucune donnée de marché n\'est encore connectée à Terralis (prix de référence par commune prévus via Statbel). Les prix ci-dessous sont les hypothèses du bilan.', { x: M + 0.2, y: s._y, w: W - 2 * M - 0.4, h: 0.7, fontFace: FONT, fontSize: 12, color: COL.ink, valign: 'middle', margin: 0 });
      const rows = [hdr(['Prix de vente utilisé', 'Valeur', 'Origine'])].concat(hp.map(x => [x.libelle, x.affiche, x.demo ? 'Valeur de démonstration' : 'Saisie utilisateur'].map(c => x.demo ? { text: c, options: { color: COL.red } } : c)));
      const w = 8; if (hp.length) table(s, rows, M, s._y + 0.95, w, [w * 0.55, w * 0.2, w * 0.25], 11);
      para(s, txtOf(t.champs.lecture_marche), M, s._y + 3.6, W - 2 * M, 0.9, 12);
    }
    // 8. Bilan
    {
      const b = d.bilan;
      const s = slide('Bilan promoteur et coût de revient', [b && b.source, ...srcOf(t.champs.lecture_bilan), ...(d.alertes.demo ? [d.sources.find(x => x.nature === 'demo').id] : [])]);
      if (b) {
        const F = b.fees;
        const r = (l, v, bold) => [bold ? { text: l, options: { bold: true } } : l, { text: eur(v), options: { align: 'right', bold: !!bold } }];
        const rows = [hdr(['Poste', 'Montant']),
          r('Chiffre d\'affaires HTVA', b.ca, true), r('Construction et démolition', b.constr), r('Honoraires', F.hon), r('Études', F.etudes), r('Assurances', F.assur),
          r('Taxes et charges d\'urbanisme', F.admin), r('Imprévus', F.impr), r('Commercialisation', F.comm), r('Frais financiers', b.fin),
          r('Coût hors foncier', b.C, true), r('Prix maximum du terrain', b.L, true), r('Droits et frais d\'acquisition', b.acq), r('Portage du foncier', b.finL), r('Coût de revient total', b.PR, true), r('Marge', b.marge, true)];
        table(s, rows, M, s._y, 6.4, [4.2, 2.2], 10);
        s.addText(b.margeTxt, { x: M + 6.8, y: s._y, w: 5.4, h: 0.35, fontFace: FONT, fontSize: 12, bold: true, color: COL.navy, margin: 0 });
        s.addText(C.formulaTxt(d.simulation.methode), { x: M + 6.8, y: s._y + 0.45, w: W - 2 * M - 6.8, h: 1.5, fontFace: 'Consolas', fontSize: 9, color: COL.muted, valign: 'top', margin: 0, fit: 'shrink' });
        para(s, txtOf(t.champs.lecture_bilan), M + 6.8, s._y + 2.1, W - 2 * M - 6.8, 2.2, 12);
      } else para(s, d.alertes.sansSimulation ? 'Aucune simulation enregistrée : enregistrez un bilan dans le dossier avant de préparer le comité.' : 'Décomposition indisponible pour cette simulation (parcelles analysées hors zone test).', M, s._y, 10, 1);
    }
    // 9. Sensibilité
    {
      const z = d.sensibilite;
      const s = slide('Sensibilité', [z && z.source, ...srcOf(t.champs.lecture_sensibilite)]);
      if (z) {
        const rows = [hdr(['Prix de vente \\ Coûts', ...z.dCs.map(c => (c > 0 ? '+' : '') + pct(c))])].concat(z.grille.map(r => [{ text: (r.dP > 0 ? '+' : '') + pct(r.dP), options: { bold: true, fill: { color: COL.soft } } }, ...r.valeurs.map(v => ({ text: v.L > 0 ? eur(v.L) : 'non viable', options: { align: 'right', color: v.L > (z.reference || 0) ? COL.ink : COL.red, bold: r.dP === 0 && v.dC === 0 } }))]));
        table(s, rows, M, s._y, 8.2, [1.8, 1.6, 1.6, 1.6, 1.6], 11);
        s.addText('Prix maximum du terrain selon la variation des prix de vente (lignes) et des coûts (colonnes). En rouge : sous ' + (z.reference ? 'le prix demandé' : 'zéro') + '.', { x: M, y: s._y + 2.35, w: 8.2, h: 0.5, fontFace: FONT, fontSize: 9, color: COL.muted, margin: 0 });
        const seu = [ch.seuilPrix && `${ch.seuilPrix.libelle} : ${ch.seuilPrix.affiche}`, ch.seuilCout && `${ch.seuilCout.libelle} : ${ch.seuilCout.affiche}`].filter(Boolean);
        bullets(s, seu, M + 8.6, s._y, W - 2 * M - 8.6, 2.2, 12);
        para(s, txtOf(t.champs.lecture_sensibilite), M, s._y + 3.0, W - 2 * M, 1.2, 12);
      } else para(s, 'Sensibilité non calculable sans simulation complète.', M, s._y, 10, 0.5);
    }
    // 10. Prix d'acquisition
    {
      const s = slide('Prix d\'acquisition', [ch.prixMax && ch.prixMax.source, d.negociation.source, ...srcOf(t.champs.recommandation_prix), ...d.negociation.conditions.map(c => c.source)]);
      const r = (l, k) => [l, { text: ch[k] ? ch[k].affiche : '—', options: { align: 'right', bold: k === 'prixMax' } }];
      table(s, [hdr(['', 'Montant']), r('Prix maximum calculé', 'prixMax'), r('Prix maximum arrêté', 'prixMaxDecision'), r('Prix demandé', 'prixDemande'), r('Prix cible', 'prixCible'), r(ch.derniereOffre ? ch.derniereOffre.libelle : 'Dernière offre', 'derniereOffre')], M, s._y, 5.6, [3.4, 2.2], 12);
      s.addText('Conditions suspensives proposées', { x: M + 6, y: s._y, w: 6, h: 0.3, fontFace: FONT, fontSize: 12, bold: true, color: COL.navy, margin: 0 });
      bullets(s, d.negociation.conditions.map(c => c.texte), M + 6, s._y + 0.4, W - 2 * M - 6, 2.4, 12);
      para(s, txtOf(t.champs.recommandation_prix), M, s._y + 3.0, W - 2 * M, 1.2, 13);
    }
    // 11. Planning
    {
      const s = slide('Planning', [(d.phases[0] || {}).source]);
      const st = { a_venir: 'À venir', en_cours: 'En cours', bloquee: 'Bloquée', terminee: 'Terminée' };
      const rows = [hdr(['Phase', 'Statut', 'Échéance', 'Jalon'])].concat(d.phases.map(p => [p.titre, st[p.statut] || p.statut, p.echeance ? dateFr(p.echeance) : '—', `${p.jalonAtteint ? '✓ ' : ''}${p.jalon}`].map(c => p.statut === 'en_cours' ? { text: c, options: { bold: true, fill: { color: COL.blueBg } } } : c)));
      if (rows.length === 1) rows.push(['Planning non renseigné (dossier d\'opportunité).', '', '', '']);
      const w = W - 2 * M; table(s, rows, M, s._y, w, [w * 0.3, w * 0.15, w * 0.15, w * 0.4], 11);
      s.addText('Séquence type : certificat d\'urbanisme, acquisition sous conditions, permis, chantier, commercialisation. Les échéances viennent du dossier ; une phase sans date n\'a pas d\'échéance fixée.', { x: M, y: H - 1.25, w: W - 2 * M, h: 0.5, fontFace: FONT, fontSize: 9, color: COL.muted, margin: 0 });
    }
    // 12. Prochaines étapes
    {
      const s = slide('Prochaines étapes et questions à la commune', [...t.champs.prochaines_etapes.flatMap(srcOf), ...t.champs.questions_commune.flatMap(srcOf), ...t.champs.points_a_confirmer.flatMap(srcOf)]);
      const hw = (W - 2 * M - 0.4) / 2;
      s.addText('Prochaines étapes', { x: M, y: s._y, w: hw, h: 0.3, fontFace: FONT, fontSize: 13, bold: true, color: COL.navy, margin: 0 });
      bullets(s, list(t.champs.prochaines_etapes), M, s._y + 0.4, hw, 2.2, 12);
      s.addText('Questions à poser à la commune', { x: M + hw + 0.4, y: s._y, w: hw, h: 0.3, fontFace: FONT, fontSize: 13, bold: true, color: COL.navy, margin: 0 });
      bullets(s, list(t.champs.questions_commune), M + hw + 0.4, s._y + 0.4, hw, 2.2, 12);
      s.addText('Points à confirmer', { x: M, y: s._y + 2.8, w: W - 2 * M, h: 0.3, fontFace: FONT, fontSize: 13, bold: true, color: COL.navy, margin: 0 });
      bullets(s, list(t.champs.points_a_confirmer), M, s._y + 3.15, W - 2 * M, 1.5, 11);
    }
    // 13. Annexes
    {
      const s = slide('Annexes : sources, dates et hypothèses', []);
      const w1 = 6.6;
      const rows = [hdr(['Id', 'Source', 'Date'])].concat(d.sources.map(x => [x.id, x.url ? { text: x.libelle, options: { hyperlink: { url: x.url } } } : x.libelle, x.date ? dateFr(x.date) : '—']));
      table(s, rows, M, s._y, w1, [0.5, w1 - 1.7, 1.2], d.sources.length > 10 ? 7.5 : 9);
      const hp = d.hypotheses.filter(x => x.demo || ['prixMaison', 'prixAppart', 'prixLot', 'prixReno', 'coutMaison', 'coutAppart', 'coutReno', 'margeCA', 'margeCout', 'droits', 'tva'].includes(x.k)).slice(0, 18);
      const x2 = M + w1 + 0.3, w2 = W - M - x2;
      table(s, [hdr(['Hypothèse', 'Valeur', 'Origine'])].concat(hp.map(x => [x.libelle, x.affiche, x.demo ? { text: 'Démonstration', options: { color: COL.red } } : 'Saisie'])), x2, s._y, w2, [w2 * 0.55, w2 * 0.23, w2 * 0.22], 7.5);
      const orig = [t.champs.verdict_motif, ...CHAMPS.slice(1).flatMap(([k]) => [].concat(t.champs[k] || [])), ...t.risques].map(c => c && c.origine);
      const nIA = orig.filter(o => o === 'ia').length, nU = orig.filter(o => o === 'utilisateur').length, nA = orig.filter(o => o === 'auto').length;
      s.addText(`Textes : ${nIA ? `${nIA} rédigé(s) par Claude (${opts.modele || MODELE}) et relu(s)` : ''}${nIA && (nU || nA) ? ', ' : ''}${nU ? `${nU} saisi(s) ou corrigé(s) par l'utilisateur` : ''}${nU && nA ? ', ' : ''}${nA ? `${nA} généré(s) automatiquement sans IA` : ''}. Chiffres et tableaux : calculés par Terralis à partir du dossier. Version ${opts.version || 'non enregistrée'}, ${dateFr(d.date)}.`, { x: M, y: H - 1.15, w: W - 2 * M, h: 0.45, fontFace: FONT, fontSize: 8.5, color: COL.muted, margin: 0, fit: 'shrink' });
    }
    return P;
  }

  g.TerralisComite = { MODELE, SCHEMA, SYSTEM, CHAMPS, VERDICTS, NIVEAUX, clesDemo, dossier, pourIA, promptUtilisateur, texteAuto, depuisIA, verifier, nombresAutorises, chiffresInconnus, sensibilite, pptx };
})(typeof window !== 'undefined' ? window : globalThis);
