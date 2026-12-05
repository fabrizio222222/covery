-- =============================================================================
-- RPC de las apps móviles: cotización del checkout (quote_order) y pedido en
-- curso del repartidor (driver_get_active_order).
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;

select plan(21);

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

-- Aislar de las zonas del seed (la transacción termina en rollback).
update public.zones set is_active = false;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'cliente1@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', 'comercio1@test.local'),
  ('00000000-0000-0000-0000-0000000000d1', 'moto1@test.local'),
  ('00000000-0000-0000-0000-0000000000d2', 'moto2@test.local'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@test.local');

update public.profiles set phone = '+5492944000001', full_name = 'Cliente Uno'
  where id = '00000000-0000-0000-0000-0000000000c1';
update public.profiles set role = 'merchant' where id = '00000000-0000-0000-0000-0000000000b1';
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000ad';
update public.profiles set role = 'driver'
  where id in ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2');

insert into public.zones (id, code, name, province, boundary) values
  ('00000000-0000-0000-0000-000000002001', 'NODO_A', 'Zona A', 'Rio Negro',
   'SRID=4326;POLYGON((-71.60 -42.02, -71.45 -42.02, -71.45 -41.90, -71.60 -41.90, -71.60 -42.02))');

insert into public.merchants (id, owner_id, zone_id, name, category, status, location, visual_reference, is_open) values
  ('00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-0000000000b1',
   '00000000-0000-0000-0000-000000002001', 'Comercio 1', 'GASTRONOMY', 'approved',
   'SRID=4326;POINT(-71.53 -41.96)', 'Frente a la plaza', true);

insert into public.products (id, merchant_id, name, price, is_available) values
  ('00000000-0000-0000-0000-000000003001', '00000000-0000-0000-0000-000000001001', 'Empanada', 1500, true),
  ('00000000-0000-0000-0000-000000003002', '00000000-0000-0000-0000-000000001001', 'Agotado',  1000, false);

insert into public.drivers (id, zone_id, vehicle_type, status, is_online) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000002001', 'MOTO', 'approved', true),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-000000002001', 'MOTO', 'approved', true);

-- =============================================================================
-- quote_order
-- =============================================================================
set local role anon;
select throws_ok($$
  select * from public.quote_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":2}]', -41.95, -71.52)
$$, '42501', null, 'Sin sesión no se puede cotizar');

set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select throws_ok($$
  select * from public.quote_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":2}]', -41.95, -71.52)
$$, '42501', 'FORBIDDEN', 'Un repartidor no puede cotizar pedidos');

select tests.login_as('00000000-0000-0000-0000-0000000000c1');
select is(
  (select subtotal from public.quote_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":2}]', -41.95, -71.52)),
  3000.00::numeric, 'La cotización usa los precios de la base');

select throws_ok($$
  select * from public.quote_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003002","quantity":1}]', -41.95, -71.52)
$$, 'P0001', 'PRODUCT_UNAVAILABLE', 'No cotiza productos no disponibles');

select throws_ok($$
  select * from public.quote_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":1}]', -41.50, -71.10)
$$, 'P0001', 'OUT_OF_COVERAGE', 'No cotiza fuera de la cobertura');

select is(
  (select count(*)::int from public.orders), 0, 'Cotizar no crea pedidos');

insert into tests.ctx values ('o1', public.create_order(
  '00000000-0000-0000-0000-000000001001',
  '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":2}]',
  -41.95, -71.52, 'Casa azul con portón verde', 'CASH',
  '00000000-0000-0000-0000-000000004001'));

select is(
  (select row(q.subtotal, q.delivery_fee, q.total)::text
   from public.quote_order('00000000-0000-0000-0000-000000001001',
     '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":2}]', -41.95, -71.52) q),
  (select row(o.subtotal_amount, o.delivery_fee, o.total_amount)::text
   from public.orders o where o.id = (select id from tests.ctx where key = 'o1')),
  'La cotización coincide con lo que cobra create_order');

-- =============================================================================
-- driver_get_active_order
-- =============================================================================
select throws_ok($$ select * from public.driver_get_active_order() $$,
  '42501', 'FORBIDDEN', 'Un cliente no puede usar la RPC del repartidor');

select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select is((select count(*)::int from public.driver_get_active_order()), 0,
  'Sin pedido asignado no devuelve nada');

-- El comercio prepara el pedido y el repartidor 1 lo toma.
select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select public.merchant_accept_order((select id from tests.ctx where key = 'o1'));
select public.merchant_start_preparing((select id from tests.ctx where key = 'o1'));
select public.merchant_mark_ready((select id from tests.ctx where key = 'o1'));

select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select is((select count(*)::int from public.driver_get_active_order()), 0,
  'Un pedido listo pero no tomado no aparece como activo (sin domicilio)');
select public.driver_claim_order((select id from tests.ctx where key = 'o1'));

select is((select order_id from public.driver_get_active_order()),
  (select id from tests.ctx where key = 'o1'), 'Tras tomarlo, el repartidor ve su pedido en curso');
select is((select delivery_reference from public.driver_get_active_order()),
  'Casa azul con portón verde', 'Ve la referencia de entrega');
select ok((select abs(delivery_lat + 41.95) < 0.000001 and abs(delivery_lng + 71.52) < 0.000001
           from public.driver_get_active_order()), 'Ve las coordenadas de entrega');
select is((select client_phone from public.driver_get_active_order()),
  '+5492944000001', 'Ve el teléfono del cliente mientras el pedido está en curso');
select is((select items from public.driver_get_active_order()),
  '[{"name": "Empanada", "quantity": 2}]'::jsonb, 'Ve los productos a retirar');

select tests.login_as('00000000-0000-0000-0000-0000000000d2');
select is((select count(*)::int from public.driver_get_active_order()), 0,
  'Otro repartidor no ve el pedido');

select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select public.driver_mark_picked_up((select id from tests.ctx where key = 'o1'));
select is((select status from public.driver_get_active_order()), 'PICKED_UP',
  'Sigue visible tras retirarlo');
select public.driver_mark_delivered((select id from tests.ctx where key = 'o1'));
select is((select count(*)::int from public.driver_get_active_order()), 0,
  'Entregado: deja de ver el domicilio y el teléfono del cliente');

-- Un pedido cancelado en curso: el repartidor deja de ver al cliente.
select tests.login_as('00000000-0000-0000-0000-0000000000c1');
insert into tests.ctx values ('o2', public.create_order(
  '00000000-0000-0000-0000-000000001001',
  '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":1}]',
  -41.95, -71.52, 'Casa azul con portón verde', 'CASH',
  '00000000-0000-0000-0000-000000004002'));
select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select public.merchant_accept_order((select id from tests.ctx where key = 'o2'));
select public.merchant_start_preparing((select id from tests.ctx where key = 'o2'));
select public.merchant_mark_ready((select id from tests.ctx where key = 'o2'));
select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select public.driver_claim_order((select id from tests.ctx where key = 'o2'));
select is((select client_phone from public.driver_get_active_order()),
  '+5492944000001', 'Con un nuevo pedido asignado vuelve a ver el teléfono');

select tests.login_as('00000000-0000-0000-0000-0000000000ad', 'aal2');
select public.admin_cancel_order((select id from tests.ctx where key = 'o2'), 'Cliente no responde');

select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select is((select count(*)::int from public.driver_get_active_order()), 0,
  'Cancelado: deja de ver el domicilio y el teléfono del cliente');
select is((select count(*)::int from public.orders), 0,
  'Tampoco ve pedidos terminados en la tabla de pedidos');

select * from finish();
rollback;
