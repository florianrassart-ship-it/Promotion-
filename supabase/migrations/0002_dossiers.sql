-- Terralis 0002 : opportunités multi-parcelles, opérations, phases, tâches, négociation,
-- acquisition, simulations versionnées, documents, journal, profil de société.
-- Reprend le modèle local de web/js/db.js (TerralisDB). Ne modifie pas les données publiques de 0001.
-- Toute table propre à une organisation porte organisation_id et une politique RLS est_membre().

-- 1. Opportunité : plusieurs parcelles. On remplace l'unicité (organisation, capakey) de 0001.
alter table opportunites drop constraint if exists opportunites_organisation_id_capakey_key;
alter table opportunites alter column capakey drop not null;   -- conservée pour compatibilité, remplacée par opportunite_parcelles
alter table opportunites drop constraint if exists opportunites_statut_check;
update opportunites set statut = case statut
  when 'en_cours' then 'qualifiee' when 'offre' then 'negociation'
  when 'abandonne' then 'abandonnee' when 'acquis' then 'convertie' else statut end;
alter table opportunites alter column statut set default 'nouvelle';
alter table opportunites add constraint opportunites_statut_check
  check (statut in ('nouvelle','a_etudier','qualifiee','negociation','abandonnee','convertie'));
alter table opportunites
  add column if not exists nom text,
  add column if not exists commune text,
  add column if not exists responsable text,
  add column if not exists origine text,                 -- 'zone-test', 'analyse-directe', 'recherche-regionale'…
  add column if not exists operation_id uuid,
  add column if not exists maj_le timestamptz not null default now();

create table opportunite_parcelles (
  opportunite_id uuid not null references opportunites(id) on delete cascade,
  organisation_id uuid not null references organisations(id) on delete cascade,
  capakey text not null references parcelles(capakey),
  instantane jsonb not null default '{}',               -- constats au moment de l'ajout, avec source et date
  ajoute_le timestamptz not null default now(),
  primary key (opportunite_id, capakey)
);
insert into opportunite_parcelles (opportunite_id, organisation_id, capakey)
  select id, organisation_id, capakey from opportunites where capakey is not null
  on conflict do nothing;

-- 2. Opération (projet de promotion) regroupant une ou plusieurs opportunités.
create table operations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  nom text not null,
  description text,
  phase smallint not null default 1 check (phase between 1 and 8),
  statut text not null default 'en_cours' check (statut in ('en_cours','en_pause','abandonnee','terminee')),
  responsable text,
  echeance date,
  notes text,
  cree_par uuid references auth.users(id),
  cree_le timestamptz not null default now(),
  maj_le timestamptz not null default now()
);
alter table opportunites add constraint opportunites_operation_fk
  foreign key (operation_id) references operations(id) on delete set null;

-- Phases : état de chaque point de contrôle et jalon (le référentiel des 8 phases vit dans le code).
create table operation_controles (
  operation_id uuid not null references operations(id) on delete cascade,
  organisation_id uuid not null references organisations(id) on delete cascade,
  phase smallint not null check (phase between 1 and 8),
  type text not null check (type in ('check','jalon')),
  indice smallint not null,
  fait boolean not null default false,
  fait_le timestamptz,
  fait_par uuid references auth.users(id),
  primary key (operation_id, phase, type, indice)
);

create table taches (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  operation_id uuid not null references operations(id) on delete cascade,
  phase smallint check (phase between 1 and 8),
  titre text not null,
  responsable text,
  echeance date,
  faite boolean not null default false,
  cree_le timestamptz not null default now()
);

