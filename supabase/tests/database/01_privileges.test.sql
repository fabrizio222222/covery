-- =============================================================================
-- Tests de privilegios base: "denegar por defecto" y reglas estructurales.
-- Ejecutar con: pnpm db:test   (supabase test db)
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;

select plan(19);

-- -----------------------------------------------------------------------------
-- Reglas estructurales (protegen contra regresiones en migraciones futuras)
-- -----------------------------------------------------------------------------
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0,
  'Todas las tablas de public tienen RLS activado'
);

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')),
  0,
  'anon no puede ejecutar ninguna función de public'
);

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
     and p.prosecdef
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),
  0,
  'Toda función SECURITY DEFINER fija su search_path'
);

select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public'
     and grantee in ('anon', 'authenticated')
     and privilege_type in ('INSERT', 'UPDATE', 'DELETE')
     and table_name in ('orders', 'order_items', 'order_events', 'drivers', 'audit_log')),
  0,
  'Nadie escribe directamente en orders, order_items, order_events, drivers ni audit_log'
);

-- -----------------------------------------------------------------------------
-- anon (sin sesión)
-- -----------------------------------------------------------------------------
set local role anon;

select throws_ok($$ select * from public.profiles $$, '42501', null, 'anon no lee profiles');
select throws_ok($$ select * from public.orders $$, '42501', null, 'anon no lee orders');
select throws_ok($$ select * from public.merchants $$, '42501', null,
  'anon no lee la tabla base merchants (comisión, dueño)');
select throws_ok($$ select * from public.merchant_orders $$, '42501', null,
  'anon no lee merchant_orders');
select lives_ok($$ select * from public.merchants_public $$, 'anon lee merchants_public');
select lives_ok($$ select * from public.zones $$, 'anon lee zones');
select throws_ok(
  $$ select public.create_order(gen_random_uuid(), '[]'::jsonb, 0, 0, 'x', 'CASH', gen_random_uuid()) $$,
  '42501', null, 'anon no puede crear pedidos');

reset role;

-- -----------------------------------------------------------------------------
-- authenticated: sin INSERT/UPDATE directo sobre recursos sensibles
-- -----------------------------------------------------------------------------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c1', 'c1@test.local');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal1"}', true);

select throws_ok(
  $$ update public.profiles set role = 'admin' where id = auth.uid() $$,
  '42501', null, 'Un usuario no puede cambiarse el rol');
select throws_ok(
  $$ update public.profiles set status = 'active' where id = auth.uid() $$,
  '42501', null, 'Un usuario no puede cambiar su estado');
select lives_ok(
  $$ update public.profiles set full_name = 'Nombre Nuevo' where id = auth.uid() $$,
  'Un usuario sí puede editar su nombre');
select throws_ok(
  $$ insert into public.orders (client_id, client_request_id, merchant_id, origin_zone_code,
       destination_zone_code, delivery_location, visual_reference, distance_km, payment_method,
       subtotal_amount, commission_amount, delivery_fee, total_amount)
     values (auth.uid(), gen_random_uuid(), gen_random_uuid(), 'X', 'X', 'POINT(0 0)', 'xxx', 0,
       'CASH', 0, 0, 0, 0) $$,
  '42501', null, 'INSERT directo en orders está prohibido');
select throws_ok(
  $$ update public.orders set status = 'DELIVERED' $$,
  '42501', null, 'UPDATE directo en orders está prohibido');
select throws_ok(
  $$ update public.merchants set commission_rate = 0 $$,
  '42501', null, 'Nadie cambia commission_rate directamente');
select throws_ok(
  $$ insert into public.audit_log (action, entity) values ('x', 'y') $$,
  '42501', null, 'Nadie escribe en audit_log directamente');
select throws_ok(
  $$ select private.set_order_status(gen_random_uuid(), 'DELIVERED', auth.uid()) $$,
  '42501', null, 'Las funciones internas de private no son invocables');

reset role;

select * from finish();
rollback;
