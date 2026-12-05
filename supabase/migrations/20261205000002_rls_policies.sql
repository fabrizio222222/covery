-- =============================================================================
-- COVERY · Migración 3/4 · Privilegios por tabla/columna y políticas RLS
--
-- Dos capas que deben cumplirse a la vez:
--   1. GRANT: qué operación y qué COLUMNAS puede tocar cada rol de la API.
--   2. RLS:   sobre qué FILAS (propiedad del recurso).
-- Las escrituras sensibles (pedidos, estados, dinero, roles) no tienen GRANT:
-- solo se hacen con las funciones RPC de la migración 4.
--
-- Convención: (select auth.uid()) en vez de auth.uid() para que Postgres lo
-- evalúe una vez por consulta y no por fila.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- profiles: cada uno ve y edita lo suyo (solo nombre y teléfono).
-- -----------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

create policy profiles_select_admin on public.profiles
  for select to authenticated
  using ((select private.is_admin()));

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and status = 'active')
  with check (id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- zones: lectura pública de zonas activas; escritura solo admin.
-- -----------------------------------------------------------------------------
grant select on public.zones to anon, authenticated;
grant insert, update on public.zones to authenticated;

create policy zones_select_active on public.zones
  for select to anon, authenticated
  using (is_active);

create policy zones_select_admin on public.zones
  for select to authenticated
  using ((select private.is_admin()));

create policy zones_insert_admin on public.zones
  for insert to authenticated
  with check ((select private.is_admin()));

create policy zones_update_admin on public.zones
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- Auditoría de cambios de tarifas/zonas.
create or replace function private.audit_zone_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.log_audit(
    lower(tg_op), 'zones', new.id::text,
    jsonb_build_object(
      'before', case when tg_op = 'UPDATE' then to_jsonb(old) - 'boundary' end,
      'after',  to_jsonb(new) - 'boundary'
    )
  );
  return new;
end;
$$;

create trigger zones_audit after insert or update on public.zones
  for each row execute function private.audit_zone_change();

-- -----------------------------------------------------------------------------
-- merchants: la tabla base solo la ven su dueño y el admin
-- (contiene commission_rate y owner_id). El público usa merchants_public.
-- -----------------------------------------------------------------------------
grant select on public.merchants to authenticated;
grant update (name, prep_time_minutes, visual_reference, is_open) on public.merchants to authenticated;

create policy merchants_select_owner on public.merchants
  for select to authenticated
  using (owner_id = (select auth.uid()));

create policy merchants_select_admin on public.merchants
  for select to authenticated
  using ((select private.is_admin()));

create policy merchants_update_owner on public.merchants
  for update to authenticated
  using (private.can_manage_merchant(id))
  with check (private.can_manage_merchant(id));

-- Vista pública: solo columnas no sensibles y comercios aprobados en zonas
-- activas. Se ejecuta con los privilegios de su dueño (no security_invoker)
-- A PROPÓSITO, para no tener que abrir la tabla base; el filtro de filas y
-- columnas está en la propia vista. security_barrier evita fugas por
-- funciones con efectos secundarios en el WHERE del consumidor.
create or replace view public.merchants_public
with (security_barrier = true)
as
select
  m.id,
  m.zone_id,
  m.name,
  m.category,
  m.prep_time_minutes,
  m.is_open,
  m.visual_reference,
  extensions.st_y(m.location::extensions.geometry) as lat,
  extensions.st_x(m.location::extensions.geometry) as lng
from public.merchants m
join public.zones z on z.id = m.zone_id
where m.status = 'approved'
  and z.is_active;

grant select on public.merchants_public to anon, authenticated;

-- -----------------------------------------------------------------------------
-- products: público ve los disponibles de comercios públicos; el dueño
-- gestiona los suyos. No hay DELETE (se ocultan con is_available = false).
-- -----------------------------------------------------------------------------
grant select on public.products to anon, authenticated;
grant insert (merchant_id, name, description, price, is_available) on public.products to authenticated;
grant update (name, description, price, is_available) on public.products to authenticated;

create policy products_select_public on public.products
  for select to anon, authenticated
  using (is_available and private.is_public_merchant(merchant_id));

create policy products_select_owner on public.products
  for select to authenticated
  using (private.owns_merchant(merchant_id));

create policy products_select_admin on public.products
  for select to authenticated
  using ((select private.is_admin()));

create policy products_insert_owner on public.products
  for insert to authenticated
  with check (private.can_manage_merchant(merchant_id));

create policy products_update_owner on public.products
  for update to authenticated
  using (private.can_manage_merchant(merchant_id))
  with check (private.can_manage_merchant(merchant_id));

-- -----------------------------------------------------------------------------
-- drivers: el propio repartidor y el admin. Toda escritura vía RPC.
-- La ubicación la ve el cliente solo con get_order_driver_location().
-- -----------------------------------------------------------------------------
grant select on public.drivers to authenticated;

create policy drivers_select_self on public.drivers
  for select to authenticated
  using (id = (select auth.uid()));

create policy drivers_select_admin on public.drivers
  for select to authenticated
  using ((select private.is_admin()));

-- -----------------------------------------------------------------------------
-- orders: la tabla base (con el domicilio exacto) la ven solo:
--   * el cliente dueño del pedido,
--   * el repartidor asignado MIENTRAS el pedido está en curso,
--   * el admin.
-- El comercio y el historial del repartidor usan vistas sin domicilio.
-- Sin INSERT/UPDATE/DELETE: todo vía RPC.
-- Pedidos disponibles para repartidores: driver_list_available_orders().
-- -----------------------------------------------------------------------------
grant select on public.orders to authenticated;

create policy orders_select_client on public.orders
  for select to authenticated
  using (client_id = (select auth.uid()));

create policy orders_select_driver_active on public.orders
  for select to authenticated
  using (
    driver_id = (select auth.uid())
    and status in ('ASSIGNED_TO_DRIVER', 'PICKED_UP')
  );

create policy orders_select_admin on public.orders
  for select to authenticated
  using ((select private.is_admin()));

-- Pedidos del comercio: sin domicilio ni referencia del cliente (solo la zona).
-- Vista con privilegios de su dueño (como merchants_public): el filtro por
-- propietario está en el WHERE y se evalúa con la sesión de quien consulta.
create or replace view public.merchant_orders
with (security_barrier = true)
as
select
  o.id,
  o.merchant_id,
  o.driver_id,
  o.status,
  o.payment_method,
  o.payment_status,
  o.destination_zone_code,
  o.is_interurban,
  o.subtotal_amount,
  o.commission_amount,
  o.delivery_fee,
  o.total_amount,
  o.cancel_reason,
  o.created_at,
  o.updated_at
from public.orders o
where private.owns_merchant(o.merchant_id);

-- Historial del repartidor: sin domicilio una vez terminado el pedido.
create or replace view public.driver_order_history
with (security_barrier = true)
as
select
  o.id,
  o.merchant_id,
  o.status,
  o.destination_zone_code,
  o.is_interurban,
  o.distance_km,
  o.delivery_fee,
  o.total_amount,
  o.payment_method,
  o.delivered_at,
  o.created_at
from public.orders o
where o.driver_id = (select auth.uid());

grant select on public.merchant_orders, public.driver_order_history to authenticated;

-- -----------------------------------------------------------------------------
-- order_items / order_events: visibles si se puede ver el pedido.
-- -----------------------------------------------------------------------------
grant select on public.order_items  to authenticated;
grant select on public.order_events to authenticated;

create policy order_items_select_participants on public.order_items
  for select to authenticated
  using (private.can_view_order(order_id));

create policy order_events_select_participants on public.order_events
  for select to authenticated
  using (private.can_view_order(order_id));

-- -----------------------------------------------------------------------------
-- audit_log: solo lectura para admin. Se escribe únicamente desde funciones.
-- -----------------------------------------------------------------------------
grant select on public.audit_log to authenticated;

create policy audit_log_select_admin on public.audit_log
  for select to authenticated
  using ((select private.is_admin()));

-- -----------------------------------------------------------------------------
revoke all on function private.audit_zone_change() from public, anon, authenticated;
