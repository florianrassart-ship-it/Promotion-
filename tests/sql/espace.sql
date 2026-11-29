-- Espace en ligne : création de société, écriture versionnée, conflit, rôle lecture, isolation.
set role u;
set app.uid='11111111-1111-1111-1111-111111111111';
select 'A cree', count(*) from (select creer_organisation('Société test')) x;
select 'v1', enregistrer_espace('aaaaaaaa-0000-0000-0000-000000000001', '{"operations":{"x":1}}', 0);
select 'v2', enregistrer_espace('aaaaaaaa-0000-0000-0000-000000000001', '{"operations":{"x":2}}', 1);
do $$ begin perform enregistrer_espace('aaaaaaaa-0000-0000-0000-000000000001', '{}', 1); raise notice 'pas de conflit'; exception when serialization_failure then raise notice 'conflit detecte'; end $$;
select 'A lit', donnees->'operations'->>'x', version from espaces;
set app.uid='22222222-2222-2222-2222-222222222222';
select 'B lit A', count(*) from espaces where organisation_id='aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin perform enregistrer_espace('aaaaaaaa-0000-0000-0000-000000000001', '{}', 2); raise notice 'B a ecrit'; exception when others then raise notice 'B refuse'; end $$;
set app.uid='33333333-3333-3333-3333-333333333333';
do $$ begin perform enregistrer_espace('aaaaaaaa-0000-0000-0000-000000000001', '{}', 2); raise notice 'lecteur a ecrit'; exception when others then raise notice 'lecteur refuse'; end $$;
insert into alertes_lues(organisation_id,user_id,alerte_id) values ('aaaaaaaa-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333333','a1');
set app.uid='11111111-1111-1111-1111-111111111111';
select 'A voit lues de C', count(*) from alertes_lues;
