-- Terralis 0004 : mise en ligne de l'espace de travail tel que l'application le tient aujourd'hui.
-- L'application garde un document JSON par société (TerralisDB : opportunités, projets, contacts, tâches, ratios,
-- foncier, planning, veille). Cette table le stocke côté serveur, avec un numéro de version pour détecter
-- deux enregistrements concurrents (personne n'écrase le travail d'un collègue sans le savoir).
-- Les tables normalisées de 0001-0003 restent la cible ; ce document permet de brancher les comptes tout de suite.

-- 1. Création d'une société par son premier utilisateur, qui en devient administrateur.
create function creer_organisation(p_nom text) returns uuid language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  if auth.uid() is null then raise exception 'connexion requise'; end if;
  if coalesce(trim(p_nom), '') = '' then raise exception 'nom de société requis'; end if;
  insert into organisations(nom) values (trim(p_nom)) returning id into o;
  insert into membres(organisation_id, user_id, role) values (o, auth.uid(), 'admin');
  return o;
end $$;

-- 2. Espace de travail : un document par société, versionné.
create table espaces (
  organisation_id uuid primary key references organisations(id) on delete cascade,
  donnees jsonb not null default '{}',
  version integer not null default 0,
  maj_le timestamptz not null default now(),
  maj_par uuid references auth.users(id)
);
alter table espaces enable row level security;
create policy lecture_espaces on espaces for select using (est_membre(organisation_id));
-- Pas d'écriture directe : tout passe par enregistrer_espace (contrôle du rôle et de la version).

create function enregistrer_espace(p_org uuid, p_donnees jsonb, p_version integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if not peut_ecrire(p_org) then raise exception 'écriture non autorisée pour cette société'; end if;
  insert into espaces(organisation_id, donnees, version, maj_par) values (p_org, '{}', 0, auth.uid()) on conflict do nothing;
  update espaces set donnees = p_donnees, version = version + 1, maj_le = now(), maj_par = auth.uid()
    where organisation_id = p_org and version = p_version returning version into v;
  if v is null then raise exception 'conflit de version : l''espace a été modifié par un autre utilisateur' using errcode = '40001'; end if;
  return v;
end $$;

-- 3. Alertes de veille : elles appartiennent à la société, le statut « lue » est propre à chaque utilisateur (cahier § 8).
create table alertes_lues (
  organisation_id uuid not null references organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  alerte_id text not null,
  lue_le timestamptz not null default now(),
  primary key (organisation_id, user_id, alerte_id)
);
alter table alertes_lues enable row level security;
create policy mes_alertes_lues on alertes_lues for all
  using (user_id = auth.uid() and est_membre(organisation_id)) with check (user_id = auth.uid() and est_membre(organisation_id));

-- 4. Photos et documents : bucket privé « fichiers », un dossier par société (<organisation_id>/...).
-- Exécuté seulement sur Supabase (schéma storage présent).
do $$ begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit) values ('fichiers', 'fichiers', false, 20971520) on conflict (id) do nothing;
    execute $p$create policy fichiers_lecture on storage.objects for select to authenticated
      using (bucket_id = 'fichiers' and est_membre(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy fichiers_ajout on storage.objects for insert to authenticated
      with check (bucket_id = 'fichiers' and peut_ecrire(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy fichiers_suppr on storage.objects for delete to authenticated
      using (bucket_id = 'fichiers' and peut_ecrire(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;
