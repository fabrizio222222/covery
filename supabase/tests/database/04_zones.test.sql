-- =============================================================================
-- Tests de gestión de zonas: permisos, validación de polígonos y auditoría.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

create schema tests;
create function tests.login_as(p_user uuid, p_aal text default 'aal1')
returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
grant usage on schema tests to anon, authenticated;
grant execute on function tests.login_as(uuid, text) to anon, authenticated;

-- Polígonos de prueba (GeoJSON: [longitud, latitud]). Ficticios.
create function tests.square(lng1 numeric, lat1 numeric, lng2 numeric, lat2 numeric)
returns jsonb language sql immutable as $$
  select jsonb_build_object('type', 'Polygon', 'coordinates', jsonb_build_array(jsonb_build_array(
    jsonb_build_array(lng1, lat1), jsonb_build_array(lng2, lat1), jsonb_build_array(lng2, lat2),
    jsonb_build_array(lng1, lat2), jsonb_build_array(lng1, lat1))));
$$;
grant execute on function tests.square(numeric, numeric, numeric, numeric) to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000ad', 'admin@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', 'comercio@test.local');
update public.profiles set role = 'admin'    where id = '00000000-0000-0000-0000-0000000000ad';
-- Aislar el test de zonas preexistentes (p. ej. las del seed): se desactivan
-- dentro de esta transacción, que termina en rollback.
update public.zones set is_active = false;

update public.profiles set role = 'merchant' where id = '00000000-0000-0000-0000-0000000000b1';

set local role authenticated;

-- -----------------------------------------------------------------------------
-- Permisos
-- -----------------------------------------------------------------------------
select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select throws_ok(
  $$ select public.admin_create_zone('NODO_X', 'X', 'Rio Negro', tests.square(-71.6, -42.0, -71.5, -41.9), 1, 1, 1, 1, 1) $$,
  '42501', 'FORBIDDEN', 'Un comercio no puede crear zonas');
select throws_ok(
  $$ insert into public.zones (code, name, province, boundary)
     values ('NODO_X', 'X', 'Rio Negro', 'SRID=4326;POLYGON((-71.6 -42,-71.5 -42,-71.5 -41.9,-71.6 -41.9,-71.6 -42))') $$,
  '42501', null, 'Nadie inserta zonas directamente');
select throws_ok($$ select * from public.admin_list_zones() $$, '42501', 'FORBIDDEN',
  'Un comercio no puede listar zonas con polígonos y tarifas');

select tests.login_as('00000000-0000-0000-0000-0000000000ad', 'aal1');
select throws_ok(
  $$ select public.admin_create_zone('NODO_X', 'X', 'Rio Negro', tests.square(-71.6, -42.0, -71.5, -41.9), 1, 1, 1, 1, 1) $$,
  '42501', 'MFA_REQUIRED', 'Crear zonas exige MFA');

-- -----------------------------------------------------------------------------
-- Validación (admin con MFA)
-- -----------------------------------------------------------------------------
select tests.login_as('00000000-0000-0000-0000-0000000000ad', 'aal2');

select lives_ok(
  $$ select public.admin_create_zone('NODO_A', 'Zona A', 'Rio Negro', tests.square(-71.60, -42.02, -71.47, -41.90), 2000, 400, 5500, 700, 20000) $$,
  'Admin con MFA crea una zona');
select throws_ok(
  $$ select public.admin_create_zone('NODO_A', 'Otra', 'Rio Negro', tests.square(-71.0, -42.5, -70.9, -42.4), 1, 1, 1, 1, 1) $$,
  'P0001', 'ZONE_CODE_TAKEN', 'El código de zona es único');
select throws_ok(
  $$ select public.admin_create_zone('NODO_B', 'Zona B', 'Chubut', tests.square(-71.50, -41.95, -71.40, -41.85), 1, 1, 1, 1, 1) $$,
  'P0001', 'ZONE_OVERLAP', 'No se permiten zonas activas superpuestas');
select lives_ok(
  $$ select public.admin_create_zone('NODO_C', 'Zona C', 'Chubut', tests.square(-71.47, -42.02, -71.40, -41.90), 1, 1, 1, 1, 1) $$,
  'Zonas que solo comparten un borde están permitidas');
select throws_ok(
  $$ select public.admin_create_zone('NODO_D', 'Zona D', 'Chubut', tests.square(-42.20, -71.70, -42.10, -71.60), 1, 1, 1, 1, 1) $$,
  '22023', 'INVALID_INPUT', 'Latitud y longitud invertidas se rechazan');
select throws_ok(
  $$ select public.admin_create_zone('NODO_D', 'Zona D', 'Chubut',
       '{"type":"Polygon","coordinates":[[[-71.7,-42.2],[-71.6,-42.1],[-71.7,-42.1],[-71.6,-42.2],[-71.7,-42.2]]]}', 1, 1, 1, 1, 1) $$,
  '22023', 'INVALID_INPUT', 'Un polígono que se cruza a sí mismo se rechaza');
select throws_ok(
  $$ select public.admin_create_zone('NODO_D', 'Zona D', 'Chubut',
       '{"type":"Polygon","coordinates":[[[-71.7,-42.2],[-71.6,-42.2],[-71.6,-42.1]]]}', 1, 1, 1, 1, 1) $$,
  '22023', 'INVALID_INPUT', 'Un anillo abierto o con menos de 3 vértices se rechaza');
select throws_ok(
  $$ select public.admin_create_zone('NODO_D', 'Zona D', 'Chubut', tests.square(-71.70, -42.20, -71.60, -42.10), -5, 1, 1, 1, 1) $$,
  '22023', 'INVALID_INPUT', 'Tarifas negativas se rechazan');

-- -----------------------------------------------------------------------------
-- Edición
-- -----------------------------------------------------------------------------
reset role;
insert into public.merchants (owner_id, zone_id, name, category, status, location, visual_reference)
select '00000000-0000-0000-0000-0000000000b1', z.id, 'Comercio', 'MARKET', 'approved',
       'SRID=4326;POINT(-71.53 -41.96)', 'Plaza'
from public.zones z where z.code = 'NODO_A';
set local role authenticated;

select throws_ok(
  $$ select public.admin_update_zone((select id from public.zones where code = 'NODO_A'), 'Zona A',
       tests.square(-71.60, -42.02, -71.55, -41.90), 2000, 400, 5500, 700, 20000, false, 0, true) $$,
  'P0001', 'ZONE_EXCLUDES_MERCHANTS', 'El nuevo polígono no puede dejar comercios afuera');

select lives_ok(
  $$ select public.admin_update_zone((select id from public.zones where code = 'NODO_A'), 'Zona A',
       null, 2500, 450, 5500, 700, 20000, true, 800, true) $$,
  'Admin actualiza tarifas y recargo por clima conservando el polígono');

select is(
  (select local_base_fee from public.admin_list_zones() where code = 'NODO_A'),
  2500.00::numeric, 'La tarifa queda actualizada');

select lives_ok(
  $$ select public.admin_update_zone((select id from public.zones where code = 'NODO_C'), 'Zona C',
       null, 1, 1, 1, 1, 1, false, 0, false) $$,
  'Admin desactiva una zona');

reset role;
select is(
  (select count(*)::int from public.audit_log
   where entity = 'zones' and actor_id = '00000000-0000-0000-0000-0000000000ad'),
  4, 'Altas y cambios de zonas quedan auditados (2 altas + 2 cambios)');

select * from finish();
rollback;
