// Base en ligne : client Supabase (Auth, PostgREST, RPC) contre un faux serveur, synchronisation versionnée et conflit.
import assert from 'assert/strict';
import { readFileSync } from 'node:fs'; import vm from 'node:vm';
import { client, synchro } from '../web/js/cloud.js';
vm.runInThisContext(readFileSync(new URL('../web/js/db.js', import.meta.url), 'utf8'));
const DB = globalThis.TerralisDB; let mem = null; DB.useBackend({ read: () => mem, write: s => { mem = s; } });
const URL0 = 'https://abcd1234.supabase.co', ORG = 'aaaaaaaa-0000-0000-0000-000000000001';
const srv = { version: 0, donnees: null, calls: [] };
const fake = async (u, o) => { const p = u.replace(URL0, ''); const b = o.body ? JSON.parse(o.body) : null; srv.calls.push([o.method, p, o.headers.Authorization]);
  const ok = j => ({ ok: true, status: 200, text: async () => JSON.stringify(j) }), ko = (s, j) => ({ ok: false, status: s, text: async () => JSON.stringify(j) });
  if (p.startsWith('/auth/v1/token?grant_type=password')) return b.password === 'bon' ? ok({ access_token: 'T1', refresh_token: 'R1', expires_in: 3600, user: { id: 'u1', email: b.email } }) : ko(400, { error_description: 'Invalid login credentials' });
  if (p.startsWith('/rest/v1/membres')) return ok([{ organisation_id: ORG, role: 'admin', organisations: { nom: 'Société test' } }]);
  if (p.startsWith('/rest/v1/espaces')) return ok(srv.donnees ? [{ donnees: srv.donnees, version: srv.version }] : []);
  if (p === '/rest/v1/rpc/enregistrer_espace') { if (b.p_version !== srv.version) return ko(400, { code: '40001', message: 'conflit de version' }); srv.version++; srv.donnees = b.p_donnees; return ok(srv.version); }
  return ko(404, { message: 'inconnu' }); };
const st = { m: {}, get(k, d) { return k in this.m ? this.m[k] : d; }, set(k, v) { this.m[k] = v; } };
assert.throws(() => client({ url: 'https://exemple.com', anon: 'x' }), /supabase\.co/);
const c = client({ url: URL0 + '/', anon: 'ANON' }, { fetch: fake, store: st });
await assert.rejects(c.connecter('a@b.be', 'mauvais'), /Invalid login/);
const u = await c.connecter('a@b.be', 'bon'); assert.equal(u.id, 'u1'); assert.equal(st.get('terralis-cloud-session').access_token, 'T1');
assert.deepEqual(await c.societes(), [{ id: ORG, role: 'admin', nom: 'Société test' }]);
assert.equal(srv.calls.at(-1)[2], 'Bearer T1', 'requêtes authentifiées avec le jeton de l’utilisateur');
assert.deepEqual(await c.lire(ORG), { donnees: null, version: 0 });
const etats = []; const s = synchro(c, ORG, DB, { delai: 5, onState: x => etats.push(x) });
DB.createOpportunite({ parcelles: [{ capakey: '92322D0030/00_000', surface: 5683 }] });
await new Promise(r => setTimeout(r, 40)); assert.equal(srv.version, 1); assert.equal(Object.keys(srv.donnees.opportunites).length, 1); assert.equal(s.version, 1);
srv.version = 5; // un collègue a enregistré entre-temps
DB.createOpportunite({ parcelles: [{ capakey: '92322D0020/00_000', surface: 1771 }] });
await new Promise(r => setTimeout(r, 40)); assert.equal(s.etat, 'conflit'); assert.equal(srv.version, 5, 'rien n’est écrasé');
await s.recharger(); assert.equal(s.version, 5); assert.equal(s.etat, 'a_jour'); assert.equal(Object.keys(DB.load().opportunites).length, 1, 'données du serveur rechargées');
console.log('base en ligne (client et synchronisation) : tous les tests passent');
