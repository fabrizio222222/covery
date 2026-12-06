-- =============================================================================
-- Notificaciones push: registro de tokens y avisos encolados por los
-- triggers de pedidos (private.push_outbox). El envío real (push-dispatch)
-- no se prueba acá: sin secretos en Vault, push_kick no llama a nada.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

create schema tests;
create function tests.login_as(p_user uuid, p_aal text default 'aal1')
returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
grant usage on schema tests to anon, authenticated;
grant execute on function tests.login_as(uuid, text) to anon, authenticated;

create table tests.ctx (key text primary key, id uuid);
grant select, insert on tests.ctx to authenticated;

update public.zones set is_active = false;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'cliente1@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', 'comercio1@test.local'),
  ('00000000-0000-0000-0000-0000000000d1', 'moto1@test.local'),
  ('00000000-0000-0000-0000-0000000000d2', 'moto2@test.local'),
  ('00000000-0000-0000-0000-0000000000d3', 'moto3@test.local'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@test.local');

update public.profiles set role = 'merchant' where id = '00000000-0000-0000-0000-0000000000b1';
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000ad';
update public.profiles set role = 'driver'
  where id in ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2',
               '00000000-0000-0000-0000-0000000000d3');

insert into public.zones (id, code, name, province, boundary) values
  ('00000000-0000-0000-0000-000000002001', 'NODO_A', 'Zona A', 'Rio Negro',
   'SRID=4326;POLYGON((-71.60 -42.02, -71.45 -42.02, -71.45 -41.90, -71.60 -41.90, -71.60 -42.02))');

insert into public.merchants (id, owner_id, zone_id, name, category, status, location, visual_reference, is_open) values
  ('00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-0000000000b1',
   '00000000-0000-0000-0000-000000002001', 'Comercio 1', 'GASTRONOMY', 'approved',
   'SRID=4326;POINT(-71.53 -41.96)', 'Frente a la plaza', true);

insert into public.products (id, merchant_id, name, price, is_available) values
  ('00000000-0000-0000-0000-000000003001', '00000000-0000-0000-0000-000000001001', 'Empanada', 1500, true);

-- d1 y d2 conectados; d3 desconectado. d2 no registra token.
insert into public.drivers (id, zone_id, vehicle_type, status, is_online, current_location, location_updated_at) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000002001', 'MOTO', 'approved', true,
   'SRID=4326;POINT(-71.531 -41.961)', now()),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-000000002001', 'MOTO', 'approved', true, null, null),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-000000002001', 'MOTO', 'approved', false, null, null);

-- =============================================================================
-- register_push_token
-- =============================================================================
set local role authenticated;

select tests.login_as('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$ select public.register_push_token('ExponentPushToken[cliente0001]', 'driver', 'android') $$,
  '42501', 'FORBIDDEN', 'Un cliente no puede registrar un token de repartidor');

select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select throws_ok($$ select public.register_push_token('no-es-un-token', 'driver', 'android') $$,
  '22023', 'INVALID_INPUT', 'Rechaza tokens con formato inválido');
select lives_ok($$ select public.register_push_token('ExponentPushToken[moto1aaaaaa]', 'driver', 'android') $$,
  'Un repartidor registra su token');
select lives_ok($$ select public.register_push_token('ExponentPushToken[moto1aaaaaa]', 'driver', 'android') $$,
  'Registrar el mismo token otra vez es idempotente');

select tests.login_as('00000000-0000-0000-0000-0000000000d3');
select public.register_push_token('ExponentPushToken[moto3cccccc]', 'driver', 'ios');

select throws_ok($$ select count(*) from private.push_tokens $$,
  '42501', null, 'La tabla de tokens no es accesible desde la API');

-- =============================================================================
-- Avisos por cambios de pedido
-- =============================================================================
select tests.login_as('00000000-0000-0000-0000-0000000000c1');
insert into tests.ctx values ('o1', public.create_order(
  '00000000-0000-0000-0000-000000001001',
  '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":2}]',
  -41.95, -71.52, 'Casa azul', 'CASH', '00000000-0000-0000-0000-000000004001'));

reset role;
select is((select count(*)::int from private.push_outbox where kind = 'order_new'), 0,
  'Sin token del comercio, no se encola el aviso de pedido nuevo');

set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select public.merchant_accept_order((select id from tests.ctx where key = 'o1'));
select public.merchant_start_preparing((select id from tests.ctx where key = 'o1'));

