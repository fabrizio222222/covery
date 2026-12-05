-- =============================================================================
-- COVERY · Migración 4/4 · Funciones de negocio (RPC)
--
-- Toda escritura sensible pasa por aquí. Cada función:
--   1. Verifica identidad, cuenta activa y rol (private.require_role).
--   2. Verifica la PROPIEDAD del recurso (es su pedido / su comercio).
--   3. Valida la transición de estado y las reglas de negocio.
--   4. Calcula montos en el servidor: nunca confía en precios del cliente.
--   5. Falla con códigos estables (ver packages/shared/src/error-codes.ts).
--
-- Un recurso ajeno responde NOT_FOUND (igual que uno inexistente) para no
-- revelar qué IDs existen.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers internos
-- -----------------------------------------------------------------------------

-- Cambia el estado de un pedido y registra el evento. El llamador ya validó
-- permisos y estado de origen, y tiene el pedido bloqueado (FOR UPDATE).
create or replace function private.set_order_status(
  p_order_id uuid,
  p_to       text,
  p_actor    uuid,
  p_note     text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from text;
begin
  select o.status into v_from from public.orders o where o.id = p_order_id;

  update public.orders o
  set status        = p_to,
      delivered_at  = case when p_to = 'DELIVERED' then now() else o.delivered_at end,
      cancel_reason = case when p_to = 'CANCELLED' then p_note else o.cancel_reason end,
      cancelled_by  = case when p_to = 'CANCELLED' then p_actor else o.cancelled_by end
  where o.id = p_order_id;

  insert into public.order_events (order_id, from_status, to_status, actor_id, note)
  values (p_order_id, v_from, p_to, p_actor, p_note);
end;
$$;

-- Normaliza un texto libre: recorta espacios y valida largo.
create or replace function private.clean_text(p_value text, p_min int, p_max int)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := btrim(p_value);
begin
  if v is null or char_length(v) < p_min or char_length(v) > p_max then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  return v;
end;
$$;

-- Construye un punto validando rangos de coordenadas.
create or replace function private.make_point(p_lat double precision, p_lng double precision)
returns extensions.geography
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_lat is null or p_lng is null
     or p_lat not between -90 and 90
     or p_lng not between -180 and 180 then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  return extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
end;
$$;

-- =============================================================================
-- CLIENTE
-- =============================================================================

-- Crea un pedido. p_items: [{"product_id": "<uuid>", "quantity": 1..100}, ...]
-- Subtotal, comisión, envío y total se calculan con datos de la base.
create or replace function public.create_order(
  p_merchant_id       uuid,
  p_items             jsonb,
  p_delivery_lat      double precision,
  p_delivery_lng      double precision,
  p_visual_reference  text,
  p_payment_method    text,
  p_client_request_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid           uuid;
  v_order_id      uuid;
  v_visual_ref    text;
  v_point         extensions.geography;
  v_merchant      record;
  v_origin        public.zones%rowtype;
  v_dest          public.zones%rowtype;
  v_item_count    int;
  v_distinct      int;
  v_items_ok      boolean;
  v_valid_count   int;
  v_subtotal      numeric(12,2);
  v_distance_km   numeric(8,2);
  v_fee           numeric(12,2);
  v_commission    numeric(12,2);
begin
  v_uid := private.require_role(array['client']);

  if p_client_request_id is null then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  -- Idempotencia: el mismo intento devuelve el mismo pedido.
  select o.id into v_order_id
  from public.orders o
  where o.client_id = v_uid and o.client_request_id = p_client_request_id;
  if found then
    return v_order_id;
  end if;

  -- Validación de entrada
  if p_payment_method is null or p_payment_method not in ('CASH', 'TRANSFER_MP') then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  v_visual_ref := private.clean_text(p_visual_reference, 3, 300);
  v_point      := private.make_point(p_delivery_lat, p_delivery_lng);

  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 50 then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  begin
    select count(*),
           count(distinct x.product_id),
           coalesce(bool_and(x.product_id is not null and x.quantity between 1 and 100), false)
      into v_item_count, v_distinct, v_items_ok
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity int);
  exception when others then
    -- UUID o cantidad mal formados: no se devuelve el detalle del parser.
    perform private.fail('INVALID_INPUT', '22023');
  end;

  if not v_items_ok or v_item_count <> v_distinct then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  -- Límite anti-abuso: pedidos activos simultáneos por cliente.
  if (select count(*) from public.orders o
      where o.client_id = v_uid
        and o.status not in ('DELIVERED', 'CANCELLED')) >= 3 then
    perform private.fail('TOO_MANY_ACTIVE_ORDERS');
  end if;

  -- Comercio aprobado, abierto y en zona activa.
  select m.id, m.zone_id, m.location, m.commission_rate
    into v_merchant
  from public.merchants m
  join public.zones z on z.id = m.zone_id
  where m.id = p_merchant_id
    and m.status = 'approved'
    and m.is_open
    and z.is_active;
  if not found then
    perform private.fail('MERCHANT_UNAVAILABLE');
  end if;

  select * into v_origin from public.zones z where z.id = v_merchant.zone_id;

  -- Zona de destino: la que cubre el punto (prioriza la del comercio).
  select * into v_dest
  from public.zones z
  where z.is_active
    and extensions.st_covers(z.boundary, v_point)
  order by (z.id = v_origin.id) desc
  limit 1;
  if not found then
    perform private.fail('OUT_OF_COVERAGE');
  end if;

  -- Subtotal con precios de la base.
  select count(*), coalesce(sum(p.price * x.quantity), 0)
    into v_valid_count, v_subtotal
  from jsonb_to_recordset(p_items) as x(product_id uuid, quantity int)
  join public.products p on p.id = x.product_id
  where p.merchant_id = v_merchant.id
    and p.is_available;

  if v_valid_count <> v_item_count then
    perform private.fail('PRODUCT_UNAVAILABLE');
  end if;

  -- Tarifa de envío según la zona de origen.
  v_distance_km := round((extensions.st_distance(v_merchant.location, v_point) / 1000.0)::numeric, 2);

  if v_dest.id = v_origin.id then
    v_fee := v_origin.local_base_fee + v_origin.local_per_km_fee * v_distance_km;
  else
    if v_subtotal < v_origin.interurban_min_order then
      perform private.fail('BELOW_MINIMUM_ORDER');
    end if;
    v_fee := v_origin.interurban_base_fee + v_origin.interurban_per_km_fee * v_distance_km;
  end if;

  if v_origin.weather_surcharge_active then
    v_fee := v_fee + v_origin.weather_surcharge_amount;
  end if;

  v_fee        := round(v_fee, 2);
  v_commission := round(v_subtotal * v_merchant.commission_rate / 100, 2);

  begin
    insert into public.orders (
      client_id, client_request_id, merchant_id,
      origin_zone_code, destination_zone_code, is_interurban,
      delivery_location, visual_reference, distance_km, payment_method,
      subtotal_amount, commission_amount, delivery_fee, total_amount
    ) values (
      v_uid, p_client_request_id, v_merchant.id,
      v_origin.code, v_dest.code, v_dest.id <> v_origin.id,
      v_point, v_visual_ref, v_distance_km, p_payment_method,
      v_subtotal, v_commission, v_fee, v_subtotal + v_fee
    )
    returning id into v_order_id;
  exception when unique_violation then
    -- Reintento concurrente con el mismo client_request_id.
    select o.id into v_order_id
    from public.orders o
    where o.client_id = v_uid and o.client_request_id = p_client_request_id;
    return v_order_id;
  end;

  insert into public.order_items (order_id, product_id, product_name, quantity, unit_price)
  select v_order_id, p.id, p.name, x.quantity, p.price
  from jsonb_to_recordset(p_items) as x(product_id uuid, quantity int)
  join public.products p on p.id = x.product_id;

  insert into public.order_events (order_id, from_status, to_status, actor_id)
  values (v_order_id, null, 'CREATED', v_uid);

  return v_order_id;
end;
$$;

-- El cliente cancela solo mientras el comercio no lo aceptó.
create or replace function public.client_cancel_order(p_order_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid;
  v_order record;
begin
  v_uid := private.require_role(array['client']);

  select o.id, o.status, o.client_id into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found or v_order.client_id <> v_uid then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  if v_order.status <> 'CREATED' then
    perform private.fail('INVALID_ORDER_STATE');
  end if;

  perform private.set_order_status(
    p_order_id, 'CANCELLED', v_uid,
    case when p_reason is null then null else private.clean_text(p_reason, 1, 300) end);
end;
$$;

-- Posición del repartidor, solo para el cliente del pedido en curso.
create or replace function public.get_order_driver_location(p_order_id uuid)
returns table (lat double precision, lng double precision, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := private.require_role(array['client', 'admin']);

  if not exists (
    select 1 from public.orders o
    where o.id = p_order_id
      and o.status in ('ASSIGNED_TO_DRIVER', 'PICKED_UP')
      and (o.client_id = v_uid or private.is_admin())
  ) then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;

  return query
  select extensions.st_y(d.current_location::extensions.geometry),
         extensions.st_x(d.current_location::extensions.geometry),
         d.location_updated_at
  from public.orders o
  join public.drivers d on d.id = o.driver_id
  where o.id = p_order_id;
end;
$$;

-- =============================================================================
-- SOLICITUDES DE CUENTA (cliente → repartidor / comercio, con aprobación)
-- =============================================================================

create or replace function public.request_driver_account(p_vehicle_type text, p_zone_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := private.require_role(array['client']);

  if p_vehicle_type is null or p_vehicle_type not in ('MOTO', 'AUTO', 'BICI') then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  if not exists (select 1 from public.zones z where z.id = p_zone_id and z.is_active) then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  if exists (select 1 from public.drivers d where d.id = v_uid) then
    perform private.fail('ALREADY_REQUESTED');
  end if;

  insert into public.drivers (id, zone_id, vehicle_type, status)
  values (v_uid, p_zone_id, p_vehicle_type, 'pending');

  perform private.log_audit('request', 'drivers', v_uid::text);
end;
$$;

create or replace function public.request_merchant_account(
  p_name             text,
  p_category         text,
  p_zone_id          uuid,
  p_lat              double precision,
  p_lng              double precision,
  p_visual_reference text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid;
  v_point extensions.geography;
  v_id    uuid;
begin
  v_uid := private.require_role(array['client']);

  if p_category is null or p_category not in ('GASTRONOMY', 'MARKET', 'PHARMACY') then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  v_point := private.make_point(p_lat, p_lng);

  if not exists (
    select 1 from public.zones z
    where z.id = p_zone_id and z.is_active and extensions.st_covers(z.boundary, v_point)
  ) then
    perform private.fail('OUT_OF_COVERAGE');
  end if;

  -- MVP: un comercio por cuenta.
  if exists (select 1 from public.merchants m where m.owner_id = v_uid) then
    perform private.fail('ALREADY_REQUESTED');
  end if;

  insert into public.merchants (owner_id, zone_id, name, category, location, visual_reference, status)
  values (
    v_uid, p_zone_id,
    private.clean_text(p_name, 2, 120), p_category, v_point,
    private.clean_text(p_visual_reference, 3, 300), 'pending'
  )
  returning id into v_id;

  perform private.log_audit('request', 'merchants', v_id::text);
  return v_id;
end;
$$;

-- =============================================================================
-- COMERCIO
-- =============================================================================

create or replace function private.merchant_transition(
  p_order_id uuid,
  p_from     text,
  p_to       text,
  p_note     text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid;
  v_order record;
begin
  v_uid := private.require_role(array['merchant']);

  select o.id, o.status, o.merchant_id into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found or not private.can_manage_merchant(v_order.merchant_id) then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  if v_order.status <> p_from then
    perform private.fail('INVALID_ORDER_STATE');
  end if;

  perform private.set_order_status(p_order_id, p_to, v_uid, p_note);
end;
$$;

create or replace function public.merchant_accept_order(p_order_id uuid)
returns void language sql security definer set search_path = '' as $$
  select private.merchant_transition(p_order_id, 'CREATED', 'ACCEPTED_BY_MERCHANT');
$$;

create or replace function public.merchant_start_preparing(p_order_id uuid)
returns void language sql security definer set search_path = '' as $$
  select private.merchant_transition(p_order_id, 'ACCEPTED_BY_MERCHANT', 'PREPARING');
$$;

create or replace function public.merchant_mark_ready(p_order_id uuid)
returns void language sql security definer set search_path = '' as $$
  select private.merchant_transition(p_order_id, 'PREPARING', 'READY_FOR_PICKUP');
$$;

create or replace function public.merchant_reject_order(p_order_id uuid, p_reason text)
returns void language sql security definer set search_path = '' as $$
  select private.merchant_transition(
    p_order_id, 'CREATED', 'CANCELLED', private.clean_text(p_reason, 3, 300));
$$;

-- =============================================================================
-- REPARTIDOR
-- =============================================================================

create or replace function public.driver_set_online(p_online boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := private.require_role(array['driver']);

  if p_online is null then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  update public.drivers d
  set is_online = p_online
  where d.id = v_uid and d.status = 'approved';

  if not found then
    perform private.fail('DRIVER_NOT_APPROVED', '42501');
  end if;
end;
$$;

create or replace function public.driver_update_location(p_lat double precision, p_lng double precision)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid;
  v_point extensions.geography;
begin
  v_uid   := private.require_role(array['driver']);
  v_point := private.make_point(p_lat, p_lng);

  -- Throttle: como mucho una actualización cada 3 segundos (se ignora el resto).
  update public.drivers d
  set current_location    = v_point,
      location_updated_at = now()
  where d.id = v_uid
    and d.status = 'approved'
    and d.is_online
    and (d.location_updated_at is null or d.location_updated_at < now() - interval '3 seconds');
end;
$$;

-- Pedidos listos para retirar en la zona del repartidor. No expone el
-- domicilio ni los datos del cliente hasta que el pedido se asigna.
create or replace function public.driver_list_available_orders()
returns table (
  order_id              uuid,
  merchant_name         text,
  merchant_lat          double precision,
  merchant_lng          double precision,
  destination_zone_code text,
  is_interurban         boolean,
  distance_km           numeric,
  delivery_fee          numeric,
  total_amount          numeric,
  payment_method        text,
  created_at            timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid    uuid;
  v_driver record;
begin
  v_uid := private.require_role(array['driver']);

  select d.zone_id, d.status, d.is_online into v_driver
  from public.drivers d where d.id = v_uid;

  if not found or v_driver.status <> 'approved' then
    perform private.fail('DRIVER_NOT_APPROVED', '42501');
  end if;
  if not v_driver.is_online then
    perform private.fail('DRIVER_OFFLINE');
  end if;

  return query
  select o.id, m.name,
         extensions.st_y(m.location::extensions.geometry),
         extensions.st_x(m.location::extensions.geometry),
         o.destination_zone_code, o.is_interurban, o.distance_km,
         o.delivery_fee, o.total_amount, o.payment_method, o.created_at
  from public.orders o
  join public.merchants m on m.id = o.merchant_id
  where o.status = 'READY_FOR_PICKUP'
    and o.driver_id is null
    and m.zone_id = v_driver.zone_id
  order by o.created_at
  limit 50;
end;
$$;

-- Toma un pedido. Bloqueo de fila con SKIP LOCKED: si dos repartidores lo
-- intentan a la vez, solo uno lo obtiene.
create or replace function public.driver_claim_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid;
  v_driver public.drivers%rowtype;
  v_order  record;
begin
  v_uid := private.require_role(array['driver']);

  -- Bloquear primero al repartidor (orden fijo: repartidor → pedido).
  select * into v_driver from public.drivers d where d.id = v_uid for update;

  if not found or v_driver.status <> 'approved' then
    perform private.fail('DRIVER_NOT_APPROVED', '42501');
  end if;
  if not v_driver.is_online then
    perform private.fail('DRIVER_OFFLINE');
  end if;
  if exists (
    select 1 from public.orders o
    where o.driver_id = v_uid and o.status in ('ASSIGNED_TO_DRIVER', 'PICKED_UP')
  ) then
    perform private.fail('DRIVER_BUSY');
  end if;

  select o.id, o.total_amount, o.payment_method, m.zone_id into v_order
  from public.orders o
  join public.merchants m on m.id = o.merchant_id
  where o.id = p_order_id
    and o.status = 'READY_FOR_PICKUP'
    and o.driver_id is null
  for update of o skip locked;

  if not found or v_order.zone_id <> v_driver.zone_id then
    perform private.fail('ORDER_NOT_AVAILABLE');
  end if;

  if v_order.payment_method = 'CASH'
     and v_driver.cash_on_hand + v_order.total_amount > v_driver.cash_limit then
    perform private.fail('CASH_LIMIT_EXCEEDED');
  end if;

  update public.orders o set driver_id = v_uid where o.id = p_order_id;
  perform private.set_order_status(p_order_id, 'ASSIGNED_TO_DRIVER', v_uid);
end;
$$;

create or replace function public.driver_mark_picked_up(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid;
  v_order record;
begin
  v_uid := private.require_role(array['driver']);

  select o.status, o.driver_id into v_order
  from public.orders o where o.id = p_order_id for update;

  if not found or v_order.driver_id is distinct from v_uid then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  if v_order.status <> 'ASSIGNED_TO_DRIVER' then
    perform private.fail('INVALID_ORDER_STATE');
  end if;

  perform private.set_order_status(p_order_id, 'PICKED_UP', v_uid);
end;
$$;

-- p_offline_recorded_at: hora real de entrega si el repartidor estaba sin
-- conexión (se acepta hasta 24 h atrás, nunca en el futuro).
create or replace function public.driver_mark_delivered(
  p_order_id            uuid,
  p_offline_recorded_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid;
  v_order record;
begin
  v_uid := private.require_role(array['driver']);

  if p_offline_recorded_at is not null
     and (p_offline_recorded_at > now() + interval '5 minutes'
          or p_offline_recorded_at < now() - interval '24 hours') then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  perform 1 from public.drivers d where d.id = v_uid for update;

  select o.status, o.driver_id, o.payment_method, o.total_amount into v_order
  from public.orders o where o.id = p_order_id for update;

  if not found or v_order.driver_id is distinct from v_uid then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  if v_order.status <> 'PICKED_UP' then
    perform private.fail('INVALID_ORDER_STATE');
  end if;

  if v_order.payment_method = 'CASH' then
    update public.drivers d
    set cash_on_hand = d.cash_on_hand + v_order.total_amount
    where d.id = v_uid;

    update public.orders o set payment_status = 'PAID' where o.id = p_order_id;
  end if;

  update public.orders o
  set offline_recorded_at = p_offline_recorded_at
  where o.id = p_order_id;

  perform private.set_order_status(p_order_id, 'DELIVERED', v_uid);
end;
$$;

-- =============================================================================
-- ADMIN (exige rol admin + MFA; todo queda en audit_log)
-- =============================================================================

create or replace function public.admin_review_driver(p_driver_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  perform private.require_role(array['admin']);

  if p_status is null or p_status not in ('approved', 'suspended') then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  select p.role into v_role
  from public.drivers d join public.profiles p on p.id = d.id
  where d.id = p_driver_id
  for update of d, p;
  if not found then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;

  if p_status = 'approved' then
    if v_role not in ('client', 'driver') then
      perform private.fail('ROLE_CONFLICT');
    end if;
    update public.profiles p set role = 'driver' where p.id = p_driver_id;
    update public.drivers d set status = 'approved' where d.id = p_driver_id;
  else
    update public.drivers d set status = 'suspended', is_online = false where d.id = p_driver_id;
  end if;

  perform private.log_audit('review', 'drivers', p_driver_id::text,
    jsonb_build_object('status', p_status));
end;
$$;

create or replace function public.admin_review_merchant(
  p_merchant_id     uuid,
  p_status          text,
  p_commission_rate numeric default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_role  text;
begin
  perform private.require_role(array['admin']);

  if p_status is null or p_status not in ('approved', 'suspended') then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  if p_commission_rate is not null and p_commission_rate not between 0 and 100 then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  select m.owner_id, p.role into v_owner, v_role
  from public.merchants m join public.profiles p on p.id = m.owner_id
  where m.id = p_merchant_id
  for update of m, p;
  if not found then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;

  if p_status = 'approved' then
    if v_role not in ('client', 'merchant') then
      perform private.fail('ROLE_CONFLICT');
    end if;
    update public.profiles p set role = 'merchant' where p.id = v_owner;
    update public.merchants m set status = 'approved' where m.id = p_merchant_id;
  else
    update public.merchants m set status = 'suspended', is_open = false where m.id = p_merchant_id;
  end if;

  if p_commission_rate is not null then
    update public.merchants m set commission_rate = p_commission_rate where m.id = p_merchant_id;
  end if;

  perform private.log_audit('review', 'merchants', p_merchant_id::text,
    jsonb_build_object('status', p_status, 'commission_rate', p_commission_rate));
end;
$$;

-- Suspender / reactivar cuentas. No aplica a admins ni a uno mismo
-- (la gestión de admins es solo por SQL, ver README).
create or replace function public.admin_set_profile_status(p_user_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid;
  v_role text;
begin
  v_uid := private.require_role(array['admin']);

  if p_status is null or p_status not in ('active', 'suspended') then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  select p.role into v_role from public.profiles p where p.id = p_user_id for update;
  if not found then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  if p_user_id = v_uid or v_role = 'admin' then
    perform private.fail('FORBIDDEN', '42501');
  end if;

  update public.profiles p set status = p_status where p.id = p_user_id;
  if p_status = 'suspended' then
    update public.drivers d set is_online = false where d.id = p_user_id;
    update public.merchants m set is_open = false where m.owner_id = p_user_id;
  end if;

  perform private.log_audit('set_status', 'profiles', p_user_id::text,
    jsonb_build_object('status', p_status));
end;
$$;

create or replace function public.admin_cancel_order(p_order_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid;
  v_status text;
  v_reason text;
begin
  v_uid    := private.require_role(array['admin']);
  v_reason := private.clean_text(p_reason, 3, 300);

  select o.status into v_status from public.orders o where o.id = p_order_id for update;
  if not found then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  if v_status in ('DELIVERED', 'CANCELLED') then
    perform private.fail('INVALID_ORDER_STATE');
  end if;

  perform private.set_order_status(p_order_id, 'CANCELLED', v_uid, v_reason);
  perform private.log_audit('cancel', 'orders', p_order_id::text,
    jsonb_build_object('from_status', v_status, 'reason', v_reason));
end;
$$;

-- Registra la entrega de efectivo del repartidor a la empresa.
create or replace function public.admin_settle_driver_cash(p_driver_id uuid, p_amount numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cash numeric(12,2);
begin
  perform private.require_role(array['admin']);

  select d.cash_on_hand into v_cash from public.drivers d where d.id = p_driver_id for update;
  if not found then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > v_cash then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  update public.drivers d set cash_on_hand = d.cash_on_hand - p_amount where d.id = p_driver_id;

  perform private.log_audit('settle_cash', 'drivers', p_driver_id::text,
    jsonb_build_object('amount', p_amount, 'before', v_cash));
end;
$$;

-- =============================================================================
-- Permisos de ejecución: nada por defecto; cada RPC solo para `authenticated`
-- (el rol concreto lo valida la propia función). `anon` no ejecuta ninguna.
-- =============================================================================
revoke all on all functions in schema public  from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

grant execute on function
  private.current_user_role(),
  private.is_admin(),
  private.owns_merchant(uuid),
  private.can_manage_merchant(uuid),
  private.is_public_merchant(uuid),
  private.can_view_order(uuid)
to anon, authenticated;

grant execute on function
  public.create_order(uuid, jsonb, double precision, double precision, text, text, uuid),
  public.client_cancel_order(uuid, text),
  public.get_order_driver_location(uuid),
  public.request_driver_account(text, uuid),
  public.request_merchant_account(text, text, uuid, double precision, double precision, text),
  public.merchant_accept_order(uuid),
  public.merchant_start_preparing(uuid),
  public.merchant_mark_ready(uuid),
  public.merchant_reject_order(uuid, text),
  public.driver_set_online(boolean),
  public.driver_update_location(double precision, double precision),
  public.driver_list_available_orders(),
  public.driver_claim_order(uuid),
  public.driver_mark_picked_up(uuid),
  public.driver_mark_delivered(uuid, timestamptz),
  public.admin_review_driver(uuid, text),
  public.admin_review_merchant(uuid, text, numeric),
  public.admin_set_profile_status(uuid, text),
  public.admin_cancel_order(uuid, text),
  public.admin_settle_driver_cash(uuid, numeric)
to authenticated;
