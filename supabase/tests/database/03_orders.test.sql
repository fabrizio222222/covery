-- =============================================================================
-- Tests del ciclo de vida del pedido: precios en servidor, aislamiento por
-- recurso, máquina de estados, toma de pedidos y control de efectivo.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;

select plan(50);

create schema tests;
create function tests.login_as(p_user uuid, p_aal text default 'aal1')
returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
grant usage on schema tests to anon, authenticated;
grant execute on function tests.login_as(uuid, text) to anon, authenticated;

-- IDs de pedidos creados durante la prueba
create table tests.ctx (key text primary key, id uuid);
grant select, insert on tests.ctx to authenticated;

-- -----------------------------------------------------------------------------
-- Datos de prueba (polígonos ficticios, NO son los límites reales)
-- -----------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'cliente1@test.local'),
  ('00000000-0000-0000-0000-0000000000c2', 'cliente2@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', 'comercio1@test.local'),
  ('00000000-0000-0000-0000-0000000000b2', 'comercio2@test.local'),
  ('00000000-0000-0000-0000-0000000000d1', 'moto1@test.local'),
  ('00000000-0000-0000-0000-0000000000d2', 'moto2@test.local'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@test.local');

update public.profiles set role = 'merchant'
  where id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2');
update public.profiles set role = 'driver'
  where id in ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2');
update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-0000000000ad';

insert into public.zones (id, code, name, province, boundary) values
  ('00000000-0000-0000-0000-000000002001', 'NODO_A', 'Zona A', 'Rio Negro',
   'SRID=4326;POLYGON((-71.60 -42.02, -71.45 -42.02, -71.45 -41.90, -71.60 -41.90, -71.60 -42.02))'),
  ('00000000-0000-0000-0000-000000002002', 'NODO_B', 'Zona B', 'Chubut',
   'SRID=4326;POLYGON((-71.70 -42.15, -71.55 -42.15, -71.55 -42.03, -71.70 -42.03, -71.70 -42.15))');

insert into public.merchants (id, owner_id, zone_id, name, category, status, location, visual_reference, is_open) values
  ('00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-0000000000b1',
   '00000000-0000-0000-0000-000000002001', 'Comercio 1', 'GASTRONOMY', 'approved',
   'SRID=4326;POINT(-71.53 -41.96)', 'Frente a la plaza', true),
  ('00000000-0000-0000-0000-000000001002', '00000000-0000-0000-0000-0000000000b2',
   '00000000-0000-0000-0000-000000002001', 'Comercio 2', 'MARKET', 'approved',
   'SRID=4326;POINT(-71.52 -41.95)', 'Esquina roja', true);

insert into public.products (id, merchant_id, name, price, is_available) values
  ('00000000-0000-0000-0000-000000003001', '00000000-0000-0000-0000-000000001001', 'Empanada', 1500, true),
  ('00000000-0000-0000-0000-000000003002', '00000000-0000-0000-0000-000000001001', 'Agotado',  1000, false),
  ('00000000-0000-0000-0000-000000003003', '00000000-0000-0000-0000-000000001002', 'Yerba',    4000, true);

insert into public.drivers (id, zone_id, vehicle_type, status, is_online) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-000000002001', 'MOTO', 'approved', true),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-000000002001', 'MOTO', 'approved', true);

-- =============================================================================
-- Creación del pedido
-- =============================================================================
set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000c1');

select lives_ok($$
  insert into tests.ctx values ('o1', public.create_order(
    '00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":2}]',
    -41.95, -71.52, 'Casa azul con portón verde', 'CASH',
    '00000000-0000-0000-0000-000000004001'))
$$, 'Un cliente crea un pedido');

select is(
  public.create_order(
    '00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":2}]',
    -41.95, -71.52, 'Casa azul con portón verde', 'CASH',
    '00000000-0000-0000-0000-000000004001'),
  (select id from tests.ctx where key = 'o1'),
  'Reintentar con el mismo client_request_id devuelve el mismo pedido');

select throws_ok($$
  select public.create_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003003","quantity":1}]',
    -41.95, -71.52, 'Casa azul', 'CASH', gen_random_uuid())
$$, 'P0001', 'PRODUCT_UNAVAILABLE', 'No se pueden pedir productos de otro comercio');

select throws_ok($$
  select public.create_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003002","quantity":1}]',
    -41.95, -71.52, 'Casa azul', 'CASH', gen_random_uuid())
$$, 'P0001', 'PRODUCT_UNAVAILABLE', 'No se pueden pedir productos no disponibles');

select throws_ok($$
  select public.create_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"no-es-un-uuid","quantity":1}]',
    -41.95, -71.52, 'Casa azul', 'CASH', gen_random_uuid())
$$, '22023', 'INVALID_INPUT', 'Un UUID mal formado devuelve INVALID_INPUT sin detalles internos');

select throws_ok($$
  select public.create_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":0}]',
    -41.95, -71.52, 'Casa azul', 'CASH', gen_random_uuid())
$$, '22023', 'INVALID_INPUT', 'Cantidad 0 es inválida');