-- 3. Négociation et acquisition.
create table negociation (
  operation_id uuid primary key references operations(id) on delete cascade,
  organisation_id uuid not null references organisations(id) on delete cascade,
  prix_demande numeric, prix_offert numeric, prix_accepte numeric,
  conditions text,
  maj_le timestamptz not null default now()
);
create table negociation_evenements (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  operation_id uuid not null references operations(id) on delete cascade,
  date_evt date not null,
  type text not null check (type in ('contact','visite','offre','contre_offre','accord','refus','autre')),
  montant numeric,
  texte text,
  cree_par uuid references auth.users(id),
  cree_le timestamptz not null default now()
);
create table acquisition (
  operation_id uuid not null references operations(id) on delete cascade,
  organisation_id uuid not null references organisations(id) on delete cascade,
  indice smallint not null,                               -- position dans ACQ_ITEMS (db.js)
  statut text not null default 'a_faire' check (statut in ('a_faire','en_cours','fait','na')),
  note text,
  primary key (operation_id, indice)
);

-- 4. Simulations : chaque enregistrement est une version figée (jamais écrasée).
create table simulations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  operation_id uuid references operations(id) on delete cascade,
  opportunite_id uuid references opportunites(id) on delete cascade,
  version integer not null,
  nom text,
  site jsonb not null,                                    -- parcelles, surface, potentiel retenu
  hypotheses jsonb not null,
  resultat jsonb not null,
  cree_par uuid references auth.users(id),
  cree_le timestamptz not null default now(),
  check (operation_id is not null or opportunite_id is not null)
);
create unique index simulations_version_op on simulations (operation_id, version) where operation_id is not null;

-- 5. Documents : métadonnées ; le fichier lui-même ira dans Supabase Storage (bucket privé par organisation).
create table documents (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  operation_id uuid not null references operations(id) on delete cascade,
  nom text not null,
  categorie text,
  phase smallint check (phase between 1 and 8),
  chemin_stockage text,
  statut text not null default 'a_obtenir' check (statut in ('a_obtenir','recu','valide')),
  cree_le timestamptz not null default now()
);

-- 6. Journal : historique de toutes les modifications des dossiers.
create table journal (
  id bigint generated always as identity primary key,
  organisation_id uuid not null references organisations(id) on delete cascade,
  objet text not null check (objet in ('opportunite','operation','simulation','document','negociation','acquisition','tache')),
  objet_id uuid not null,
  action text not null,
  detail jsonb not null default '{}',
  user_id uuid references auth.users(id),
  le timestamptz not null default now()
);
create index journal_objet on journal (organisation_id, objet, objet_id, le desc);

-- 7. Profil de société (logo, coordonnées, mentions pour les présentations).
create table profils_societe (
  organisation_id uuid primary key references organisations(id) on delete cascade,
  raison_sociale text, numero_bce text, adresse text, telephone text, email text, site_web text,
  logo_chemin text, couleur_principale text, mentions text,
  maj_le timestamptz not null default now()
);

-- Sécurité : isolation stricte par organisation.
do $$ declare t text; begin
  foreach t in array array['opportunite_parcelles','operations','operation_controles','taches','negociation',
    'negociation_evenements','acquisition','simulations','documents','journal','profils_societe'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy org_%1$s on %1$I for all using (est_membre(organisation_id)) with check (est_membre(organisation_id))', t);
  end loop;
end $$;

-- Le journal n'est jamais modifié ni effacé par un utilisateur : on remplace la politique « all » par lecture + insertion.
drop policy org_journal on journal;
create policy lecture_journal on journal for select using (est_membre(organisation_id));
create policy ajout_journal on journal for insert with check (est_membre(organisation_id) and user_id = auth.uid());

-- Les comptes « lecture » ne modifient rien.
create function peut_ecrire(org uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from membres where organisation_id = org and user_id = auth.uid() and role in ('admin','membre')) $$;
do $$ declare t text; begin
  foreach t in array array['opportunites','opportunite_parcelles','operations','operation_controles','taches','negociation',
    'negociation_evenements','acquisition','simulations','documents','profils_societe'] loop
    execute format('create policy ecriture_%1$s on %1$I as restrictive for insert with check (peut_ecrire(organisation_id))', t);
    execute format('create policy maj_%1$s on %1$I as restrictive for update using (peut_ecrire(organisation_id))', t);
    execute format('create policy suppr_%1$s on %1$I as restrictive for delete using (peut_ecrire(organisation_id))', t);
  end loop;
end $$;
