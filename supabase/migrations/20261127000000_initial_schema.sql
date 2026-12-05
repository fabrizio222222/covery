-- =============================================================================
-- COVERY · Migración 1/4 · Esquema inicial
--
-- Solo estructura: tablas, restricciones e índices. Todas las tablas nacen con
-- RLS activado y SIN políticas (todo denegado). Los permisos, las políticas y la
-- lógica de negocio están en las migraciones siguientes:
--   2. 20261205000001_auth_and_privileges.sql
--   3. 20261205000002_rls_policies.sql
--   4. 20261205000003_business_rpcs.sql
-- =============================================================================

-- PostGIS en el esquema `extensions` (recomendación de Supabase: nada de
-- extensiones en `public`, que es el esquema expuesto por la API).
create extension if not exists postgis with schema extensions;

-- Esquema privado: helpers de seguridad y lógica interna.
-- NUNCA agregarlo a los "exposed schemas" de la API.
create schema if not exists private;
revoke all on schema private from public;

-- -----------------------------------------------------------------------------
-- Utilidades de triggers
-- -----------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Defensa en profundidad: aunque alguien otorgue por error UPDATE sobre una
-- columna sensible, los roles de la API (anon / authenticated) no pueden
-- cambiarla. Las funciones SECURITY DEFINER corren como `postgres` y sí pueden.
-- Uso: execute function private.guard_protected_columns('col1', 'col2', ...)
create or replace function private.guard_protected_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_col text;
begin
  if current_user in ('anon', 'authenticated') then
    foreach v_col in array tg_argv loop
      if (to_jsonb(new) -> v_col) is distinct from (to_jsonb(old) -> v_col) then
        raise exception using message = 'FORBIDDEN', errcode = '42501';
      end if;
    end loop;
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. Perfiles (1:1 con auth.users). El rol NO lo elige el usuario.
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null check (char_length(full_name) between 1 and 100),
  phone       text check (phone is null or phone ~ '^\+?[0-9]{8,15}$'),
  role        text not null default 'client'
              check (role in ('client', 'driver', 'merchant', 'admin')),
  status      text not null default 'active'
              check (status in ('active', 'suspended')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 2. Zonas geográficas (nodos El Bolsón / Lago Puelo)
-- -----------------------------------------------------------------------------
create table if not exists public.zones (
  id                        uuid primary key default gen_random_uuid(),
  code                      text unique not null check (code ~ '^[A-Z0-9_]{2,40}$'),
  name                      text not null check (char_length(name) between 2 and 100),
  province                  text not null check (province in ('Rio Negro', 'Chubut')),
  boundary                  extensions.geography(Polygon, 4326) not null,
  local_base_fee            numeric(12,2) not null default 2000  check (local_base_fee >= 0),
  local_per_km_fee          numeric(12,2) not null default 400   check (local_per_km_fee >= 0),
  interurban_base_fee       numeric(12,2) not null default 5500  check (interurban_base_fee >= 0),
  interurban_per_km_fee     numeric(12,2) not null default 700   check (interurban_per_km_fee >= 0),
  interurban_min_order      numeric(12,2) not null default 20000 check (interurban_min_order >= 0),
  weather_surcharge_active  boolean not null default false,
  weather_surcharge_amount  numeric(12,2) not null default 0     check (weather_surcharge_amount >= 0),
  is_active                 boolean not null default true,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 3. Comercios. Nacen en 'pending' y solo un admin los aprueba.
-- -----------------------------------------------------------------------------
create table if not exists public.merchants (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null references public.profiles (id) on delete cascade,
  zone_id            uuid not null references public.zones (id),
  name               text not null check (char_length(name) between 2 and 120),
  category           text not null check (category in ('GASTRONOMY', 'MARKET', 'PHARMACY')),
  status             text not null default 'pending'
                     check (status in ('pending', 'approved', 'suspended')),
  commission_rate    numeric(5,2) not null default 18.00
                     check (commission_rate between 0 and 100),
  prep_time_minutes  int not null default 25 check (prep_time_minutes between 1 and 240),
  location           extensions.geography(Point, 4326) not null,
  visual_reference   text not null check (char_length(visual_reference) between 3 and 300),
  is_open            boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists merchants_owner_id_idx on public.merchants (owner_id);
create index if not exists merchants_zone_id_idx  on public.merchants (zone_id);

-- -----------------------------------------------------------------------------
-- 4. Productos / menú. No se borran (los referencian pedidos históricos):
--    para ocultarlos se usa is_available = false.
-- -----------------------------------------------------------------------------
create table if not exists public.products (
  id            uuid primary key default gen_random_uuid(),
  merchant_id   uuid not null references public.merchants (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 120),
  description   text check (description is null or char_length(description) <= 1000),
  price         numeric(12,2) not null check (price >= 0 and price <= 10000000),
  is_available  boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists products_merchant_id_idx on public.products (merchant_id);

-- -----------------------------------------------------------------------------
-- 5. Repartidores y control de efectivo en calle
-- -----------------------------------------------------------------------------
create table if not exists public.drivers (
  id                   uuid primary key references public.profiles (id) on delete cascade,
  zone_id              uuid not null references public.zones (id),
  vehicle_type         text not null check (vehicle_type in ('MOTO', 'AUTO', 'BICI')),
  status               text not null default 'pending'
                       check (status in ('pending', 'approved', 'suspended')),
  is_online            boolean not null default false,
  current_location     extensions.geography(Point, 4326),
  location_updated_at  timestamptz,
  cash_on_hand         numeric(12,2) not null default 0     check (cash_on_hand >= 0),
  cash_limit           numeric(12,2) not null default 30000 check (cash_limit >= 0),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists drivers_zone_id_idx on public.drivers (zone_id);

-- -----------------------------------------------------------------------------
-- 6. Pedidos. Solo se crean y modifican mediante funciones RPC
--    (migración 4), nunca con INSERT/UPDATE directo desde las apps.
-- -----------------------------------------------------------------------------
create table if not exists public.orders (
  id                     uuid primary key default gen_random_uuid(),
  client_id              uuid not null references public.profiles (id),
  -- Idempotencia: la app genera un UUID por intento de compra; reintentar
  -- (doble tap, red inestable) devuelve el mismo pedido en vez de duplicarlo.
  client_request_id      uuid not null,
  merchant_id            uuid not null references public.merchants (id),
  driver_id              uuid references public.drivers (id),
  origin_zone_code       text not null references public.zones (code) on update cascade,
  destination_zone_code  text not null references public.zones (code) on update cascade,
  is_interurban          boolean not null default false,
  delivery_location      extensions.geography(Point, 4326) not null,
  visual_reference       text not null check (char_length(visual_reference) between 3 and 300),
  distance_km            numeric(8,2) not null check (distance_km >= 0),
  payment_method         text not null check (payment_method in ('CASH', 'TRANSFER_MP')),
  payment_status         text not null default 'PENDING'
                         check (payment_status in ('PENDING', 'PAID', 'SETTLED')),
  status                 text not null default 'CREATED' check (status in (
                           'CREATED',
                           'ACCEPTED_BY_MERCHANT',
                           'PREPARING',
                           'READY_FOR_PICKUP',
                           'ASSIGNED_TO_DRIVER',
                           'PICKED_UP',
                           'DELIVERED',
                           'CANCELLED'
                         )),
  subtotal_amount        numeric(12,2) not null check (subtotal_amount >= 0),
  commission_amount      numeric(12,2) not null check (commission_amount >= 0),
  delivery_fee           numeric(12,2) not null check (delivery_fee >= 0),
  total_amount           numeric(12,2) not null check (total_amount >= 0),
  cancel_reason          text check (cancel_reason is null or char_length(cancel_reason) <= 300),
  cancelled_by           uuid references public.profiles (id),
  offline_recorded_at    timestamptz,
  delivered_at           timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),

  constraint orders_client_request_unique unique (client_id, client_request_id),
  constraint orders_total_consistent check (total_amount = subtotal_amount + delivery_fee),
  constraint orders_driver_required check (
    status not in ('ASSIGNED_TO_DRIVER', 'PICKED_UP', 'DELIVERED') or driver_id is not null
  )
);
create index if not exists orders_client_id_idx   on public.orders (client_id);
create index if not exists orders_merchant_id_idx on public.orders (merchant_id);
create index if not exists orders_driver_id_idx   on public.orders (driver_id);
create index if not exists orders_ready_idx       on public.orders (status) where driver_id is null;

-- -----------------------------------------------------------------------------
-- 7. Ítems del pedido (precio y nombre congelados al momento de la compra)
-- -----------------------------------------------------------------------------
create table if not exists public.order_items (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders (id) on delete cascade,
  product_id    uuid not null references public.products (id),
  product_name  text not null,
  quantity      int not null check (quantity between 1 and 100),
  unit_price    numeric(12,2) not null check (unit_price >= 0),
  constraint order_items_unique_product unique (order_id, product_id)
);

-- -----------------------------------------------------------------------------
-- 8. Historial de estados del pedido (trazabilidad ante reclamos)
-- -----------------------------------------------------------------------------
create table if not exists public.order_events (
  id           bigint generated always as identity primary key,
  order_id     uuid not null references public.orders (id) on delete cascade,
  from_status  text,
  to_status    text not null,
  actor_id     uuid references public.profiles (id),
  note         text check (note is null or char_length(note) <= 300),
  created_at   timestamptz not null default now()
);
create index if not exists order_events_order_id_idx on public.order_events (order_id);

-- -----------------------------------------------------------------------------
-- 9. Auditoría de acciones administrativas y cambios sensibles
-- -----------------------------------------------------------------------------
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  action      text not null,
  entity      text not null,
  entity_id   text,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists audit_log_entity_idx on public.audit_log (entity, entity_id);

-- -----------------------------------------------------------------------------
-- Triggers de updated_at
-- -----------------------------------------------------------------------------
create trigger profiles_set_updated_at  before update on public.profiles
  for each row execute function private.set_updated_at();
create trigger zones_set_updated_at     before update on public.zones
  for each row execute function private.set_updated_at();
create trigger merchants_set_updated_at before update on public.merchants
  for each row execute function private.set_updated_at();
create trigger products_set_updated_at  before update on public.products
  for each row execute function private.set_updated_at();
create trigger drivers_set_updated_at   before update on public.drivers
  for each row execute function private.set_updated_at();
create trigger orders_set_updated_at    before update on public.orders
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Row Level Security: activado en TODAS las tablas. Sin políticas = denegado.
-- -----------------------------------------------------------------------------
alter table public.profiles     enable row level security;
alter table public.zones        enable row level security;
alter table public.merchants    enable row level security;
alter table public.products     enable row level security;
alter table public.drivers      enable row level security;
alter table public.orders       enable row level security;
alter table public.order_items  enable row level security;
alter table public.order_events enable row level security;
alter table public.audit_log    enable row level security;