select throws_ok($$
  select public.create_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":1},
      {"product_id":"00000000-0000-0000-0000-000000003001","quantity":1}]',
    -41.95, -71.52, 'Casa azul', 'CASH', gen_random_uuid())
$$, '22023', 'INVALID_INPUT', 'Productos duplicados son inválidos');

select throws_ok($$
  select public.create_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":1}]',
    -40.00, -70.00, 'Casa azul', 'CASH', gen_random_uuid())
$$, 'P0001', 'OUT_OF_COVERAGE', 'Destino fuera de cobertura');

select throws_ok($$
  select public.create_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":1}]',
    -42.08, -71.62, 'Casa azul', 'CASH', gen_random_uuid())
$$, 'P0001', 'BELOW_MINIMUM_ORDER', 'Interurbano exige el pedido mínimo');

select throws_ok($$
  select public.create_order('00000000-0000-0000-0000-000000001001',
    '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":1}]',
    -41.95, -71.52, 'Casa azul', 'BITCOIN', gen_random_uuid())
$$, '22023', 'INVALID_INPUT', 'Medio de pago inválido');

-- Montos calculados por el servidor
reset role;

select is(
  (select subtotal_amount from public.orders where id = (select id from tests.ctx where key = 'o1')),
  3000.00::numeric, 'Subtotal calculado con el precio de la base (2 x 1500)');

select is(
  (select commission_amount from public.orders where id = (select id from tests.ctx where key = 'o1')),
  540.00::numeric, 'Comisión 18% calculada en el servidor');

select is(
  (select delivery_fee from public.orders where id = (select id from tests.ctx where key = 'o1')),
  (select round(2000 + 400 * round((extensions.st_distance(
     'SRID=4326;POINT(-71.53 -41.96)'::extensions.geography,
     'SRID=4326;POINT(-71.52 -41.95)'::extensions.geography) / 1000.0)::numeric, 2), 2)),
  'Envío local = base + km x tarifa de la zona');

select ok(
  (select total_amount = subtotal_amount + delivery_fee and not is_interurban
   from public.orders where id = (select id from tests.ctx where key = 'o1')),
  'Total = subtotal + envío');

select is(
  (select product_name || ':' || unit_price from public.order_items
   where order_id = (select id from tests.ctx where key = 'o1')),
  'Empanada:1500.00', 'El ítem congela nombre y precio');

-- =============================================================================
-- Aislamiento por recurso
-- =============================================================================
set local role authenticated;

select tests.login_as('00000000-0000-0000-0000-0000000000c2');
select is((select count(*)::int from public.orders), 0, 'Otro cliente no ve el pedido');
select is((select count(*)::int from public.order_items), 0, 'Otro cliente no ve los ítems');
select throws_ok(
  format('select public.client_cancel_order(%L)', (select id from tests.ctx where key = 'o1')),
  'P0002', 'NOT_FOUND', 'Otro cliente no puede cancelar el pedido');

select tests.login_as('00000000-0000-0000-0000-0000000000b2');
select is((select count(*)::int from public.merchant_orders), 0, 'Otro comercio no ve el pedido');
select throws_ok(
  format('select public.merchant_accept_order(%L)', (select id from tests.ctx where key = 'o1')),
  'P0002', 'NOT_FOUND', 'Otro comercio no puede aceptar el pedido');

select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select throws_ok(
  format('select public.driver_claim_order(%L)', (select id from tests.ctx where key = 'o1')),
  'P0001', 'ORDER_NOT_AVAILABLE', 'No se puede tomar un pedido que no está listo');
select is((select count(*)::int from public.driver_list_available_orders()), 0,
  'Un pedido sin preparar no aparece como disponible');

-- =============================================================================
-- Comercio: aceptar → preparar → listo
-- =============================================================================
select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from public.merchant_orders), 1, 'El comercio ve su pedido');
select is((select count(*)::int from public.orders), 0,
  'El comercio no accede a la tabla base (domicilio del cliente)');
select lives_ok(
  format('select public.merchant_accept_order(%L)', (select id from tests.ctx where key = 'o1')),
  'El comercio acepta');

select tests.login_as('00000000-0000-0000-0000-0000000000c1');
select throws_ok(
  format('select public.client_cancel_order(%L)', (select id from tests.ctx where key = 'o1')),
  'P0001', 'INVALID_ORDER_STATE', 'El cliente no puede cancelar un pedido ya aceptado');

select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select lives_ok(
  format('select public.merchant_start_preparing(%L)', (select id from tests.ctx where key = 'o1')),
  'El comercio empieza a preparar');
select lives_ok(
  format('select public.merchant_mark_ready(%L)', (select id from tests.ctx where key = 'o1')),
  'El comercio marca el pedido listo');
select throws_ok(
  format('select public.merchant_mark_ready(%L)', (select id from tests.ctx where key = 'o1')),
  'P0001', 'INVALID_ORDER_STATE', 'No se puede repetir una transición');

-- =============================================================================
-- Repartidor: tomar → retirar → entregar
-- =============================================================================
select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select is((select count(*)::int from public.driver_list_available_orders()), 1,
  'El pedido listo aparece como disponible');
