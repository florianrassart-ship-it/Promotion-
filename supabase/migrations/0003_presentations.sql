-- Terralis 0003 : versions figées des présentations « Préparer le comité ».
-- Une version garde le dossier structuré, les textes (avec leur origine : IA, automatique, utilisateur) et les chiffres
-- au moment de l'export, pour pouvoir la ré-exporter à l'identique.
create table presentations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references organisations(id) on delete cascade,
  operation_id uuid references operations(id) on delete cascade,
  opportunite_id uuid references opportunites(id) on delete cascade,
  version integer not null,
  libelle text not null,
  decision text,
  dossier jsonb not null,
  textes jsonb not null,
  valeurs_demo boolean not null default false,  -- bandeau rouge : bilan fondé sur des valeurs de démonstration
  modele_ia text,                                -- null si aucun texte n'a été rédigé par l'IA
  cree_par uuid references auth.users(id),
  cree_le timestamptz not null default now(),
  check (operation_id is not null or opportunite_id is not null)
);
alter table presentations enable row level security;
create policy org_presentations on presentations for all using (est_membre(organisation_id)) with check (est_membre(organisation_id));
create policy ecriture_presentations on presentations as restrictive for insert with check (peut_ecrire(organisation_id));
create policy maj_presentations on presentations as restrictive for update using (peut_ecrire(organisation_id));
create policy suppr_presentations on presentations as restrictive for delete using (peut_ecrire(organisation_id));
