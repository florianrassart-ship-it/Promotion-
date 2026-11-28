insert into auth.users values ('11111111-1111-1111-1111-111111111111'),('22222222-2222-2222-2222-222222222222'),('33333333-3333-3333-3333-333333333333');
insert into organisations(id,nom) values ('aaaaaaaa-0000-0000-0000-000000000001','A'),('bbbbbbbb-0000-0000-0000-000000000002','B');
insert into membres values ('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','admin'),
 ('bbbbbbbb-0000-0000-0000-000000000002','22222222-2222-2222-2222-222222222222','admin'),
 ('aaaaaaaa-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333333','lecture');
insert into operations(organisation_id,nom) values ('aaaaaaaa-0000-0000-0000-000000000001','Op A'),('bbbbbbbb-0000-0000-0000-000000000002','Op B');
create role u login; grant usage on schema public, auth to u; grant all on all tables in schema public to u; grant execute on all functions in schema public, auth to u;
set role u;
set app.uid='11111111-1111-1111-1111-111111111111'; select 'A voit', count(*) from operations;
select 'A tente B', count(*) from operations where nom='Op B';
set app.uid='22222222-2222-2222-2222-222222222222'; update operations set nom='pirate' where nom='Op A'; select 'B voit', string_agg(nom,',') from operations;
set app.uid='33333333-3333-3333-3333-333333333333'; update operations set nom='lecteur' where nom='Op A'; select 'lecture apres update', string_agg(nom,',') from operations;
