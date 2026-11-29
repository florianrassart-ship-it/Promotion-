// Terralis · base en ligne (Supabase) : comptes, société, espace de travail versionné (migration 0004).
// Appels HTTP directs aux API Supabase (Auth et PostgREST) : aucune bibliothèque externe.
// Tant que l'adresse du projet et sa clé publique ne sont pas renseignées, rien n'est envoyé nulle part.
export function client(cfg, opts = {}) {
  const f = opts.fetch || fetch.bind(globalThis); const store = opts.store; const KEY = 'terralis-cloud-session';
  const base = String(cfg.url || '').replace(/\/+$/, ''); const anon = cfg.anon;
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(base) && !opts.anyUrl) throw new Error('Adresse attendue : https://<projet>.supabase.co');
  if (!anon) throw new Error('Clé publique (anon) manquante');
  let session = store ? store.get(KEY, null) : null;
  const save = s => { session = s; if (store) store.set(KEY, s); };
  async function call(path, { method = 'GET', body, auth = true, headers = {} } = {}) {
    if (auth && session && session.expires_at && session.expires_at * 1000 < Date.now() + 30000) await refresh();
    const h = { apikey: anon, 'Content-Type': 'application/json', ...headers };
    h.Authorization = 'Bearer ' + (auth && session ? session.access_token : anon);
    const r = await f(base + path, { method, headers: h, body: body == null ? undefined : JSON.stringify(body) });
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = t; }
    if (!r.ok) { const e = new Error((j && (j.message || j.msg || j.error_description || j.error)) || `HTTP ${r.status}`); e.status = r.status; e.code = j && j.code; throw e; }
    return j;
  }
  const sess = j => ({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600), user: j.user ? { id: j.user.id, email: j.user.email } : null });
  async function refresh() { if (!session || !session.refresh_token) throw new Error('Session expirée'); const j = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token }, auth: false }); save(sess(j)); }
  return {
    get session() { return session; },
    async inscrire(email, password) { const j = await call('/auth/v1/signup', { method: 'POST', body: { email, password }, auth: false }); if (j && j.access_token) save(sess(j)); return { confirmer: !(j && j.access_token) }; },
    async connecter(email, password) { save(sess(await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password }, auth: false }))); return session.user; },
    async deconnecter() { try { await call('/auth/v1/logout', { method: 'POST' }); } catch (e) { } save(null); },
    async societes() { return (await call('/rest/v1/membres?select=organisation_id,role,organisations(nom)&user_id=eq.' + encodeURIComponent(session.user.id))).map(m => ({ id: m.organisation_id, role: m.role, nom: m.organisations ? m.organisations.nom : '' })); },
    async creerSociete(nom) { return call('/rest/v1/rpc/creer_organisation', { method: 'POST', body: { p_nom: nom } }); },
    async lire(org) { const l = await call('/rest/v1/espaces?select=donnees,version,maj_le&organisation_id=eq.' + encodeURIComponent(org)); return l && l[0] ? l[0] : { donnees: null, version: 0 }; },
    // Enregistre si personne n'a écrit depuis `version` ; sinon erreur e.conflit = true.
    async ecrire(org, donnees, version) {
      try { return await call('/rest/v1/rpc/enregistrer_espace', { method: 'POST', body: { p_org: org, p_donnees: donnees, p_version: version } }); }
      catch (e) { if (e.code === '40001' || /conflit/.test(e.message)) e.conflit = true; throw e; }
    },
    async marquerLue(org, alerte) { return call('/rest/v1/alertes_lues', { method: 'POST', body: { organisation_id: org, user_id: session.user.id, alerte_id: alerte }, headers: { Prefer: 'resolution=ignore-duplicates' } }); },
  };
}
// Synchronisation : l'application continue d'écrire localement ; chaque changement est envoyé, regroupé, au serveur.
export function synchro(c, org, DB, opts = {}) {
  let version = opts.version || 0, timer = null, enCours = false, attente = false, etat = 'a_jour';
  const notify = s => { etat = s; if (opts.onState) opts.onState(s); };
  async function envoyer() {
    if (enCours) { attente = true; return; } enCours = true; notify('envoi');
    try { version = await c.ecrire(org, JSON.parse(DB.exportJSON()), version); notify('a_jour'); }
    catch (e) { notify(e.conflit ? 'conflit' : 'erreur'); if (opts.onError) opts.onError(e); }
    finally { enCours = false; if (attente) { attente = false; envoyer(); } }
  }
  DB.onChange(() => { if (etat === 'conflit') return; clearTimeout(timer); timer = setTimeout(envoyer, opts.delai ?? 1500); });
  return { envoyer, get version() { return version; }, get etat() { return etat; }, async recharger() { const r = await c.lire(org); if (r.donnees) DB.importJSON(JSON.stringify(r.donnees)); version = r.version; notify('a_jour'); return r; } };
}
