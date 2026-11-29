// Terralis · écran « Recherche par critères » (prospection automatique sur une commune wallonne).
// Les calculs sont dans prospect.js ; cet écran affiche critères, progression, résultats,
// recommandation de programme et analyse complète enchaînée. `app` est fourni par index.html.
import * as PR from './prospect.js';

let app = null, COMS = null, RES = null, RUN = null, ANA = {}, openRow = null, showExcl = false;
const KEY = 'terralis-prospect', KEY_LAST = 'terralis-prospect-last', KEY_SAVED = 'terralis-recherches';
const PROG = { A: 'Maisons', B: 'Appartements', C: 'Lots à bâtir', D: 'Transformation' };

const $ = (s, r = document) => r.querySelector(s);
const pc = v => v == null ? '<span class="badge st-check plain">À confirmer</span>' : Math.round(v * 100) + ' %';

function crit() { return Object.assign({}, PR.DEFAUTS, app.store.get(KEY, {})); }
function saveCrit(c) { app.store.set(KEY, c); }

export async function render(el, a) {
  app = a;
  const { esc, ic } = app;
  if (!RES) { const last = app.store.get(KEY_LAST, null); if (last && last.resultats) { RES = last; ANA = last.analyses || {}; } }
  el.innerHTML = app.head('Recherche par critères', 'Trouvez automatiquement les terrains à bon potentiel dans une commune wallonne, avec une recommandation de programme pour chacun. Données officielles du SPW, interrogées en direct.') +
    `<div class="card" id="crCard" style="margin-bottom:16px"></div><div id="crRun"></div><div id="crOut"></div>`;
  drawCrit();
  drawOut();
  if (!COMS) {
    try { COMS = await PR.communes(); drawCrit(); }
    catch (e) { COMS = []; $('#crCard').insertAdjacentHTML('beforeend', `<div class="alert bad" style="margin-top:12px">Liste des communes indisponible (${esc(e.message)}). La recherche fonctionne sur le site en ligne, via son relais vers le SPW.</div>`); }
  }
}

function comName(ins) { const c = (COMS || []).find(c => c.ins === ins); return c ? c.nom : ins; }

