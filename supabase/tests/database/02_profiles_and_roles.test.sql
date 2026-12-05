-- =============================================================================
-- Tests de perfiles, roles, MFA de admin y flujo de aprobación.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;

select plan(20);

-- Helper de la prueba: simula la sesión de un usuario (se descarta en el rollback).
create schema tests;
create function tests.login_as(p_user uuid, p_aal text default 'aal1')
returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
grant usage on schema tests to anon, authenticated;
grant execute on function tests.login_as(uuid, text) to anon, authenticated;

-- Datos de prueba (como postgres; los triggers crean los perfiles)
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'c1@test.local', '{"full_name":"  Ana  ","role":"admin"}'),
  ('00000000-0000-0000-0000-0000000000c2', 'c2@test.local', '{}'),
  ('00000000-0000-0000-0000-0000000000ad', 'ad@test.local', '{"full_name":"Admin"}'),
  ('00000000-0000-0000-0000-0000000000ae', 'ae@test.local', '{"full_name":"Admin 2"}');

update public.profiles set role = 'admin'
where id in ('00000000-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-0000000000ae');

insert into public.zones (id, code, name, province, boundary) values
  ('00000000-0000-0000-0000-000000002001', 'NODO_TEST', 'Zona de prueba', 'Rio Negro',
   'SRID=4326;POLYGON((-71.60 -42.02, -71.45 -42.02, -71.45 -41.90, -71.60 -41.90, -71.60 -42.02))');

-- -----------------------------------------------------------------------------
-- Alta de usuario
-- -----------------------------------------------------------------------------
select is(
  (select role from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  'client',
  'El registro siempre crea rol client aunque los metadatos digan otra cosa');

select is(
  (select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  'Ana',
  'El nombre del registro se guarda recortado');

select is(
  (select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000000c2'),
  'Usuario',
  'Sin nombre en el registro se usa un valor por defecto');

-- -----------------------------------------------------------------------------
-- Aislamiento entre usuarios
-- -----------------------------------------------------------------------------
set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000c1');

select is((select count(*)::int from public.profiles), 1, 'Un cliente solo ve su propio perfil');

update public.profiles set full_name = 'Hackeado'
where id = '00000000-0000-0000-0000-0000000000c2';

reset role;
select is(
  (select full_name from public.profiles where id = '00000000-0000-0000-0000-0000000000c2'),
  'Usuario',
  'Un cliente no puede modificar el perfil de otro');

-- -----------------------------------------------------------------------------
-- Admin exige MFA (aal2)
-- -----------------------------------------------------------------------------
set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000ad', 'aal1');

select is((select count(*)::int from public.profiles), 1,
  'Admin sin MFA no obtiene acceso de admin');
select throws_ok(
  $$ select public.admin_set_profile_status('00000000-0000-0000-0000-0000000000c2', 'suspended') $$,
  '42501', 'MFA_REQUIRED', 'Las RPC de admin exigen MFA');

select tests.login_as('00000000-0000-0000-0000-0000000000ad', 'aal2');
select is((select count(*)::int from public.profiles), 4, 'Admin con MFA ve todos los perfiles');
select throws_ok(
  $$ select public.admin_set_profile_status('00000000-0000-0000-0000-0000000000ae', 'suspended') $$,
  '42501', 'FORBIDDEN', 'Un admin no puede suspender a otro admin');
select throws_ok(
  $$ select public.admin_set_profile_status('00000000-0000-0000-0000-0000000000ad', 'suspended') $$,
  '42501', 'FORBIDDEN', 'Un admin no puede suspenderse a sí mismo');

-- -----------------------------------------------------------------------------
-- Solicitud y aprobación de repartidor
-- -----------------------------------------------------------------------------
select tests.login_as('00000000-0000-0000-0000-0000000000c1');
select lives_ok(
  $$ select public.request_driver_account('MOTO', '00000000-0000-0000-0000-000000002001') $$,
  'Un cliente puede solicitar ser repartidor');
select throws_ok(
  $$ select public.request_driver_account('MOTO', '00000000-0000-0000-0000-000000002001') $$,
  'P0001', 'ALREADY_REQUESTED', 'No se puede solicitar dos veces');
select is((select role from public.profiles where id = auth.uid()), 'client',
  'Solicitar no cambia el rol');
select throws_ok(
  $$ select public.driver_set_online(true) $$,
  '42501', 'FORBIDDEN', 'Un repartidor no aprobado no puede conectarse');
select throws_ok(
  $$ select public.admin_review_driver('00000000-0000-0000-0000-0000000000c1', 'approved') $$,
  '42501', 'FORBIDDEN', 'Un cliente no puede aprobarse a sí mismo');

select tests.login_as('00000000-0000-0000-0000-0000000000ad', 'aal2');
select lives_ok(
  $$ select public.admin_review_driver('00000000-0000-0000-0000-0000000000c1', 'approved') $$,
  'Admin aprueba al repartidor');

reset role;
select is(
  (select role from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  'driver', 'La aprobación asigna el rol driver');
select is(
  (select count(*)::int from public.audit_log where entity = 'drivers' and action = 'review'),
  1, 'La aprobación queda auditada');

-- -----------------------------------------------------------------------------
-- Suspensión
-- -----------------------------------------------------------------------------
set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000ad', 'aal2');
select public.admin_set_profile_status('00000000-0000-0000-0000-0000000000c2', 'suspended');

select tests.login_as('00000000-0000-0000-0000-0000000000c2');
select throws_ok(
  $$ select public.request_driver_account('MOTO', '00000000-0000-0000-0000-000000002001') $$,
  '42501', 'FORBIDDEN', 'Una cuenta suspendida no puede operar');
select is(private.current_user_role(), null::text,'Una cuenta suspendida no tiene rol efectivo');

reset role;

select * from finish();
rollback;