reset role;
select is((select count(*)::int from private.push_outbox), 0, 'Aceptar o preparar no avisa a repartidores');

set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select public.merchant_mark_ready((select id from tests.ctx where key = 'o1'));

reset role;
select is(
  (select array_agg(user_id order by user_id) from private.push_outbox where kind = 'order_available'),
  array['00000000-0000-0000-0000-0000000000d1']::uuid[],
  'Pedido listo: avisa solo a repartidores conectados de la zona con token');
select ok(
  (select body like 'A % · Envío $ % · cobrás $ % en efectivo' from private.push_outbox where kind = 'order_available'),
  'El aviso incluye distancia, envío y cobro en efectivo');
select ok(
  (select position('Casa azul' in title || body) = 0 from private.push_outbox where kind = 'order_available'),
  'El aviso no incluye la dirección ni la referencia del cliente');
select is((select data ->> 'screen' from private.push_outbox where kind = 'order_available'),
  'disponibles', 'El aviso abre Pedidos disponibles');

-- Repetir la transición no duplica el aviso.
select private.push_enqueue('00000000-0000-0000-0000-0000000000d1', 'driver', 'order_available',
  (select id from tests.ctx where key = 'o1'), 't', 'b', '{}');
select is((select count(*)::int from private.push_outbox where kind = 'order_available'), 1,
  'El mismo aviso no se encola dos veces');

-- El repartidor lo toma él mismo: no se le avisa la asignación.
set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select public.driver_claim_order((select id from tests.ctx where key = 'o1'));

reset role;
select is((select count(*)::int from private.push_outbox where kind = 'order_assigned'), 0,
  'Tomar un pedido uno mismo no genera aviso de asignación');

-- El admin cancela el pedido en curso: se avisa al repartidor.
set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000ad', 'aal2');
select public.admin_cancel_order((select id from tests.ctx where key = 'o1'), 'Prueba de cancelación');

reset role;
select is(
  (select user_id from private.push_outbox where kind = 'order_cancelled'),
  '00000000-0000-0000-0000-0000000000d1'::uuid,
  'Cancelar un pedido en curso avisa a su repartidor');


-- =============================================================================
-- Web Push del comercio
-- =============================================================================
set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select throws_ok($q$ select public.register_web_push('https://fcm.googleapis.com/fcm/send/abc', repeat('A', 87), repeat('B', 22), 'test') $q$,
  '42501', 'FORBIDDEN', 'Un repartidor no puede registrar Web Push de comercio');

select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select throws_ok($q$ select public.register_web_push('https://evil.example.com/push', repeat('A', 87), repeat('B', 22), 'test') $q$,
  '22023', 'INVALID_INPUT', 'Rechaza endpoints que no son de un servicio de push conocido');
select lives_ok($q$ select public.register_web_push('https://fcm.googleapis.com/fcm/send/abc', repeat('A', 87), repeat('B', 22), 'test') $q$,
  'El comercio registra su navegador');

select tests.login_as('00000000-0000-0000-0000-0000000000c1');
insert into tests.ctx values ('o2', public.create_order(
  '00000000-0000-0000-0000-000000001001',
  '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":1}]',
  -41.95, -71.52, 'Casa verde', 'CASH', '00000000-0000-0000-0000-000000004002'));

reset role;
select is((select user_id from private.push_outbox where kind = 'order_new'),
  '00000000-0000-0000-0000-0000000000b1'::uuid, 'Pedido nuevo en efectivo: se avisa al comercio');
select ok((select position('Casa verde' in title || body) = 0 from private.push_outbox where kind = 'order_new'),
  'El aviso al comercio no incluye la referencia del cliente');

-- =============================================================================
-- Despacho (service_role) y baja de tokens
-- =============================================================================
set local role service_role;
select is((select count(*)::int from public.push_claim_batch(100)), 3,
  'push_claim_batch devuelve un mensaje por aviso y destino (Expo y Web)');
select public.push_finish(
  (select array_agg(id) from private.push_outbox where kind = 'order_available'),
  '{}'::jsonb, array['ExponentPushToken[moto1aaaaaa]']);

reset role;
select is((select count(*)::int from private.push_tokens where user_id = '00000000-0000-0000-0000-0000000000d1'), 0,
  'push_finish borra los tokens que Expo dio de baja');

set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000d3');
select public.unregister_push_token('ExponentPushToken[moto3cccccc]');
reset role;
select is((select count(*)::int from private.push_tokens), 0, 'Cerrar sesión da de baja el token del dispositivo');

select * from finish();
rollback;