function drawCrit() {
  const { esc, ic } = app; const c = crit(); const el = $('#crCard'); if (!el) return;
  const saved = app.store.get(KEY_SAVED, []);
  const num = (id, label, v, unit, attrs = '') => `<div class="field"><label for="${id}">${label} <span class="faint">${unit}</span></label><input id="${id}" type="number" value="${v ?? ''}" ${attrs}></div>`;
  el.innerHTML = `<div class="card-h"><h3>Vos critères</h3>${COMS === null ? '<span class="small muted">Chargement des communes…</span>' : ''}</div>
  <form id="crF">
  <div class="grid3">
    <div>
      <div class="field"><label for="crCom">Commune</label>
        <input id="crCom" list="crComL" placeholder="Ex. Gembloux" autocomplete="off" value="${esc(c.ins ? comName(c.ins) : '')}">
        <datalist id="crComL">${(COMS || []).map(x => `<option value="${esc(x.nom)}">${x.n.toLocaleString('fr-BE')} parcelles</option>`).join('')}</datalist></div>
      <div class="field"><label>Zones au plan de secteur</label>
        ${Object.entries(PR.ZONES).map(([k, v]) => `<label class="chk"><input type="checkbox" data-z="${k}" ${c.zones.includes(k) ? 'checked' : ''}> ${esc(v)}</label>`).join('')}</div>
      ${num('crPZ', 'Part minimale dans ces zones', c.partZone, '%', 'min="0" max="100" step="5"')}
    </div>
    <div>
      ${num('crSmin', 'Surface minimale', c.surfMin, 'm²', 'min="0" step="100"')}
      ${num('crSmax', 'Surface maximale', c.surfMax, 'm²', 'min="0" step="500"')}
      ${num('crB', 'Emprise bâtie maximale', c.batiMax, '% de la parcelle', 'min="0" max="100" step="5"')}
      ${num('crF0', 'Façade minimale sur voirie', c.facadeMin, 'm (0 = sans condition)', 'min="0" step="1"')}
      <label class="chk"><input type="checkbox" id="crAE" ${c.exclAleaE ? 'checked' : ''}> Exclure l'aléa d'inondation élevé</label>
      <label class="chk"><input type="checkbox" id="crAM" ${c.exclAleaM ? 'checked' : ''}> Exclure aussi l'aléa moyen</label>
      <label class="chk"><input type="checkbox" id="crBD" ${c.exclBdes ? 'checked' : ''}> Exclure les parcelles à démarches sol (BDES)</label>
      <label class="chk"><input type="checkbox" id="crLT" ${c.exclLot ? 'checked' : ''}> Exclure les parcelles dans un permis d'urbanisation</label>
    </div>
    <div>
      <div class="field"><label>Programmes envisagés</label>
        ${Object.entries(PROG).map(([k, v]) => `<label class="chk"><input type="checkbox" data-p="${k}" ${c.programmes.includes(k) ? 'checked' : ''}> ${v}</label>`).join('')}</div>
      ${num('crD', 'Densité maximale acceptée', c.densMax, 'logements/ha, votre hypothèse', 'min="0" step="5"')}
      <div class="field"><label for="crN">Parcelles vérifiées en détail</label>
        <select id="crN">${[50, 150, 300, 500].map(n => `<option ${n === c.maxDetail ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <p class="xs faint" style="margin:8px 0 0">Les plus grandes surfaces dans vos zones sont vérifiées d'abord (bâtiments, inondation, sol, permis). Plus le nombre est élevé, plus la recherche est longue.</p>
    </div>
  </div>
  <div class="row" style="margin-top:16px"><button id="crGo" ${RUN ? 'disabled' : ''}>${ic('search')}Lancer la recherche</button><button type="button" class="ghost" id="crSave">${ic('book')}Enregistrer cette recherche</button><button type="button" class="quiet" id="crReset">Critères par défaut</button></div>
  </form>
  ${saved.length ? `<hr class="sep"><p class="small muted" style="margin:0 0 6px">Recherches enregistrées</p><div class="row">${saved.map((s, i) => `<span class="badge plain" style="padding:0;gap:0;background:var(--subtle);border-color:var(--line)"><button type="button" class="quiet sm" data-rs="${i}" title="Relancer avec ces critères">${esc(s.nom)}</button><button type="button" class="quiet icon sm" data-rd="${i}" aria-label="Supprimer ${esc(s.nom)}">${ic('x')}</button></span>`).join('')}</div>` : ''}`;
  $('#crF').onsubmit = e => { e.preventDefault(); const c2 = read(); if (c2) lancer(c2); };
  $('#crSave').onclick = () => { const c2 = read(); if (!c2) return; const nom = prompt0(c2); const list = app.store.get(KEY_SAVED, []); list.push({ nom, criteres: c2, date: new Date().toISOString() }); app.store.set(KEY_SAVED, list); app.toast('Recherche enregistrée'); drawCrit(); };
  $('#crReset').onclick = () => { saveCrit({ ins: crit().ins }); drawCrit(); };
  el.querySelectorAll('[data-rs]').forEach(b => b.onclick = () => { const s = app.store.get(KEY_SAVED, [])[+b.dataset.rs]; if (!s) return; saveCrit(s.criteres); drawCrit(); lancer(s.criteres); });
  el.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => { const l = app.store.get(KEY_SAVED, []); l.splice(+b.dataset.rd, 1); app.store.set(KEY_SAVED, l); drawCrit(); });
}
// Nom automatique d'une recherche enregistrée : commune, surface, zones.
function prompt0(c) { return `${comName(c.ins)} · ≥ ${c.surfMin.toLocaleString('fr-BE')} m² · ${c.zones.map(z => ({ H01: 'habitat', H02: 'habitat rural', D01: 'ZACC', A01: 'éco. mixte' })[z]).join(', ')}`; }

function read() {
  const v = id => parseFloat($(id).value), nm = $('#crCom').value.trim();
  const com = (COMS || []).find(x => x.nom.toLowerCase() === nm.toLowerCase()) || (COMS || []).find(x => PR_fold(x.nom) === PR_fold(nm));
  if (!com) { $('#crCom').setCustomValidity('Choisissez une commune de la liste'); $('#crCom').reportValidity(); $('#crCom').oninput = e => e.target.setCustomValidity(''); return null; }
  const c = { ins: com.ins, zones: [...document.querySelectorAll('[data-z]:checked')].map(x => x.dataset.z), partZone: v('#crPZ') || 0,
    surfMin: v('#crSmin') || 0, surfMax: v('#crSmax') || 1e9, batiMax: Number.isFinite(v('#crB')) ? v('#crB') : 100, facadeMin: v('#crF0') || 0,
    exclAleaE: $('#crAE').checked, exclAleaM: $('#crAM').checked, exclBdes: $('#crBD').checked, exclLot: $('#crLT').checked,
    programmes: [...document.querySelectorAll('[data-p]:checked')].map(x => x.dataset.p), densMax: v('#crD') || null, maxDetail: +$('#crN').value };
  if (!c.zones.length) { app.toast('Cochez au moins une zone du plan de secteur'); return null; }
  saveCrit(c); return c;
}
const PR_fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

async function lancer(c) {
  const { esc } = app;
  if (RUN) return; RUN = true; ANA = {}; openRow = null;
  const box = $('#crRun'); const go = $('#crGo'); if (go) go.disabled = true;
  const show = (t, p) => { if (box) box.innerHTML = `<div class="card" style="margin-bottom:16px"><p class="small" style="margin:0 0 8px"><b>${esc(comName(c.ins))}</b> · ${esc(t)}</p><span class="prog" style="width:100%"><i style="width:${Math.round(p * 100)}%"></i></span></div>`; };
  show('Démarrage…', 0);
  try {
    RES = await PR.rechercher(c, { onStep: show, Calc: app.Calc, H: app.hyp() });
    RES.commune = comName(c.ins); RES.hypDemo = app.hypDemo();
    persist();
    box.innerHTML = '';
  } catch (e) { box.innerHTML = `<div class="alert bad" style="margin-bottom:16px">La recherche n'a pas abouti : ${esc(e.message)}. Les services du SPW sont interrogés en direct ; réessayez dans un instant.</div>`; }
  RUN = null; if ($('#crGo')) $('#crGo').disabled = false; drawOut();
}
// Dernier résultat gardé dans ce navigateur (sans les contours, pour rester léger).
function persist() { try { app.store.set(KEY_LAST, { ...RES, resultats: RES.resultats.map(({ rings, ...r }) => r), analyses: ANA }); } catch (e) {} }

function drawOut() {
  const { esc, ic, eur, m2 } = app; const el = $('#crOut'); if (!el) return;
  if (!RES) { el.innerHTML = `<div class="card empty">${ic('filter')}<h3>Aucune recherche lancée</h3><p>Choisissez une commune et vos critères, puis lancez la recherche. Les grandes communes (plus de 50 000 parcelles) prennent environ une minute.</p></div>`; return; }
  const E = RES.entonnoir, all = RES.resultats, ok = all.filter(r => !r.exclu.length), ex = all.filter(r => r.exclu.length);
  const fun = [['Parcelles de la commune', E.commune, 'plan parcellaire 2025'], [`Surface entre ${RES.criteres.surfMin.toLocaleString('fr-BE')} et ${RES.criteres.surfMax.toLocaleString('fr-BE')} m²`, E.surface, 'surface calculée'],
    [`Au moins ${RES.criteres.partZone} % dans vos zones`, E.zone, 'plan de secteur'], ['Vérifiées en détail', E.verifiees, 'bâti, inondation, sol, permis, façade'], ['Retenues', E.retenues, 'tous vos critères']];
  const fmx = Math.max(1, ...fun.map(f => f[1]));
  const list = showExcl ? all : ok;
  const analysed = Object.keys(ANA).length;
  el.innerHTML = `<div class="grid2" style="margin-bottom:16px">
   <div class="card"><div class="card-h"><h3>${esc(RES.commune || '')} : ${E.retenues} terrain${E.retenues > 1 ? 's' : ''} retenu${E.retenues > 1 ? 's' : ''}</h3><span class="xs faint">${new Date(RES.date).toLocaleString('fr-BE')}</span></div>
    <table class="funnel">${fun.map(([l, n, g]) => `<tr class="${n ? '' : 'zero'}"><td class="small">${esc(l)} <span class="xs faint">${g}</span></td><td style="width:40%"><span class="fbar" style="width:${(n / fmx * 100).toFixed(1)}%"></span></td><td class="n">${n.toLocaleString('fr-BE')}</td></tr>`).join('')}</table>
    ${RES.avertissements.map(a => `<div class="alert warn" style="margin-top:10px">${esc(a)}</div>`).join('')}</div>
   <div class="card"><h3>Comment lire les résultats</h3><ul class="small muted" style="margin:0;padding-left:18px">
    <li><b>Score sur 100</b> : même barème que la zone test (zone d'habitat, surface, part bâtie, façade, inondation, sol). Le détail s'ouvre en cliquant sur une ligne.</li>
    <li><b>Programme recommandé</b> : celui qui dégage le prix de terrain le plus élevé avec vos hypothèses du simulateur (marge sur chiffre d'affaires), parmi les programmes cochés et sous votre densité maximale.</li>
    <li><b>Parts</b> (zone, bâti, inondation) : estimées sur une grille d'une centaine de points dans la parcelle. <b>Façade</b> : longueur du contour qui borde un espace non cadastré, en général la voirie.</li>
    <li><b>Analyse complète</b> : interroge les 14 couches de l'analyse rapide et classe le terrain selon ce qui en ressort.</li></ul></div></div>
  ${RES.hypDemo ? `<div class="alert warn" style="margin-bottom:16px"><span><b>Prix maximum calculés avec des hypothèses de démonstration.</b> Appliquez un jeu de ratios sourcés dans la <a href="#bibliotheque">Bibliothèque</a>, puis relancez la recherche.</span></div>` : ''}
  <div class="card" style="margin-bottom:16px"><div class="card-h"><h3>Terrains à bon potentiel</h3><div class="row">
    <button class="sm" id="crAna" ${!ok.length ? 'disabled' : ''}>${ic('scan')}Analyse complète des ${Math.min(10, ok.length)} premiers</button>
    <button class="ghost sm" id="crCsv">${ic('doc')}Exporter (CSV)</button>
    ${ex.length ? `<label class="chk small" style="min-height:0"><input type="checkbox" id="crEx" ${showExcl ? 'checked' : ''}> Afficher les ${ex.length} exclues</label>` : ''}</div></div>
   ${list.length ? `<div class="scroll"><table class="prospect"><thead><tr><th>#</th><th>Parcelle</th><th class="n">Surface</th><th class="n">Dans vos zones</th><th class="n">Bâti</th><th class="n">Façade</th><th>Points d'attention</th><th>Score</th><th>Recommandation</th><th class="n">Prix max terrain</th><th>Analyse complète</th></tr></thead>
   <tbody>${list.map((r, i) => row(r, i)).join('')}</tbody></table></div>` : `<p class="muted small">Aucun terrain ne répond à tous vos critères. Élargissez la surface, la part bâtie ou les zones.</p>`}
   <p class="xs faint" style="margin:10px 0 0">Sources consultées en direct : ${RES.sources.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.nom)}</a>`).join(' · ')}. Surfaces calculées sur le plan, pas la contenance légale. Données indicatives : seul un certificat d'urbanisme engage la commune.</p></div>
  ${analysed ? synthese() : ''}`;
  el.querySelectorAll('tr[data-k]').forEach(tr => tr.onclick = e => { if (e.target.closest('button,a,input')) return; openRow = openRow === tr.dataset.k ? null : tr.dataset.k; drawOut(); });
  el.querySelectorAll('[data-act]').forEach(b => b.onclick = () => action(b.dataset.act, b.dataset.k));
  if ($('#crEx')) $('#crEx').onchange = e => { showExcl = e.target.checked; drawOut(); };
  $('#crCsv').onclick = () => app.saveFile(`terralis-prospection-${PR_fold(RES.commune).replace(/\s+/g, '-')}-${RES.date.slice(0, 10)}.csv`, new Blob(['﻿' + PR.csv(RES)], { type: 'text/csv;charset=utf-8' }));
  if ($('#crAna')) $('#crAna').onclick = () => analyser(ok.slice(0, 10).map(r => r.k));
}

function attention(r) {
  const b = [];
  const B = (cls, t, title = '') => `<span class="badge ${cls}" ${title ? `title="${app.esc(title)}"` : ''}>${t}</span>`;
  if (r.aleaE > 0.05) b.push(B('st-bad', 'Aléa élevé')); else if (r.aleaM > 0.05) b.push(B('st-check', 'Aléa moyen')); else if (r.aleaF > 0.05) b.push(B('st-calc', 'Aléa faible'));
  if (r.bdes === 1) b.push(B('st-check', 'BDES'));
  if (r.lot && r.lot.length) b.push(B('st-check', 'Permis d\'urbanisation', r.lot.map(l => l.code).join(', ')));
  if (r.sol && r.sol.length) b.push(B('st-check', 'SOL', r.sol.map(l => l.code).join(', ')));
  if (r.zacc > 0.05) b.push(B('st-check', 'ZACC'));
  if (r.aConfirmer.length) b.push(B('st-check', 'À confirmer', r.aConfirmer.join(', ')));
  if (r.exclu.length) b.push(B('st-bad', 'Exclue', r.exclu.join(', ')));
  return b.join(' ') || '<span class="faint small">Aucun</span>';
}
function recTxt(r) {
  if (!r.rec) return '–';
  if (!r.rec.ok) return `<span class="small muted">${app.esc(r.rec.motif)}</span>`;
  return `<b>${app.esc(r.rec.nom)}</b><br><span class="small muted">${r.rec.n} ${app.esc(r.rec.unit)}${r.rec.densite != null ? ` · ${r.rec.densite} log./ha` : ''}</span>`;
}
function row(r, i) {
  const { esc, ic, eur, m2 } = app; const a = ANA[r.k];
  const main = `<tr data-k="${esc(r.k)}" class="${openRow === r.k ? 'on' : ''}" style="cursor:pointer${r.exclu.length ? ';opacity:.6' : ''}">
   <td class="n faint">${i + 1}</td>
   <td><b>${esc(r.k)}</b><br><span class="xs faint">${esc(r.div || '')}${r.sect ? ' · section ' + esc(r.sect) : ''}</span></td>
   <td class="n">${m2(r.A)}</td><td class="n">${pc(r.zSel)}<br><span class="xs faint">${esc((r.zones || []).join(', '))}</span></td><td class="n">${pc(r.bratio)}</td><td class="n">${r.front == null ? pc(null) : r.front + ' m'}</td>
   <td>${attention(r)}</td><td><span class="score"><i style="--v:${r.score}%"></i>${r.score}</span><br><span class="xs faint">${r.potentiel}</span></td>
   <td>${recTxt(r)}</td><td class="n">${r.rec && r.rec.ok ? `<b>${eur(r.rec.L)}</b><br><span class="xs faint">${eur(r.rec.Lm2)}/m²</span>` : '–'}</td>
   <td>${a ? (a.busy ? '<span class="small muted">En cours…</span>' : a.err ? `<span class="badge st-bad">Échec</span>` : `<span class="badge ${a.v.cls}">${esc(a.v.t)}</span>`) : `<button class="ghost sm" data-act="ana" data-k="${esc(r.k)}">${ic('scan')}Analyser</button>`}</td></tr>`;
  return main + (openRow === r.k ? detail(r) : '');
}
function detail(r) {
  const { esc, ic, eur, m2 } = app; const a = ANA[r.k];
  return `<tr class="detail"><td colspan="11" style="background:var(--subtle)"><div class="grid3" style="padding:8px 4px">
   <div><p class="group-t" style="margin-top:0">Score : ${r.score} / 100</p><table>${r.parts.map(([l, v]) => `<tr><td class="small">${esc(l)}</td><td class="n ${v < 0 ? 'neg' : 'pos'}">${v > 0 ? '+' : ''}${v}</td></tr>`).join('')}</table></div>
   <div><p class="group-t" style="margin-top:0">Recommandation de développement</p>${r.rec && r.rec.ok ? `<p style="margin:0 0 6px"><b>${esc(r.rec.nom)}</b> : ${r.rec.n} ${esc(r.rec.unit)}${r.rec.densite != null ? `, ${r.rec.densite} logements/ha sur la partie habitat` : ''}. Prix maximum du terrain : <b>${eur(r.rec.L)}</b> (${eur(r.rec.Lm2)}/m²).</p>
     <ul class="small muted" style="margin:0 0 6px;padding-left:18px">${r.rec.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
     ${r.rec.autres.length ? `<p class="xs faint" style="margin:0">Autres programmes : ${r.rec.autres.map(o => `${esc(o.nom)} (${o.n} ${esc(o.unit)}, ${o.L > 0 ? eur(o.L) : 'non rentable'})`).join(' · ')}</p>` : ''}` : `<p class="small muted">${esc(r.rec ? r.rec.motif : '')}</p>`}
     <p class="xs faint" style="margin:6px 0 0">Calcul du simulateur Terralis avec vos hypothèses actuelles, marge sur chiffre d'affaires. À affiner dans le bilan.</p></div>
   <div><p class="group-t" style="margin-top:0">Contraintes relevées</p><ul class="small" style="margin:0;padding-left:18px">
     <li>Bâtiments cadastraux : ${r.nbld == null ? 'à confirmer' : `${r.nbld}, environ ${m2(r.built)} au sol`}</li>
     <li>Inondation : ${r.aleaE == null ? 'à confirmer' : [r.aleaE > 0 && `élevé ${Math.round(r.aleaE * 100)} %`, r.aleaM > 0 && `moyen ${Math.round(r.aleaM * 100)} %`, r.aleaF > 0 && `faible ${Math.round(r.aleaF * 100)} %`].filter(Boolean).join(', ') || 'aucun aléa'}</li>
     <li>État des sols : ${r.bdes == null ? 'à confirmer' : r.bdes === 1 ? `inscrite à la BDES${r.bdesUrl ? ` (<a href="${esc(app.safeUrl(r.bdesUrl))}" target="_blank" rel="noopener">fiche</a>)` : ''}` : 'pas inscrite à la BDES (ne remplace pas un extrait conforme)'}</li>
     <li>Permis d'urbanisation : ${r.lot == null ? 'à confirmer' : r.lot.length ? r.lot.map(l => `${l.lien ? `<a href="${esc(app.safeUrl(l.lien))}" target="_blank" rel="noopener">${esc(l.code)}</a>` : esc(l.code)}${l.statut ? ` (${esc(String(l.statut).toLowerCase())})` : ''}`).join(', ') + ' : prescriptions à lire' : 'aucun'}</li>
     <li>SOL / ancien PCA : ${r.sol == null ? 'à confirmer' : r.sol.length ? r.sol.map(l => `${l.lien ? `<a href="${esc(app.safeUrl(l.lien))}" target="_blank" rel="noopener">${esc(l.code)}</a>` : esc(l.code)}${l.libelle ? ` « ${esc(l.libelle)} »` : ''}`).join(', ') : 'aucun'}</li>
     ${r.zacc > 0 ? `<li>ZACC sur ${Math.round(r.zacc * 100)} % : mise en œuvre préalable (CoDT, art. D.II.42)</li>` : ''}</ul>
     ${a && a.v ? `<div class="alert ${a.v.cls === 'st-bad' ? 'bad' : a.v.cls === 'st-ok' ? 'info' : 'warn'}" style="margin-top:8px"><span><b>${esc(a.v.t)}</b> : ${esc(a.v.d)}</span></div><ul class="small muted" style="margin:6px 0 0;padding-left:18px">${a.items.slice(0, 6).map(i => `<li>${esc(i.texte)}</li>`).join('')}</ul>` : ''}
     ${a && a.err ? `<div class="alert bad" style="margin-top:8px">${esc(a.err)}</div>` : ''}</div>
  </div><div class="row" style="padding:0 4px 6px">
   <button class="sm" data-act="fiche" data-k="${esc(r.k)}">${ic('scan')}Ouvrir l'analyse complète</button>
   <button class="ghost sm" data-act="simu" data-k="${esc(r.k)}">${ic('chart')}Simuler dans le bilan</button>
   <button class="ghost sm" data-act="carte" data-k="${esc(r.k)}">${ic('map')}Voir sur la carte</button>
   ${(() => { const o = app.DB.oppsOfParcelle(r.k); return o.length ? `<a class="btn ghost sm" href="#pipeline/${esc(o[0].id)}">${ic('book')}${esc(o[0].nom)}</a>` : `<button class="ghost sm" data-act="opp" data-k="${esc(r.k)}">${ic('book')}Enregistrer comme opportunité</button>`; })()}
  </div></td></tr>`;
}

function record(r) {
  const a = ANA[r.k];
  return { capakey: r.k, libelle: r.k, commune: RES.commune || '', surface: r.A, adresse: '', zone: (r.zones || [])[0] || '', origine: 'prospection-criteres',
    source: 'Recherche par critères, SPW en direct (CADMAP 2025, PDS, ALEA_INOND, BDES, LOT, SOL)', date: RES.date.slice(0, 10),
    snap: { hab: r.hab, zacc: r.zacc, built: r.built, front: r.front, aleaE: r.aleaE, aleaM: r.aleaM, bdes: r.bdes, score: r.score, lot: (r.lot || []).map(l => l.code), recommandation: r.rec && r.rec.ok ? { programme: r.rec.nom, unites: r.rec.n, densite: r.rec.densite, prixMax: Math.round(r.rec.L) } : null },
    constats: a && a.items ? a.items : undefined };
}
function action(act, k) {
  const r = RES.resultats.find(x => x.k === k); if (!r) return;
  if (act === 'fiche') location.hash = 'parcelles/' + k;
  else if (act === 'carte') app.showOnMap(k);
  else if (act === 'ana') analyser([k]);
  else if (act === 'opp') { const o = app.DB.createOpportunite({ parcelles: [record(r)], source: 'Recherche par critères' }); app.toast('Opportunité enregistrée avec ses données sourcées'); location.hash = 'pipeline/' + o.id; }
  else if (act === 'simu') app.simulate({ k, A: r.A, hab: r.hab, built: r.built || 0, front: r.front || 0, label: k, record: record(r), sc: r.rec && r.rec.ok ? r.rec.k : null });
}

// Analyse complète enchaînée (mêmes 14 couches que l'analyse rapide), deux parcelles à la fois.
async function analyser(keys) {
  const S = await app.spw();
  keys.forEach(k => { if (!ANA[k] || ANA[k].err) ANA[k] = { busy: true }; }); drawOut();
  await PR.pool(keys.filter(k => ANA[k].busy), 2, async k => {
    try {
      const f = await S.parcelByCapakey(k);
      if (!f) throw new Error('parcelle introuvable dans le plan parcellaire');
      const an = await S.analyseParcel(f); const items = S.resume(an);
      ANA[k] = { items, erreurs: an.erreurs, v: PR.verdict(items, an.erreurs), date: an.date_requete };
    } catch (e) { ANA[k] = { err: 'Analyse impossible : ' + e.message }; }
    drawOut();
  });
  persist(); drawOut();
}

// Synthèse finale : classement après analyse complète.
function synthese() {
  const { esc, eur } = app;
  const rank = { 'st-ok': 0, 'st-check': 1, 'st-bad': 2 };
  const done = RES.resultats.filter(r => ANA[r.k] && ANA[r.k].v).sort((a, b) => (rank[ANA[a.k].v.cls] - rank[ANA[b.k].v.cls]) || (b.score - a.score) || ((b.rec && b.rec.ok ? b.rec.L : 0) - (a.rec && a.rec.ok ? a.rec.L : 0)));
  if (!done.length) return '';
  return `<div class="card"><div class="card-h"><h3>Après l'analyse complète : ordre de priorité</h3><span class="badge st-calc">Classement calculé</span></div>
   <p class="small muted" style="margin-top:0">Classement : d'abord les terrains sans contrainte forte, puis le score, puis le prix maximum du terrain. Chaque verdict découle des constats sourcés de l'analyse complète.</p>
   <ol style="margin:0;padding-left:20px">${done.map(r => { const a = ANA[r.k]; return `<li style="margin-bottom:8px"><b>${esc(r.k)}</b> (${esc(r.div || '')}) · <span class="badge ${a.v.cls}">${esc(a.v.t)}</span> · score ${r.score}${r.rec && r.rec.ok ? ` · ${esc(r.rec.nom)}, ${r.rec.n} ${esc(r.rec.unit)}, prix max ${eur(r.rec.L)}` : ''}<br><span class="small muted">${esc(a.v.d)}</span></li>`; }).join('')}</ol></div>`;
}

// Réutilisable par d'autres modules (parcelles suivies, alertes) : critères → résultats.
export { PR };