select is((select count(*)::int from public.orders), 0,
  'Antes de tomarlo, el repartidor no ve el pedido (ni el domicilio)');
select lives_ok(
  format('select public.driver_claim_order(%L)', (select id from tests.ctx where key = 'o1')),
  'El repartidor toma el pedido');

select tests.login_as('00000000-0000-0000-0000-0000000000d2');
select throws_ok(
  format('select public.driver_claim_order(%L)', (select id from tests.ctx where key = 'o1')),
  'P0001', 'ORDER_NOT_AVAILABLE', 'Otro repartidor no puede tomar el mismo pedido');
select throws_ok(
  format('select public.driver_mark_picked_up(%L)', (select id from tests.ctx where key = 'o1')),
  'P0002', 'NOT_FOUND', 'Otro repartidor no puede avanzar el pedido');

select tests.login_as('00000000-0000-0000-0000-0000000000d1');
select lives_ok(
  format('select public.driver_mark_picked_up(%L)', (select id from tests.ctx where key = 'o1')),
  'El repartidor retira el pedido');
select lives_ok(
  format('select public.driver_mark_delivered(%L)', (select id from tests.ctx where key = 'o1')),
  'El repartidor entrega el pedido');
select is((select count(*)::int from public.orders), 0,
  'Tras la entrega, el repartidor deja de ver el domicilio');
select is((select count(*)::int from public.driver_order_history), 1,
  'El repartidor conserva su historial sin domicilio');

select tests.login_as('00000000-0000-0000-0000-0000000000c1');
select throws_ok(
  format('select * from public.get_order_driver_location(%L)', (select id from tests.ctx where key = 'o1')),
  'P0002', 'NOT_FOUND', 'Tras la entrega, el cliente ya no ve la ubicación del repartidor');

reset role;
select ok(
  (select status = 'DELIVERED' and payment_status = 'PAID' and delivered_at is not null
   from public.orders where id = (select id from tests.ctx where key = 'o1')),
  'Pedido entregado y cobrado');
select is(
  (select cash_on_hand from public.drivers where id = '00000000-0000-0000-0000-0000000000d1'),
  (select total_amount from public.orders where id = (select id from tests.ctx where key = 'o1')),
  'El efectivo cobrado se suma al repartidor');
select is(
  (select count(*)::int from public.order_events where order_id = (select id from tests.ctx where key = 'o1')),
  7, 'Cada cambio de estado queda en el historial');

-- =============================================================================
-- Límite de efectivo
-- =============================================================================
update public.drivers set cash_on_hand = 29999 where id = '00000000-0000-0000-0000-0000000000d2';

set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000c2');
insert into tests.ctx values ('o2', public.create_order(
  '00000000-0000-0000-0000-000000001001',
  '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":1}]',
  -41.95, -71.52, 'Cabaña de troncos', 'CASH', gen_random_uuid()));

select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select public.merchant_accept_order((select id from tests.ctx where key = 'o2'));
select public.merchant_start_preparing((select id from tests.ctx where key = 'o2'));
select public.merchant_mark_ready((select id from tests.ctx where key = 'o2'));

select tests.login_as('00000000-0000-0000-0000-0000000000d2');
select throws_ok(
  format('select public.driver_claim_order(%L)', (select id from tests.ctx where key = 'o2')),
  'P0001', 'CASH_LIMIT_EXCEEDED', 'Un repartidor sobre su límite de efectivo no toma pedidos en efectivo');

-- =============================================================================
-- Productos: el comercio solo gestiona los suyos
-- =============================================================================
select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select lives_ok($$
  insert into public.products (merchant_id, name, price)
  values ('00000000-0000-0000-0000-000000001001', 'Nuevo', 100)
$$, 'El comercio agrega productos a su menú');
select throws_ok($$
  insert into public.products (merchant_id, name, price)
  values ('00000000-0000-0000-0000-000000001002', 'Intruso', 1)
$$, '42501', null, 'El comercio no agrega productos a otro comercio');

update public.products set price = 1 where id = '00000000-0000-0000-0000-000000003003';

select tests.login_as('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$
  insert into public.products (merchant_id, name, price)
  values ('00000000-0000-0000-0000-000000001001', 'Gratis', 0)
$$, '42501', null, 'Un cliente no puede crear productos');

reset role;
select is(
  (select price from public.products where id = '00000000-0000-0000-0000-000000003003'),
  4000.00::numeric, 'El comercio no puede cambiar precios de otro comercio');

set local role anon;
select is(
  (select count(*)::int from public.products where merchant_id = '00000000-0000-0000-0000-000000001001'),
  2, 'El público ve solo los productos disponibles');
reset role;

-- =============================================================================
-- Admin: liquidación de efectivo auditada
-- =============================================================================
set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000ad', 'aal2');
select lives_ok($$
  select public.admin_settle_driver_cash('00000000-0000-0000-0000-0000000000d2', 9999)
$$, 'Admin registra la entrega de efectivo');
reset role;

select is(
  (select count(*)::int from public.audit_log where action = 'settle_cash'),
  1, 'La liquidación queda auditada');

select * from finish();
rollback;
