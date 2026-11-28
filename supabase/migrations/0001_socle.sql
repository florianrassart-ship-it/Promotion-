-- Socle Terralis : PostGIS, comptes, parcelles analysées, opportunités, bilans, réglementation communale.
-- Coordonnées en Lambert belge 72 (EPSG:31370), comme les services du SPW.
-- Principe : on ne stocke que les parcelles réellement analysées, pas tout le cadastre (quota gratuit).

create extension if not exists postgis;

-- Organisation (bureau de promotion) et membres. Un compte Supabase Auth = un utilisateur.
create table organisations (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  cree_le timestamptz not null default now()
);
create table membres (
  organisation_id uuid not null references organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'membre' check (role in ('admin','membre','lecture')),
  primary key (organisation_id, user_id)
);

-- Parcelles analysées (cache des données publiques, partagé entre utilisateurs).
create table parcelles (
  capakey text primary key,
  region text not null default 'wallonie' check (region in ('wallonie','bruxelles','flandre')),
  ins_commune text,
  commune text,
  division text,
  section text,
  surface_calculee_m2 numeric,
  geom geometry(MultiPolygon, 31370),
  attributs jsonb not null default '{}',
  source text not null,
  maj_le timestamptz not null default now()
);
create index on parcelles using gist (geom);
create index on parcelles (ins_commune);

-- Résultat d'une analyse : une ligne par constat, avec sa catégorie et sa source. Rien sans source.
create table constats (
  id bigserial primary key,
  capakey text not null references parcelles(capakey) on delete cascade,
  categorie text not null check (categorie in ('autorise','possible','derogation','confirmer')),
  couche text not null,
  texte text not null,
  source_url text not null,
  valeur_juridique text check (valeur_juridique in ('reglementaire','indicatif','a_confirmer')),
  date_requete timestamptz not null default now()
);
create index on constats (capakey);

-- Documents communaux (inventaire mensuel du SPW) et prescriptions extraites puis validées.
create table documents_communaux (
  code text primary key,                -- ex. 91064-GCU-0001-01
  ins_commune text not null,
  categorie text not null,
  nature text,
  libelle text,
  historique text,
  lien_spw text,
  geom geometry(MultiPolygon, 31370),
  vu_le timestamptz not null default now()
);
create index on documents_communaux (ins_commune);
create index on documents_communaux using gist (geom);

create table prescriptions (
  id bigserial primary key,
  document_code text not null references documents_communaux(code) on delete cascade,
  zone_interne text,                     -- zone ou aire du document, si le document en définit
  theme text not null,                   -- gabarit, hauteur, toiture, implantation, matériaux, densité…
  valeur text not null,                  -- texte ou valeur telle qu'écrite dans le document
  unite text,
  citation text not null,                -- extrait exact du document
  page integer,
  statut text not null default 'a_valider' check (statut in ('a_valider','valide','rejete')),
  extrait_par text not null default 'ia' check (extrait_par in ('ia','humain')),
  valide_par uuid references auth.users(id),
  valide_le timestamptz
);
create index on prescriptions (document_code);

-- Données propres à chaque organisation.
create table opportunites (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  capakey text not null references parcelles(capakey),
  statut text not null default 'a_etudier' check (statut in ('a_etudier','en_cours','offre','abandonne','acquis')),
  note text,
  cree_par uuid references auth.users(id),
  cree_le timestamptz not null default now(),
  unique (organisation_id, capakey)
);

create table hypotheses (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  nom text not null default 'Par défaut',
  valeurs jsonb not null,               -- coûts, prix, taux… avec leur source dans valeurs->'_sources'
  cree_le timestamptz not null default now()
);

create table bilans (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  opportunite_id uuid references opportunites(id) on delete cascade,
  scenario text not null check (scenario in ('A','B','C','D')),
  methode text not null check (methode in ('ca','cout','roe','res')),
  hypotheses jsonb not null,
  resultat jsonb not null,              -- CA, coûts, charge foncière max, marge…
  cree_par uuid references auth.users(id),
  cree_le timestamptz not null default now()
);

-- Sécurité : chaque organisation ne voit que ses données. Les données publiques sont lisibles par tout compte connecté.
alter table organisations enable row level security;
alter table membres enable row level security;
alter table parcelles enable row level security;
alter table constats enable row level security;
alter table documents_communaux enable row level security;
alter table prescriptions enable row level security;
alter table opportunites enable row level security;
alter table hypotheses enable row level security;
alter table bilans enable row level security;

create function est_membre(org uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from membres where organisation_id = org and user_id = auth.uid()) $$;

create policy lecture_org on organisations for select using (est_membre(id));
create policy lecture_membres on membres for select using (est_membre(organisation_id));

create policy lecture_publique on parcelles for select to authenticated using (true);
create policy ecriture_parcelles on parcelles for insert to authenticated with check (true);
create policy maj_parcelles on parcelles for update to authenticated using (true);
create policy lecture_publique on constats for select to authenticated using (true);
create policy ecriture_constats on constats for insert to authenticated with check (true);
create policy lecture_publique on documents_communaux for select to authenticated using (true);
create policy lecture_validees on prescriptions for select to authenticated using (statut = 'valide');

create policy org_opportunites on opportunites for all using (est_membre(organisation_id)) with check (est_membre(organisation_id));
create policy org_hypotheses on hypotheses for all using (est_membre(organisation_id)) with check (est_membre(organisation_id));
create policy org_bilans on bilans for all using (est_membre(organisation_id)) with check (est_membre(organisation_id));
-- L'inventaire et les prescriptions sont écrits par les tâches planifiées avec la clé service (qui contourne la RLS).
