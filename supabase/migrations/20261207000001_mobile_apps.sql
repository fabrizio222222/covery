-- =============================================================================
-- COVERY · RPC para las apps móviles (cliente y repartidor)
--
-- 1. private.price_order: el cálculo de precio de create_order, extraído para
--    que create_order y quote_order usen EXACTAMENTE la misma lógica.
-- 2. public.quote_order: el cliente ve subtotal, envío y total ANTES de
--    confirmar. No crea nada; el precio final lo vuelve a calcular create_order.
-- 3. public.driver_get_active_order: todo lo que el repartidor necesita para
--    retirar y entregar su pedido en curso (y nada más).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Cálculo de precio (privado)
-- -----------------------------------------------------------------------------
create or replace function private.price_order(
  p_merchant_id  uuid,
  p_items        jsonb,
  p_lat          double precision,
  p_lng          double precision,
  out merchant_id            uuid,
  out origin_zone_code       text,
  out destination_zone_code  text,
  out is_interurban          boolean,
  out delivery_point         extensions.geography,
  out distance_km            numeric(8,2),
  out subtotal               numeric(12,2),
  out delivery_fee           numeric(12,2),
  out commission             numeric(12,2)
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_item_count  int;
  v_distinct    int;
  v_items_ok    boolean;
  v_valid_count int;
  v_merchant    record;
  v_origin      public.zones%rowtype;
  v_dest        public.zones%rowtype;
  v_fee         numeric;
begin
  delivery_point := private.make_point(p_lat, p_lng);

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
    and extensions.st_covers(z.boundary, delivery_point)
  order by (z.id = v_origin.id) desc
  limit 1;
  if not found then
    perform private.fail('OUT_OF_COVERAGE');
  end if;

  -- Subtotal con precios de la base.
  select count(*), coalesce(sum(p.price * x.quantity), 0)
    into v_valid_count, subtotal
  from jsonb_to_recordset(p_items) as x(product_id uuid, quantity int)
  join public.products p on p.id = x.product_id
  where p.merchant_id = v_merchant.id
    and p.is_available;

  if v_valid_count <> v_item_count then
    perform private.fail('PRODUCT_UNAVAILABLE');
  end if;

  -- Tarifa de envío según la zona de origen.
  distance_km := round((extensions.st_distance(v_merchant.location, delivery_point) / 1000.0)::numeric, 2);

  if v_dest.id = v_origin.id then
    v_fee := v_origin.local_base_fee + v_origin.local_per_km_fee * distance_km;
  else
    if subtotal < v_origin.interurban_min_order then
      perform private.fail('BELOW_MINIMUM_ORDER');
    end if;
    v_fee := v_origin.interurban_base_fee + v_origin.interurban_per_km_fee * distance_km;
  end if;

  if v_origin.weather_surcharge_active then
    v_fee := v_fee + v_origin.weather_surcharge_amount;
  end if;

  merchant_id           := v_merchant.id;
  origin_zone_code      := v_origin.code;
  destination_zone_code := v_dest.code;
  is_interurban         := v_dest.id <> v_origin.id;
  delivery_fee          := round(v_fee, 2);
  commission            := round(subtotal * v_merchant.commission_rate / 100, 2);
end;
$$;

revoke all on function private.price_order(uuid, jsonb, double precision, double precision)
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- create_order: misma firma y mismos permisos; ahora usa private.price_order.
-- -----------------------------------------------------------------------------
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
  v_uid        uuid;
  v_order_id   uuid;
  v_visual_ref text;
  v_price      record;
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

  if p_payment_method is null or p_payment_method not in ('CASH', 'TRANSFER_MP') then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  v_visual_ref := private.clean_text(p_visual_reference, 3, 300);

  -- Límite anti-abuso: pedidos activos simultáneos por cliente.
  if (select count(*) from public.orders o
      where o.client_id = v_uid
        and o.status not in ('DELIVERED', 'CANCELLED')) >= 3 then
    perform private.fail('TOO_MANY_ACTIVE_ORDERS');
  end if;

  select * into v_price
  from private.price_order(p_merchant_id, p_items, p_delivery_lat, p_delivery_lng);

  begin
    insert into public.orders (
      client_id, client_request_id, merchant_id,
      origin_zone_code, destination_zone_code, is_interurban,
      delivery_location, visual_reference, distance_km, payment_method,
      subtotal_amount, commission_amount, delivery_fee, total_amount
    ) values (
      v_uid, p_client_request_id, v_price.merchant_id,
      v_price.origin_zone_code, v_price.destination_zone_code, v_price.is_interurban,
      v_price.delivery_point, v_visual_ref, v_price.distance_km, p_payment_method,
      v_price.subtotal, v_price.commission, v_price.delivery_fee, v_price.subtotal + v_price.delivery_fee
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

-- -----------------------------------------------------------------------------
-- 2. Cotización para el checkout del cliente
-- -----------------------------------------------------------------------------
create or replace function public.quote_order(
  p_merchant_id   uuid,
  p_items         jsonb,
  p_delivery_lat  double precision,
  p_delivery_lng  double precision
)
returns table (
  subtotal              numeric,
  delivery_fee          numeric,
  total                 numeric,
  is_interurban         boolean,
  distance_km           numeric,
  destination_zone_code text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_price record;
begin
  perform private.require_role(array['client']);

  select * into v_price
  from private.price_order(p_merchant_id, p_items, p_delivery_lat, p_delivery_lng);

  -- Sin comisión: es un dato del comercio, no del cliente.
  return query select v_price.subtotal, v_price.delivery_fee, v_price.subtotal + v_price.delivery_fee,
                      v_price.is_interurban, v_price.distance_km, v_price.destination_zone_code;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Pedido en curso del repartidor
--
-- Solo mientras el pedido está ASIGNADO o RETIRADO (igual que la política
-- orders_select_driver_active). Expone al repartidor el nombre y el teléfono
-- del cliente para contactarlo si no encuentra la dirección; apenas el pedido
-- se marca entregado o cancelado deja de verlos (tests 06).
-- -----------------------------------------------------------------------------
create or replace function public.driver_get_active_order()
returns table (
  order_id            uuid,
  status              text,
  payment_method      text,
  payment_status      text,
  subtotal_amount     numeric,
  delivery_fee        numeric,
  total_amount        numeric,
  merchant_name       text,
  merchant_lat        double precision,
  merchant_lng        double precision,
  merchant_reference  text,
  delivery_lat        double precision,
  delivery_lng        double precision,
  delivery_reference  text,
  client_name         text,
  client_phone        text,
  items               jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := private.require_role(array['driver']);

  return query
  select o.id, o.status, o.payment_method, o.payment_status,
         o.subtotal_amount, o.delivery_fee, o.total_amount,
         m.name,
         extensions.st_y(m.location::extensions.geometry),
         extensions.st_x(m.location::extensions.geometry),
         m.visual_reference,
         extensions.st_y(o.delivery_location::extensions.geometry),
         extensions.st_x(o.delivery_location::extensions.geometry),
         o.visual_reference,
         p.full_name,
         p.phone,
         coalesce((
           select jsonb_agg(jsonb_build_object('name', i.product_name, 'quantity', i.quantity)
                            order by i.product_name)
           from public.order_items i where i.order_id = o.id
         ), '[]'::jsonb)
  from public.orders o
  join public.merchants m on m.id = o.merchant_id
  join public.profiles p on p.id = o.client_id
  where o.driver_id = v_uid
    and o.status in ('ASSIGNED_TO_DRIVER', 'PICKED_UP')
  order by o.created_at
  limit 1;
end;
$$;

-- -----------------------------------------------------------------------------
-- Permisos: solo usuarios autenticados (el rol lo valida cada función).
-- -----------------------------------------------------------------------------
revoke all on function public.quote_order(uuid, jsonb, double precision, double precision)
  from public, anon, authenticated;
revoke all on function public.driver_get_active_order() from public, anon, authenticated;

grant execute on function public.quote_order(uuid, jsonb, double precision, double precision) to authenticated;
grant execute on function public.driver_get_active_order() to authenticated;
