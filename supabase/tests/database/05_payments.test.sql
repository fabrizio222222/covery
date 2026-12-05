-- =============================================================================
-- Tests de pagos con Mercado Pago: solo service_role marca pagos, validación
-- de monto/moneda/modo, idempotencia y casos que requieren revisión.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;

select plan(24);

create schema tests;
create function tests.login_as(p_user uuid, p_aal text default 'aal1')
returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
$$;
create function tests.as_service_role()
returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true);
$$;
grant usage on schema tests to anon, authenticated, service_role;
grant execute on all functions in schema tests to anon, authenticated, service_role;

create table tests.ctx (key text primary key, id uuid);
grant select, insert on tests.ctx to authenticated, service_role;

-- Atajo: registra un pago como lo haría mp-webhook (modo prueba).
create function tests.pay(p_id bigint, p_order uuid, p_amount numeric,
                          p_status text default 'approved', p_currency text default 'ARS',
                          p_live boolean default false)
returns text language sql as $$
  select public.mp_record_payment(p_id, p_status, 'accredited', p_amount, p_currency,
                                  p_live, p_order::text, now(), false);
$$;
grant execute on function tests.pay(bigint, uuid, numeric, text, text, boolean) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Datos
-- -----------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'cliente@test.local'),
  ('00000000-0000-0000-0000-0000000000c2', 'cliente2@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', 'comercio@test.local'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@test.local');
update public.profiles set role = 'merchant' where id = '00000000-0000-0000-0000-0000000000b1';
update public.profiles set role = 'admin'    where id = '00000000-0000-0000-0000-0000000000ad';

insert into public.zones (id, code, name, province, boundary) values
  ('00000000-0000-0000-0000-000000002001', 'NODO_PAGO', 'Zona', 'Rio Negro',
   'SRID=4326;POLYGON((-71.60 -42.02, -71.45 -42.02, -71.45 -41.90, -71.60 -41.90, -71.60 -42.02))');
insert into public.merchants (id, owner_id, zone_id, name, category, status, location, visual_reference, is_open) values
  ('00000000-0000-0000-0000-000000001001', '00000000-0000-0000-0000-0000000000b1',
   '00000000-0000-0000-0000-000000002001', 'Comercio', 'GASTRONOMY', 'approved',
   'SRID=4326;POINT(-71.53 -41.96)', 'Plaza', true);
insert into public.products (id, merchant_id, name, price) values
  ('00000000-0000-0000-0000-000000003001', '00000000-0000-0000-0000-000000001001', 'Empanada', 1500);

set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000c1');
insert into tests.ctx values
  ('mp', public.create_order('00000000-0000-0000-0000-000000001001',
     '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":2}]',
     -41.95, -71.52, 'Casa azul', 'TRANSFER_MP', gen_random_uuid())),
  ('cash', public.create_order('00000000-0000-0000-0000-000000001001',
     '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":1}]',
     -41.95, -71.52, 'Casa azul', 'CASH', gen_random_uuid())),
  ('cancel', public.create_order('00000000-0000-0000-0000-000000001001',
     '[{"product_id":"00000000-0000-0000-0000-000000003001","quantity":3}]',
     -41.95, -71.52, 'Casa azul', 'TRANSFER_MP', gen_random_uuid()));
select public.client_cancel_order((select id from tests.ctx where key = 'cancel'));
reset role;

create function tests.total(p_key text) returns numeric language sql stable as $$
  select o.total_amount from public.orders o join tests.ctx c on c.id = o.id where c.key = p_key;
$$;
create function tests.oid(p_key text) returns uuid language sql stable as $$
  select id from tests.ctx where key = p_key;
$$;
grant execute on function tests.total(text), tests.oid(text) to authenticated, service_role;

-- =============================================================================
-- Nadie más que service_role puede registrar pagos
-- =============================================================================
set local role anon;
select throws_ok($$ select tests.pay(1, tests.oid('mp'), 1) $$, '42501', null, 'anon no registra pagos');

set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000c1');
select throws_ok($$ select tests.pay(1, tests.oid('mp'), tests.total('mp')) $$, '42501', null,
  'El cliente no puede marcar su pedido como pagado');

-- JWT que dice service_role pero rol de base authenticated: sigue sin permiso.
select tests.as_service_role();
select throws_ok($$ select tests.pay(1, tests.oid('mp'), tests.total('mp')) $$, '42501', null,
  'Un claim role=service_role falsificado no alcanza');

select tests.login_as('00000000-0000-0000-0000-0000000000ad', 'aal2');
select throws_ok($$ select tests.pay(1, tests.oid('mp'), tests.total('mp')) $$, '42501', null,
  'Ni siquiera un admin registra pagos a mano');

-- =============================================================================
-- El comercio no acepta un pedido MP sin pagar
-- =============================================================================
select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select throws_ok(format('select public.merchant_accept_order(%L)', tests.oid('mp')),
  'P0001', 'PAYMENT_PENDING', 'El comercio no acepta pedidos de Mercado Pago sin pagar');
select lives_ok(format('select public.merchant_accept_order(%L)', tests.oid('cash')),
  'Los pedidos en efectivo se aceptan sin pago previo');

-- =============================================================================
-- Link de pago: solo el dueño, solo pedidos MP pendientes
-- =============================================================================
select tests.login_as('00000000-0000-0000-0000-0000000000c1');
select is((select total_amount from public.get_order_for_payment(tests.oid('mp'))), tests.total('mp'),
  'El monto del link de pago sale de la base');
select throws_ok(format('select * from public.get_order_for_payment(%L)', tests.oid('cash')),
  'P0001', 'ORDER_NOT_PAYABLE', 'Un pedido en efectivo no genera link de pago');
select tests.login_as('00000000-0000-0000-0000-0000000000c2');
select throws_ok(format('select * from public.get_order_for_payment(%L)', tests.oid('mp')),
  'P0002', 'NOT_FOUND', 'Otro cliente no puede generar el link de pago');

-- =============================================================================
-- service_role (mp-webhook)
-- =============================================================================
reset role;
set local role service_role;
select tests.as_service_role();

select is(tests.pay(100, tests.oid('mp'), tests.total('mp'), 'pending'), 'not_approved',
  'Un pago pendiente no marca el pedido');
select is(tests.pay(101, tests.oid('mp'), tests.total('mp') - 1), 'amount_mismatch',
  'Un monto distinto al total no marca el pedido');
select is(tests.pay(102, tests.oid('mp'), tests.total('mp'), 'approved', 'USD'), 'amount_mismatch',
  'Otra moneda no marca el pedido');
select is(tests.pay(103, tests.oid('mp'), tests.total('mp'), 'approved', 'ARS', true), 'wrong_mode',
  'Un pago live no se acepta en un entorno de prueba (y viceversa)');
select is(tests.pay(104, gen_random_uuid(), tests.total('mp')), 'unknown_order',
  'Una referencia que no es un pedido se ignora');
select is(tests.pay(105, tests.oid('cash'), tests.total('cash')), 'order_not_payable',
  'Un pago MP no marca un pedido en efectivo');

reset role;
select is((select payment_status from public.orders where id = tests.oid('mp')), 'PENDING',
  'Tras pagos inválidos el pedido sigue PENDING');
set local role service_role;
select tests.as_service_role();

select is(tests.pay(200, tests.oid('mp'), tests.total('mp')), 'applied',
  'Pago aprobado con monto exacto: se aplica');
select is(tests.pay(200, tests.oid('mp'), tests.total('mp')), 'already_applied',
  'La misma notificación repetida es idempotente');
select is(tests.pay(201, tests.oid('mp'), tests.total('mp')), 'duplicate_payment',
  'Un segundo pago del mismo pedido se marca para devolución');
select is(tests.pay(300, tests.oid('cancel'), tests.total('cancel')), 'order_cancelled',
  'Un pago de un pedido cancelado no lo marca y queda para devolución');

reset role;
select ok(
  (select payment_status = 'PAID' from public.orders where id = tests.oid('mp'))
  and (select times_seen = 2 from public.mp_payments where mp_payment_id = 200),
  'El pedido quedó PAID una sola vez y la repetición se contó');
select is(
  (select count(*)::int from public.audit_log where action = 'mp_payment_needs_review'),
  4, 'Montos o monedas distintos (2), pago duplicado y pedido cancelado quedan para revisión');

set local role authenticated;
select tests.login_as('00000000-0000-0000-0000-0000000000b1');
select lives_ok(format('select public.merchant_accept_order(%L)', tests.oid('mp')),
  'Con el pago confirmado, el comercio acepta el pedido');
select tests.login_as('00000000-0000-0000-0000-0000000000c1');
select is((select count(*)::int from public.mp_payments), 0, 'El cliente no ve el registro de pagos');
reset role;

select * from finish();
rollback;
