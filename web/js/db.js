/* Terralis · stockage des dossiers (parcelles, opportunités, opérations).
   Version locale : sauvegarde automatique dans le navigateur (localStorage), à chaque modification.
   L'interface (TerralisDB.*) est celle que l'adaptateur Supabase reprendra : seules les fonctions
   load()/persist() changeront. Fichier partagé par le site et les tests Node. */
(function (g) {
  const KEY = 'terralis-db-v1';
  const VERSION = 1;

  /* ---------- référentiels ---------- */
  const OPP_STATUTS = [
    ['nouvelle', 'Nouvelle'], ['a_etudier', 'À étudier'], ['qualifiee', 'Qualifiée'],
    ['negociation', 'En négociation'], ['abandonnee', 'Abandonnée'], ['convertie', 'En opération'],
  ];
  const PHASES = [
    { k: 'prospection', t: 'Prospection', obj: 'Identifier le terrain et prendre une première décision.',
      check: ['Parcelles sélectionnées', 'Analyse initiale consultée', 'Première décision : poursuivre ou non'], jalon: 'Décision de qualifier' },
    { k: 'qualification', t: 'Qualification', obj: 'Analyser le foncier, l’urbanisme, l’environnement et le territoire.',
      check: ['Analyse foncière (limites, accès, bâti)', 'Analyse urbanistique (plan de secteur, documents communaux)', 'Contraintes environnementales (inondation, sols, patrimoine)', 'Contact préalable avec le service urbanisme'], jalon: 'Terrain qualifié' },
    { k: 'marche', t: 'Étude de marché', obj: 'Valider les prix, la demande, les typologies et la concurrence.',
      check: ['Prix de référence par typologie (sources citées)', 'Offre neuve et concurrence identifiées', 'Typologies cibles définies'], jalon: 'Hypothèses de prix validées' },
    { k: 'faisabilite', t: 'Faisabilité', obj: 'Établir les scénarios, les coûts, les recettes et le bilan promoteur.',
      check: ['Scénarios comparés', 'Coûts de construction vérifiés', 'Bilan promoteur enregistré'], jalon: 'Faisabilité validée' },
    { k: 'decision', t: 'Décision d’investissement', obj: 'Valider en interne le prix maximum d’acquisition et la marge cible.',
      check: ['Prix maximum d’acquisition arrêté', 'Marge cible validée', 'Accord du comité interne'], jalon: 'Feu vert pour négocier' },
    { k: 'negociation', t: 'Négociation', obj: 'Mener les contacts, visites, offres et contre-offres.',
      check: ['Contact avec le propriétaire ou son représentant', 'Visite du terrain', 'Offre transmise', 'Prix et conditions négociés'], jalon: 'Accord sur le prix' },
    { k: 'acquisition', t: 'Acquisition', obj: 'Sécuriser l’achat : offre, compromis, vérifications, acte.',
      check: ['Offre d’achat signée', 'Compromis signé', 'Conditions suspensives levées', 'Acte authentique passé'], jalon: 'Terrain acquis' },
    { k: 'predev', t: 'Pré-développement', obj: 'Préparer les études, l’architecte, le permis et le financement.',
      check: ['Architecte désigné', 'Études techniques lancées', 'Demande de permis préparée', 'Financement en place'], jalon: 'Prêt pour le dépôt du permis' },
  ];
  const ACQ_ITEMS = ['Offre d’achat', 'Lettre d’intention', 'Compromis de vente', 'Conditions suspensives', 'Documents juridiques',
    'Titres de propriété', 'Servitudes', 'Vérification urbanistique (renseignements notariaux)', 'Études techniques (sol, pollution)',
    'Situation hypothécaire', 'Notaire désigné', 'Acte authentique', 'Paiements'];
  const ACQ_STATUTS = [['a_faire', 'À faire'], ['en_cours', 'En cours'], ['recu', 'Reçu / fait'], ['na', 'Sans objet']];
  const NEGO_TYPES = [['contact', 'Contact'], ['visite', 'Visite'], ['offre', 'Offre'], ['contre_offre', 'Contre-offre'], ['accord', 'Accord'], ['note', 'Note']];

  /* ---------- état ---------- */
  let mem = null, backend = null, listeners = [];
  const now = () => new Date().toISOString();
  const uid = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clone = o => JSON.parse(JSON.stringify(o));
  function empty() { return { version: VERSION, parcelles: {}, opportunites: {}, operations: {}, journal: [], maj: now() }; }

  function useBackend(b) { backend = b; mem = null; }
  function defaultBackend() {
    try { if (typeof localStorage !== 'undefined') return { read: () => localStorage.getItem(KEY), write: s => localStorage.setItem(KEY, s) }; } catch (e) { }
    let s = null; return { read: () => s, write: v => { s = v; } };
  }
  function load() {
    if (mem) return mem;
    backend = backend || defaultBackend();
    try { mem = JSON.parse(backend.read()) || empty(); } catch (e) { mem = empty(); }
    if (!mem.version) mem = Object.assign(empty(), mem);
    return mem;
  }
  let lastSave = null;
  function persist(action, detail, refs = {}) {
    const d = load();
    d.maj = now();
    if (action) d.journal.unshift({ date: d.maj, action, detail: detail || '', ...refs });
    if (d.journal.length > 2000) d.journal.length = 2000;
    backend.write(JSON.stringify(d));
    lastSave = d.maj;
    listeners.forEach(f => { try { f(d) } catch (e) { } });
  }
  const onChange = f => listeners.push(f);

  /* ---------- parcelles ---------- */
  // snap : photographie des données au moment de l'enregistrement (source, date, constats).
  function upsertParcelle(p) {
    const d = load();
    const prev = d.parcelles[p.capakey] || {};
    d.parcelles[p.capakey] = Object.assign({}, prev, p, { maj: now(), cree: prev.cree || now() });
    return d.parcelles[p.capakey];
  }
  const parcelle = k => load().parcelles[k] || null;

  /* ---------- opportunités ---------- */
  function oppsOfParcelle(k) { return Object.values(load().opportunites).filter(o => o.parcelles.includes(k)); }
  function createOpportunite({ parcelles, nom, source }) {
    const d = load();
    parcelles.forEach(upsertParcelle);
    const keys = parcelles.map(p => p.capakey);
    const surf = parcelles.reduce((t, p) => t + (p.surface || 0), 0);
    const o = { id: uid('opp'), nom: nom || defaultName(parcelles), parcelles: keys, statut: 'nouvelle', responsable: '', note: '',
      commune: [...new Set(parcelles.map(p => p.commune).filter(Boolean))].join(', '), surface: Math.round(surf),
      source: source || '', operationId: null, cree: now(), maj: now(), historique: [] };
    o.historique.push({ date: o.cree, action: 'Création', detail: `${keys.length} parcelle(s)` });
    d.opportunites[o.id] = o;
    persist('Opportunité créée', o.nom, { opportunite: o.id });
    return o;
  }
  function defaultName(ps) { const p = ps[0] || {}; const base = p.libelle || p.capakey || 'Terrain'; return ps.length > 1 ? `${base} et ${ps.length - 1} autre${ps.length > 2 ? 's' : ''}` : base; }
  function updateOpportunite(id, patch, label) {
    const o = load().opportunites[id]; if (!o) return null;
    const changes = Object.keys(patch).filter(k => JSON.stringify(o[k]) !== JSON.stringify(patch[k]));
    if (!changes.length) return o;
    Object.assign(o, patch, { maj: now() });
    const det = label || changes.map(k => k === 'statut' ? `statut : ${statutLabel(patch.statut)}` : k).join(', ');
    o.historique.unshift({ date: o.maj, action: 'Modification', detail: det });
    persist('Opportunité modifiée', `${o.nom} : ${det}`, { opportunite: id });
    return o;
  }
  function addParcellesToOpportunite(id, parcelles) {
    const o = load().opportunites[id]; if (!o) return null;
    parcelles.forEach(upsertParcelle);
    const add = parcelles.map(p => p.capakey).filter(k => !o.parcelles.includes(k));
    if (!add.length) return o;
    o.parcelles.push(...add);
    o.surface = Math.round(o.parcelles.reduce((t, k) => t + ((parcelle(k) || {}).surface || 0), 0));
    o.commune = [...new Set(o.parcelles.map(k => (parcelle(k) || {}).commune).filter(Boolean))].join(', ');
    o.maj = now(); o.historique.unshift({ date: o.maj, action: 'Parcelles ajoutées', detail: add.join(', ') });
    if (o.operationId) touchOp(o.operationId, 'Parcelles ajoutées', add.join(', '));
    persist('Parcelles ajoutées', `${o.nom} : ${add.join(', ')}`, { opportunite: id });
    return o;
  }
  function removeParcelle(id, k) {
    const o = load().opportunites[id]; if (!o || o.parcelles.length < 2) return null;
    o.parcelles = o.parcelles.filter(x => x !== k);
    o.surface = Math.round(o.parcelles.reduce((t, x) => t + ((parcelle(x) || {}).surface || 0), 0));
    o.maj = now(); o.historique.unshift({ date: o.maj, action: 'Parcelle retirée', detail: k });
    persist('Parcelle retirée', `${o.nom} : ${k}`, { opportunite: id });
    return o;
  }
  function deleteOpportunite(id) {
    const d = load(), o = d.opportunites[id]; if (!o) return;
    if (o.operationId) { const op = d.operations[o.operationId]; if (op) op.opportunites = op.opportunites.filter(x => x !== id); }
    delete d.opportunites[id];
    persist('Opportunité supprimée', o.nom);
  }
  const statutLabel = k => (OPP_STATUTS.find(s => s[0] === k) || [k, k])[1];

  /* ---------- opérations ---------- */
  function newPhases() { return PHASES.map(p => ({ k: p.k, statut: 'a_venir', check: p.check.map(t => ({ t, fait: false })), jalon: false, responsable: '', echeance: '' })); }
  // Étapes du projet (cahier des charges § 15)
  const ETAPES = [['etude', 'Étude'], ['offre', 'Offre remise'], ['compromis', 'Compromis'], ['permis_demande', 'Permis demandé'], ['permis_obtenu', 'Permis obtenu'], ['acte', 'Acte'], ['predev', 'Pré-développement'], ['cloture', 'Clôturé'], ['abandonne', 'Abandonné']];
  function createOperation({ nom, opportunites = [], responsable = '', equipe = '', phase = '', dateComite = '', programme = '', note = '' }) {
    const d = load();
    const op = { id: uid('op'), nom: nom || 'Nouvelle opération', opportunites: [], statut: 'en_cours', responsable, equipe, etape: '', dateComite, description: programme,
      phases: newPhases(), taches: [], negociation: { contact: '', coordonnees: '', prixDemande: null, prixCible: null, prixMax: null, conditions: '', evenements: [] },
      acquisition: ACQ_ITEMS.map(t => ({ t, statut: 'a_faire', note: '', date: '' })), simulations: [], documents: [], notes: [], historique: [], cree: now(), maj: now() };
    const pi = Math.max(0, PHASES.findIndex(p => p.k === phase));
    op.phases.forEach((p, i) => { if (i < pi) { p.statut = 'terminee'; p.jalon = true; } });
    op.phases[pi].statut = 'en_cours';
    d.operations[op.id] = op;
    op.historique.push({ date: op.cree, action: 'Création', detail: '' });
    if (note) op.notes.unshift({ date: op.cree, texte: note });
    opportunites.forEach(id => linkOpp(op, id));
    persist('Opération créée', op.nom, { operation: op.id });
    return op;
  }
  function linkOpp(op, oppId) {
    const o = load().opportunites[oppId]; if (!o) return;
    if (o.operationId && o.operationId !== op.id) { const old = load().operations[o.operationId]; if (old) old.opportunites = old.opportunites.filter(x => x !== oppId); }
    if (!op.opportunites.includes(oppId)) op.opportunites.push(oppId);
    o.operationId = op.id; o.statut = 'convertie'; o.maj = now();
    o.historique.unshift({ date: o.maj, action: 'Rattachée à une opération', detail: op.nom });
    op.historique.unshift({ date: now(), action: 'Opportunité rattachée', detail: o.nom });
  }
  function addOpportuniteToOperation(opId, oppId) { const op = load().operations[opId]; if (!op) return null; linkOpp(op, oppId); op.maj = now(); persist('Opportunité rattachée', op.nom, { operation: opId }); return op; }
  function operationParcelles(opId) {
    const op = load().operations[opId]; if (!op) return [];
    return [...new Set(op.opportunites.flatMap(id => (load().opportunites[id] || { parcelles: [] }).parcelles))];
  }
  function touchOp(id, action, detail) { const op = load().operations[id]; if (!op) return; op.maj = now(); op.historique.unshift({ date: op.maj, action, detail: detail || '' }); }
  function updateOperation(id, patch, label) {
    const op = load().operations[id]; if (!op) return null;
    Object.assign(op, patch); touchOp(id, 'Modification', label || Object.keys(patch).join(', '));
    persist('Opération modifiée', `${op.nom} : ${label || Object.keys(patch).join(', ')}`, { operation: id }); return op;
  }
  function setCheck(id, phaseK, i, fait) {
    const op = load().operations[id]; const ph = op.phases.find(p => p.k === phaseK); ph.check[i].fait = !!fait;
    autoPhase(ph); touchOp(id, fait ? 'Étape cochée' : 'Étape décochée', `${phaseTitle(phaseK)} : ${ph.check[i].t}`);
    persist('Checklist', `${op.nom} · ${phaseTitle(phaseK)}`, { operation: id }); return op;
  }
  function setJalon(id, phaseK, ok) {
    const op = load().operations[id]; const ph = op.phases.find(p => p.k === phaseK); ph.jalon = !!ok;
    autoPhase(ph);
    touchOp(id, ok ? 'Jalon validé' : 'Jalon annulé', `${phaseTitle(phaseK)} : ${PHASES.find(p => p.k === phaseK).jalon}`);
    persist('Jalon', `${op.nom} · ${phaseTitle(phaseK)}`, { operation: id }); return op;
  }
  function setPhase(id, phaseK, patch) {
    const op = load().operations[id]; const ph = op.phases.find(p => p.k === phaseK); Object.assign(ph, patch);
    touchOp(id, 'Phase modifiée', `${phaseTitle(phaseK)} : ${Object.entries(patch).map(([k, v]) => k + ' ' + v).join(', ')}`);
    persist('Phase', `${op.nom} · ${phaseTitle(phaseK)}`, { operation: id }); return op;
  }
  function autoPhase(ph) {
    const done = ph.check.filter(c => c.fait).length;
    if (ph.jalon) ph.statut = 'terminee'; else if (done > 0 && ph.statut !== 'bloquee') ph.statut = 'en_cours';
    else if (done === 0 && ph.statut === 'terminee') ph.statut = 'en_cours';
  }
  const phaseTitle = k => (PHASES.find(p => p.k === k) || { t: k }).t;
  // Avancement = éléments réellement accomplis (cases de checklist + jalons) / total. Les tâches comptent aussi.
  // Cases liées à une donnée : cochées seules quand la donnée existe (cahier § 29, correction 8). null = case manuelle.
  const AUTO = {
    'Parcelles sélectionnées': op => operationParcelles(op.id).length > 0,
    'Bilan promoteur enregistré': op => op.simulations.length > 0,
    'Prix maximum d’acquisition arrêté': op => op.negociation.prixMax != null && op.negociation.prixMax !== '',
    'Contact avec le propriétaire ou son représentant': op => op.negociation.evenements.some(e => e.type === 'contact'),
    'Visite du terrain': op => op.negociation.evenements.some(e => e.type === 'visite'),
    'Offre transmise': op => op.negociation.evenements.some(e => e.type === 'offre') || (op.negociation.offres || []).some(o => o.statut !== 'brouillon'),
    'Prix et conditions négociés': op => op.negociation.evenements.some(e => e.type === 'accord') || (op.negociation.offres || []).some(o => o.statut === 'acceptee'),
  };
  const AUTO_AIDE = {
    'Parcelles sélectionnées': 'au moins une parcelle dans le projet', 'Bilan promoteur enregistré': 'une simulation enregistrée dans le projet',
    'Prix maximum d’acquisition arrêté': 'prix maximum saisi dans Foncier et négociation', 'Contact avec le propriétaire ou son représentant': 'un échange « Contact » dans la négociation',
    'Visite du terrain': 'un échange « Visite » dans la négociation', 'Offre transmise': 'une offre envoyée dans le tableau des offres, ou une « Offre » dans la chronologie', 'Prix et conditions négociés': 'une offre acceptée, ou un « Accord » dans la chronologie',
  };
  function autoCheck(op, c) { const f = AUTO[c.t]; return f && op ? !!f(op) : null; }
  function isDone(op, c) { const a = autoCheck(op, c); return a === null ? !!c.fait : a; }
  // Étape du projet = première phase non terminée (cahier § 29, correction 7) ; « Abandonné » est un état à part, avec motif.
  function etapeOf(op) {
    if (op.etape === 'abandonne') return { k: 'abandonne', t: 'Abandonné' };
    const i = op.phases.findIndex(p => p.statut !== 'terminee');
    return i < 0 ? { k: 'cloture', t: 'Clôturé' } : { k: PHASES[i].k, t: PHASES[i].t };
  }
  function progress(op) {
    let tot = 0, done = 0;
    op.phases.forEach(p => { tot += p.check.length + 1; done += p.check.filter(c => isDone(op, c)).length + (p.jalon ? 1 : 0); });
    op.taches.forEach(t => { tot++; if (t.fait) done++; });
    return { done, tot, pct: tot ? done / tot : 0 };
  }
  function phaseProgress(ph, op) { const tot = ph.check.length + 1; const done = ph.check.filter(c => op ? isDone(op, c) : c.fait).length + (ph.jalon ? 1 : 0); return done / tot; }

  /* tâches */
  function addTache(id, t) {
    const op = load().operations[id]; const x = { id: uid('t'), titre: t.titre, phase: t.phase || '', responsable: t.responsable || '', echeance: t.echeance || '', fait: false, cree: now() };
    op.taches.push(x); touchOp(id, 'Tâche ajoutée', x.titre); persist('Tâche ajoutée', `${op.nom} : ${x.titre}`, { operation: id }); return x;
  }
  function setTache(id, tid, patch) {
    const op = load().operations[id]; const x = op.taches.find(t => t.id === tid); Object.assign(x, patch);
    touchOp(id, patch.fait === true ? 'Tâche terminée' : patch.fait === false ? 'Tâche rouverte' : 'Tâche modifiée', x.titre); persist('Tâche', `${op.nom} : ${x.titre}`, { operation: id }); return x;
  }
  function delTache(id, tid) { const op = load().operations[id]; const x = op.taches.find(t => t.id === tid); op.taches = op.taches.filter(t => t.id !== tid); touchOp(id, 'Tâche supprimée', x ? x.titre : ''); persist('Tâche supprimée', op.nom, { operation: id }); }

  /* notes, documents */
  function addNote(id, texte) { const op = load().operations[id]; const n = { id: uid('n'), date: now(), texte }; op.notes.unshift(n); touchOp(id, 'Note ajoutée', texte.slice(0, 80)); persist('Note', op.nom, { operation: id }); return n; }
  // Documents : seules les métadonnées sont gardées en local (le fichier sera stocké dans Supabase Storage).
  function addDocument(id, doc) { const op = load().operations[id]; const x = { id: uid('d'), nom: doc.nom, type: doc.type || '', taille: doc.taille || null, statut: doc.statut || 'recu', phase: doc.phase || '', date: now(), historique: [{ date: now(), statut: doc.statut || 'recu' }] }; op.documents.unshift(x); touchOp(id, 'Document ajouté', x.nom); persist('Document', op.nom, { operation: id }); return x; }
  function setDocument(id, did, statut) { const op = load().operations[id]; const x = op.documents.find(d => d.id === did); x.statut = statut; x.historique.unshift({ date: now(), statut }); touchOp(id, 'Document : statut', `${x.nom} → ${statut}`); persist('Document', op.nom, { operation: id }); return x; }

  /* négociation */
  function setNego(id, patch) { const op = load().operations[id]; Object.assign(op.negociation, patch); touchOp(id, 'Négociation modifiée', Object.keys(patch).join(', ')); persist('Négociation', op.nom, { operation: id }); return op.negociation; }
  function addNegoEvent(id, e) {
    const op = load().operations[id]; const x = { id: uid('e'), date: e.date || now().slice(0, 10), type: e.type, montant: e.montant ?? null, par: e.par || '', texte: e.texte || '', saisi: now() };
    op.negociation.evenements.push(x); op.negociation.evenements.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.saisi < b.saisi ? -1 : 1);
    touchOp(id, 'Négociation : ' + (NEGO_TYPES.find(t => t[0] === x.type) || [0, x.type])[1], x.montant != null ? `${x.montant} €` : x.texte.slice(0, 60));
    persist('Négociation', op.nom, { operation: id }); return x;
  }
  /* foncier (cahier § 19) : maîtrise par parcelle, offres, compromis et acte ; les rappels sont des tâches du projet */
  const MAITRISE = [['non_contacte', 'Non contacté'], ['contacte', 'Contacté'], ['discussion', 'En discussion'], ['accord_principe', 'Accord de principe'], ['offre', 'Offre remise'], ['compromis', 'Compromis signé'], ['acquis', 'Acquis'], ['refus', 'Refus']];
  const OFFRE_STATUTS = [['brouillon', 'Brouillon'], ['envoyee', 'Envoyée'], ['acceptee', 'Acceptée'], ['refusee', 'Refusée'], ['contre_offre', 'Contre-offre'], ['expiree', 'Expirée']];
  const CONDITIONS = [['permis', 'Obtention d’un permis d’urbanisme ou d’urbanisation définitif, purgé de tout recours'], ['cu2', 'Obtention d’un certificat d’urbanisme n° 2 favorable'],
    ['sol', 'Adoption d’un schéma d’orientation local (terrain en ZACC)'], ['pollution', 'Absence de pollution du sol, ou coût de dépollution plafonné'], ['financement', 'Obtention du financement'],
    ['voisines', 'Acquisition des parcelles voisines nécessaires à l’assemblage'], ['comite', 'Validation par le comité d’investissement']];
  const COMPROMIS = [['date', 'Compromis signé'], ['dateLimiteCS', 'Date limite des conditions suspensives'], ['actePrevue', 'Acte prévu'], ['acteReelle', 'Acte signé']];
  function addDays(d, n) { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function nego(op) { const n = op.negociation; n.maitrise = n.maitrise || {}; n.offres = n.offres || []; n.compromis = n.compromis || {}; return n; }
  // Rappel = tâche du projet marquée « auto » ; mise à jour ou retirée quand la donnée change (jamais une tâche déjà faite).
  function rappel(op, key, titre, echeance) {
    const i = op.taches.findIndex(t => t.auto === key);
    if (!echeance) { if (i >= 0 && !op.taches[i].fait) op.taches.splice(i, 1); return; }
    if (i >= 0) { if (!op.taches[i].fait) Object.assign(op.taches[i], { titre, echeance }); return; }
    op.taches.push({ id: uid('t'), titre, phase: 'acquisition', responsable: '', echeance, fait: false, cree: now(), auto: key });
  }
  function setMaitrise(id, k, statut) { const op = load().operations[id]; nego(op).maitrise[k] = statut; touchOp(id, 'Maîtrise foncière', `${k} : ${(MAITRISE.find(m => m[0] === statut) || [0, statut])[1]}`); persist('Maîtrise foncière', op.nom, { operation: id }); }
  function saveOffre(id, o) {
    if (!o.date || !(+o.montant > 0)) throw new Error('Date et montant obligatoires');
    if (o.validite && o.validite < o.date) throw new Error('La validité ne peut pas précéder la date de l’offre');
    const op = load().operations[id]; const n = nego(op); const x = Object.assign({ statut: 'brouillon', conditions: [], autre: '', fichier: '' }, n.offres.find(y => y.id === o.id) || {}, clone(o), { id: o.id || uid('f'), montant: +o.montant });
    n.offres = n.offres.filter(y => y.id !== x.id).concat(x).sort((a, b) => a.date.localeCompare(b.date));
    const vive = ['brouillon', 'envoyee', 'contre_offre'].includes(x.statut);
    rappel(op, 'offre:' + x.id, `Offre du ${x.date.split('-').reverse().join('/')} : expire le ${(x.validite || '').split('-').reverse().join('/')}`, vive && x.validite ? addDays(x.validite, -7) : '');
    touchOp(id, o.id ? 'Offre modifiée' : 'Offre ajoutée', `${x.montant} € · ${(OFFRE_STATUTS.find(s => s[0] === x.statut) || [0, x.statut])[1]}`); persist('Offre', op.nom, { operation: id }); return x;
  }
  function delOffre(id, oid) { const op = load().operations[id]; const n = nego(op); n.offres = n.offres.filter(y => y.id !== oid); rappel(op, 'offre:' + oid, '', ''); touchOp(id, 'Offre supprimée', ''); persist('Offre', op.nom, { operation: id }); }
  function setCompromis(id, patch) {
    const op = load().operations[id]; const c = Object.assign(nego(op).compromis, patch);
    for (const [k, l] of COMPROMIS) if (k !== 'acteReelle' && k !== 'date') rappel(op, 'compromis:' + k, l, c[k] && !(k === 'actePrevue' && c.acteReelle) ? c[k] : '');
    touchOp(id, 'Compromis et acte', Object.keys(patch).join(', ')); persist('Compromis et acte', op.nom, { operation: id }); return c;
  }
  /* planning (cahier § 20 A) : 13 jalons par défaut, aucun délai imposé ; les dates saisies ailleurs (comité, offre, compromis, acte) sont reprises */
  const JALONS = [['comite', 'Comité d’investissement'], ['offre', 'Offre remise'], ['cu', 'Certificat d’urbanisme : demande puis réponse', 1], ['commune', 'Réunion de projet avec la commune'],
    ['sol', 'Schéma d’orientation local : lancement puis adoption', 1], ['compromis', 'Compromis signé'], ['depot', 'Dépôt de la demande de permis'], ['permis', 'Permis délivré'], ['recours', 'Fin du délai de recours'],
    ['cs', 'Réalisation des conditions suspensives'], ['acte', 'Acte d’acquisition'], ['travaux', 'Début des travaux'], ['commercialisation', 'Début de la commercialisation']];
  const JALON_STATUTS = [['a_venir', 'À venir'], ['en_cours', 'En cours'], ['fait', 'Fait'], ['en_retard', 'En retard'], ['na', 'Sans objet']];
  // Dates reprises d'autres onglets : [champ du jalon, valeur, libellé de la source]
  function jalonLiens(op, k) {
    const n = nego(op); const c = n.compromis; const of = n.offres.filter(o => o.statut !== 'brouillon')[0] || n.offres[0];
    if (k === 'comite') return op.dateComite ? [['prevue', op.dateComite, 'date de comité du projet']] : [];
    if (k === 'offre') return of ? [[of.statut === 'brouillon' ? 'prevue' : 'reelle', of.date, 'tableau des offres']].concat(of.statut === 'brouillon' ? [] : [['prevue', of.date, 'tableau des offres']]) : [];
    if (k === 'compromis') return c.date ? [['prevue', c.date, 'compromis et acte'], ['reelle', c.date, 'compromis et acte']] : [];
    if (k === 'cs') return c.dateLimiteCS ? [['prevue', c.dateLimiteCS, 'date limite des conditions suspensives']] : [];
    if (k === 'acte') return [c.actePrevue && ['prevue', c.actePrevue, 'acte prévu'], c.acteReelle && ['reelle', c.acteReelle, 'acte signé']].filter(Boolean);
    return [];
  }
  function jalons(op, opts = {}) {
    if (!op.jalons) { let prev = ''; op.jalons = JALONS.map(([k, nom, per]) => { const j = { id: uid('j'), k, nom, periode: !!per, prevue: '', fin: '', reelle: '', statut: '', responsable: '', depend: prev, note: '', doc: '', na: k === 'sol' && opts.zacc === false }; prev = j.id; return j; }); }
    for (const j of op.jalons) { j.lie = {}; for (const [f, v, src] of jalonLiens(op, j.k)) { j[f] = v; j.lie[f] = src; } }
    return op.jalons;
  }
  function jalonStatut(j, today = now().slice(0, 10)) { if (j.na) return 'na'; if (j.reelle) return 'fait'; if (j.statut === 'en_cours') return (j.fin || j.prevue) && (j.fin || j.prevue) < today ? 'en_retard' : 'en_cours'; return j.prevue && j.prevue < today ? 'en_retard' : 'a_venir'; }
  function dependants(op, jid) { const out = []; const walk = id => op.jalons.filter(j => j.depend === id).forEach(j => { if (!out.includes(j)) { out.push(j); walk(j.id); } }); walk(jid); return out; }
  function setJalonPlan(id, jid, patch, decaler) {
    const op = load().operations[id]; jalons(op); const j = op.jalons.find(x => x.id === jid); if (!j) return null;
    const old = j.prevue; Object.assign(j, patch); let n = 0;
    if (decaler && old && patch.prevue && old !== patch.prevue) { const dd = Math.round((new Date(patch.prevue) - new Date(old)) / 864e5);
      for (const x of dependants(op, jid)) if (!x.reelle && !(x.lie || {}).prevue) { if (x.prevue) { x.prevue = addDays(x.prevue, dd); n++; } if (x.fin) x.fin = addDays(x.fin, dd); } }
    touchOp(id, 'Planning', `${j.nom}${patch.prevue ? ' : prévu le ' + patch.prevue : ''}${n ? ` (${n} jalon(s) décalé(s))` : ''}`); persist('Planning', op.nom, { operation: id }); return { jalon: j, decales: n };
  }
  function addJalon(id, j) { const op = load().operations[id]; jalons(op); const x = { id: uid('j'), k: 'perso', nom: j.nom, periode: false, prevue: j.prevue || '', fin: '', reelle: '', statut: '', responsable: '', depend: j.depend || '', note: '', doc: '', na: false };
    op.jalons.push(x); touchOp(id, 'Jalon ajouté', x.nom); persist('Planning', op.nom, { operation: id }); return x; }
  function delJalon(id, jid) { const op = load().operations[id]; jalons(op); const x = op.jalons.find(j => j.id === jid); op.jalons.forEach(j => { if (j.depend === jid) j.depend = x.depend; }); op.jalons = op.jalons.filter(j => j.id !== jid); touchOp(id, 'Jalon supprimé', x ? x.nom : ''); persist('Planning', op.nom, { operation: id }); }
  function setAcq(id, i, patch) { const op = load().operations[id]; Object.assign(op.acquisition[i], patch); touchOp(id, 'Acquisition', `${op.acquisition[i].t} : ${patch.statut || 'note'}`); persist('Acquisition', op.nom, { operation: id }); return op.acquisition[i]; }

  /* simulations versionnées : photographie complète des entrées et résultats */
  function saveSimulation(id, sim) {
    const op = load().operations[id]; const n = op.simulations.length + 1;
    const x = Object.assign({ id: uid('s'), version: n, date: now(), label: sim.label || `Version ${n}` }, clone(sim));
    op.simulations.unshift(x); touchOp(id, 'Simulation enregistrée', `${x.label} · ${x.scenario} · ${x.methode}`);
    persist('Simulation enregistrée', `${op.nom} : ${x.label}`, { operation: id }); return x;
  }

  function deleteOperation(id) {
    const d = load(), op = d.operations[id]; if (!op) return;
    op.opportunites.forEach(oid => { const o = d.opportunites[oid]; if (o) { o.operationId = null; o.statut = 'qualifiee'; } });
    delete d.operations[id]; persist('Opération supprimée', op.nom);
  }

  /* sauvegarde manuelle : export / import JSON */
  function exportJSON() { return JSON.stringify(load(), null, 2); }
  function importJSON(s) { const d = JSON.parse(s); if (!d || typeof d !== 'object' || !d.opportunites || !d.operations) throw new Error('Fichier non reconnu'); mem = Object.assign(empty(), d); persist('Import d’une sauvegarde', ''); }

  /* reprise des anciennes « opportunités » (clé solum-opps, une parcelle par entrée) */
  function migrateLegacy(legacy, lookup) {
    const d = load(); if (d.migrated || !legacy) { return 0; }
    let n = 0; const map = { 'Repérée': 'nouvelle', 'Visitée': 'a_etudier', 'Contact propriétaire': 'negociation', 'Offre': 'negociation', 'Abandonnée': 'abandonnee' };
    for (const [k, v] of Object.entries(legacy)) {
      if (oppsOfParcelle(k).length) continue; const p = lookup(k); if (!p) continue;
      const o = createOpportunite({ parcelles: [p], source: 'reprise' }); o.statut = map[v.statut] || 'nouvelle'; o.note = v.note || ''; n++;
    }
    d.migrated = true; persist(n ? 'Reprise des anciennes opportunités' : '', `${n}`); return n;
  }

  /* ---------- présentations « Préparer le comité » (versions figées) ---------- */
  function comiteTarget(t) { const d = load(); return t.type === 'operation' ? d.operations[t.id] : d.opportunites[t.id]; }
  function saveComite(t, v) {
    const o = comiteTarget(t); if (!o) return null; o.comites = o.comites || [];
    const n = o.comites.length + 1;
    const x = Object.assign({ id: uid('c'), version: n, date: now(), label: v.label || `Comité v${n}` }, clone(v));
    o.comites.unshift(x);
    if (t.type === 'operation') touchOp(t.id, 'Présentation comité enregistrée', x.label + (x.demo ? ' · valeurs de démonstration' : ''));
    else { o.historique = o.historique || []; o.historique.unshift({ date: now(), action: 'Présentation comité enregistrée', detail: x.label }); }
    persist('Présentation comité enregistrée', `${o.nom} : ${x.label}`, t.type === 'operation' ? { operation: t.id } : { opportunite: t.id }); return x;
  }
  function comites(t) { const o = comiteTarget(t); return (o && o.comites) || []; }
  /* contacts et tâches (cahier § 10) */
  const CONTACT_TYPES = [['proprietaire', 'Propriétaire'], ['notaire', 'Notaire'], ['architecte', 'Architecte'], ['geometre', 'Géomètre'], ['bureau', 'Bureau d’études'],
    ['urbanisme', 'Service urbanisme communal'], ['agent', 'Agent immobilier'], ['apporteur', 'Apporteur d’affaires'], ['financier', 'Partenaire financier'], ['autre', 'Autre']];
  const DROITS = [['pp', 'Pleine propriété'], ['np', 'Nue-propriété'], ['us', 'Usufruit'], ['ind', 'Indivision']];
  const ECH_TYPES = [['appel', 'Appel'], ['email', 'E-mail'], ['courrier', 'Courrier'], ['rdv', 'Rendez-vous'], ['visite', 'Visite']];
  const ECH_RES = [['interesse', 'Intéressé'], ['rappeler', 'À rappeler'], ['refus', 'Refus'], ['sans_reponse', 'Pas de réponse']];
  function contacts() { const d = load(); d.contacts = d.contacts || {}; return Object.values(d.contacts).sort((a, b) => b.maj.localeCompare(a.maj)); }
  function contact(id) { return (load().contacts || {})[id] || null; }
  function contactNom(c) { return c ? (c.raisonSociale || [c.prenom, c.nom].filter(Boolean).join(' ') || 'Sans nom') : ''; }
  function saveContact(c) {
    if (!(c.nom || c.raisonSociale)) throw new Error('Nom ou raison sociale obligatoire');
    if (c.type === 'proprietaire' && !(c.rgpd && c.rgpd.source && c.rgpd.dateCollecte)) throw new Error('Pour un propriétaire, la source et la date de collecte sont obligatoires');
    const d = load(); d.contacts = d.contacts || {}; const id = c.id || uid('c');
    const x = Object.assign({ parcelles: [], dossiers: [], echanges: [], notes: '', rgpd: {} }, d.contacts[id] || { cree: now() }, clone(c), { id, maj: now() });
    d.contacts[id] = x; persist(c.id ? 'Contact modifié' : 'Contact créé', contactNom(x), { contact: id }); return x;
  }
  function deleteContact(id) { const d = load(); const c = (d.contacts || {})[id]; if (!c) return; delete d.contacts[id]; d.taches = (d.taches || []).filter(t => t.contact !== id); persist('Contact supprimé', contactNom(c)); }
  function addEchange(id, e) {
    const c = contact(id); const x = { id: uid('x'), type: e.type, date: e.date || now().slice(0, 10), resume: e.resume || '', resultat: e.resultat || '', auteur: e.auteur || '', dossier: e.dossier || '', saisi: now() };
    c.echanges.unshift(x); c.echanges.sort((a, b) => b.date.localeCompare(a.date)); c.maj = now();
    let t = null; if (e.prochaineAction) t = addTacheG({ titre: e.prochaineAction, echeance: e.echeance || '', contact: id, dossier: e.dossier || '' }, true);
    persist('Échange noté', `${contactNom(c)} : ${(ECH_TYPES.find(y => y[0] === x.type) || [0, x.type])[1]}`, { contact: id }); return { echange: x, tache: t };
  }
  // Tâches hors projet (liées à un contact ou à un dossier) ; les tâches de projet restent dans le projet.
  function tachesG() { const d = load(); d.taches = d.taches || []; return d.taches; }
  function addTacheG(t, silent) {
    const x = { id: uid('t'), titre: t.titre, description: t.description || '', echeance: t.echeance || '', priorite: t.priorite || 'normale', assigne: t.assigne || '', contact: t.contact || '', dossier: t.dossier || '', fait: false, cree: now() };
    tachesG().push(x); if (!silent) persist('Tâche ajoutée', x.titre); return x;
  }
  function setTacheG(tid, patch) { const x = tachesG().find(t => t.id === tid); if (!x) return null; Object.assign(x, patch); persist(patch.fait ? 'Tâche faite' : 'Tâche modifiée', x.titre); return x; }
  function delTacheG(tid) { const d = load(); d.taches = tachesG().filter(t => t.id !== tid); persist('Tâche supprimée', ''); }
  // Toutes les tâches, projet compris, au même format (page /taches et tableau de bord).
  function toutesTaches() {
    const d = load(); const out = tachesG().map(t => Object.assign({ src: 'g' }, t));
    for (const op of Object.values(d.operations)) for (const t of op.taches) out.push(Object.assign({ src: 'op', dossier: 'op:' + op.id, priorite: 'normale' }, t, { op: op.id }));
    return out;
  }

  /* veille et alertes (cahier § 8) : parcelles suivies avec empreinte datée, alertes dédoublonnées par clé */
  const ALERTE_TYPES = [['recherche', 'Nouvelle parcelle pour une recherche'], ['echeance', 'Échéance de veille'], ['maj', 'Données mises à jour'], ['changement', 'Changement sur une parcelle suivie']];
  function suivies() { const d = load(); d.suivies = d.suivies || {}; return Object.values(d.suivies).sort((a, b) => (a.echeance || '').localeCompare(b.echeance || '')); }
  function suivie(k) { return ((load().suivies) || {})[k] || null; }
  function suivre(k, o = {}) {
    const d = load(); d.suivies = d.suivies || {}; const mois = +o.duree || 6; const depuis = now().slice(0, 10);
    const x = Object.assign(d.suivies[k] || { capakey: k, depuis, empreinte: null, empreinteDate: null, derniereAlerte: null }, { commune: o.commune || (d.suivies[k] || {}).commune || '', raison: o.raison ?? (d.suivies[k] || {}).raison ?? '', duree: mois });
    x.echeance = addMonths(x.depuis, mois); d.suivies[k] = x; persist('Parcelle suivie', `${k} · ${mois} mois`); return x;
  }
  function addMonths(dd, n) { const x = new Date(dd + 'T12:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); }
  function prolonger(k, mois) { const x = suivie(k); if (!x) return null; x.duree = (+x.duree || 0) + mois; x.echeance = addMonths(x.depuis, x.duree); persist('Veille prolongée', `${k} : jusqu’au ${x.echeance}`); return x; }
  function arreterSuivi(k) { const d = load(); if (d.suivies && d.suivies[k]) { delete d.suivies[k]; persist('Suivi arrêté', k); } }
  function setEmpreinte(k, e, date) { const x = suivie(k); if (!x) return; x.empreinte = e; x.empreinteDate = date || now(); persist('Veille : empreinte', k); }
  function alertes() { const d = load(); d.alertes = d.alertes || []; return d.alertes; }
  // Une alerte par clé (type, parcelle, mise à jour) : la même cause ne crée jamais deux alertes.
  function alerter(a, silent) {
    const l = alertes(); if (a.cle && l.some(x => x.cle === a.cle)) return null;
    const x = Object.assign({ id: uid('a'), date: now(), lue: false, ignoree: false, detail: [] }, a); l.unshift(x);
    if (x.capakey && suivie(x.capakey)) suivie(x.capakey).derniereAlerte = x.date;
    if (!silent) persist('Alerte', x.titre); return x;
  }
  function marquerLues(ids, lue = true) { const s = new Set(ids); alertes().forEach(a => { if (s.has(a.id)) a.lue = lue; }); persist(lue ? 'Alertes lues' : 'Alertes non lues', `${ids.length}`); }
  function ignorerAlerte(id) { const a = alertes().find(x => x.id === id); if (!a) return; a.ignoree = true; a.lue = true; persist('Alerte ignorée', a.titre); }
  function echeancesVeille(today = now().slice(0, 10)) {
    const out = []; for (const s of suivies()) if (s.echeance && s.echeance <= today) { const a = alerter({ type: 'echeance', cle: `echeance|${s.capakey}|${s.echeance}`, capakey: s.capakey, commune: s.commune, titre: `Parcelle ${s.capakey} à réexaminer`, texte: `Suivie depuis le ${s.depuis.split('-').reverse().join('/')}, durée de ${s.duree} mois atteinte le ${s.echeance.split('-').reverse().join('/')}.`, source: 'Veille Terralis' }, true); if (a) out.push(a); }
    if (out.length) persist('Échéances de veille', `${out.length}`); return out;
  }
  function nonLues() { return alertes().filter(a => !a.lue && !a.ignoree).length; }

  /* bibliothèque de ratios sourcés (cahier § 11) */
  function ratios() { const d = load(); d.ratios = d.ratios || {}; return Object.values(d.ratios).sort((a, b) => b.maj.localeCompare(a.maj)); }
  function saveRatios(r) {
    if (!r.nom || !r.source || !r.date) throw new Error('Nom, source et date sont obligatoires');
    const d = load(); d.ratios = d.ratios || {}; const id = r.id || uid('r');
    const x = Object.assign({}, d.ratios[id] || { cree: now() }, clone(r), { id, maj: now() }); d.ratios[id] = x;
    persist(r.id ? 'Jeu de ratios modifié' : 'Jeu de ratios créé', x.nom); return x;
  }
  function deleteRatios(id) { const d = load(); const x = (d.ratios || {})[id]; if (!x) return; delete d.ratios[id]; persist('Jeu de ratios supprimé', x.nom); }
  function profil() { return Object.assign({ societe: '' }, load().profil || {}); }
  function setProfil(p) { const d = load(); d.profil = Object.assign(profil(), p); persist('Profil de société modifié', Object.keys(p).join(', ')); return d.profil; }

  g.TerralisDB = { ALERTE_TYPES, suivies, suivie, suivre, prolonger, arreterSuivi, setEmpreinte, alertes, alerter, marquerLues, ignorerAlerte, echeancesVeille, nonLues, JALONS, JALON_STATUTS, jalons, jalonStatut, dependants, setJalonPlan, addJalon, delJalon, MAITRISE, OFFRE_STATUTS, CONDITIONS, COMPROMIS, nego, setMaitrise, saveOffre, delOffre, setCompromis, load, onChange, useBackend, lastSave: () => lastSave, OPP_STATUTS, ETAPES, PHASES, CONTACT_TYPES, DROITS, ECH_TYPES, ECH_RES, contacts, contact, contactNom, saveContact, deleteContact, addEchange, tachesG, addTacheG, setTacheG, delTacheG, toutesTaches, ratios, saveRatios, deleteRatios, etapeOf, isDone, autoCheck, AUTO_AIDE, ACQ_ITEMS, ACQ_STATUTS, NEGO_TYPES, statutLabel, phaseTitle,
    upsertParcelle, parcelle, oppsOfParcelle, createOpportunite, updateOpportunite, addParcellesToOpportunite, removeParcelle, deleteOpportunite,
    createOperation, addOpportuniteToOperation, operationParcelles, updateOperation, setCheck, setJalon, setPhase, progress, phaseProgress,
    addTache, setTache, delTache, addNote, addDocument, setDocument, setNego, addNegoEvent, setAcq, saveSimulation, deleteOperation,
    saveComite, comites, profil, setProfil, exportJSON, importJSON, migrateLegacy, _reset: () => { mem = empty(); persist(); } };
})(typeof window !== 'undefined' ? window : globalThis);
