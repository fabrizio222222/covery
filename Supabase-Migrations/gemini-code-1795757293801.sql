-- 001_initial_schema.sql (COVERY)
create extension if not exists postgis;

-- 1. Perfiles de usuario
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  phone text,
  role text not null check (role in ('client', 'driver', 'merchant', 'admin')),
  created_at timestamptz not null default now()
);

-- 2. Zonas geográficas (Nodos El Bolsón / Lago Puelo)
create table if not exists public.zones (
  id uuid primary key default gen_random_uuid(),
  code text unique not null, -- 'NODO_BOLSON', 'NODO_PUELO'
  name text not null,
  province text not null check (province in ('Rio Negro', 'Chubut')),
  boundary geography(Polygon, 4326) not null,
  local_base_fee numeric(12,2) not null default 2000,
  local_per_km_fee numeric(12,2) not null default 400,
  interurban_base_fee numeric(12,2) not null default 5500,
  interurban_per_km_fee numeric(12,2) not null default 700,
  interurban_min_order numeric(12,2) not null default 20000,
  weather_surcharge_active boolean not null default false,
  weather_surcharge_amount numeric(12,2) not null default 0,
  is_active boolean not null default true
);

-- 3. Comercios
create table if not exists public.merchants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  zone_id uuid not null references public.zones(id),
  name text not null,
  category text not null check (category in ('GASTRONOMY', 'MARKET', 'PHARMACY')),
  commission_rate numeric(5,2) not null default 18.00,
  prep_time_minutes int not null default 25,
  location geography(Point, 4326) not null,
  visual_reference text not null,
  is_open boolean not null default false,
  created_at timestamptz not null default now()
);

-- 4. Productos / Menú
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  name text not null,
  description text,
  price numeric(12,2) not null check (price >= 0),
  is_available boolean not null default true,
  created_at timestamptz not null default now()
);

-- 5. Repartidores y control de efectivo en calle
create table if not exists public.drivers (
  id uuid primary key references public.profiles(id) on delete cascade,
  vehicle_type text not null check (vehicle_type in ('MOTO', 'AUTO', 'BICI')),
  is_online boolean not null default false,
  current_location geography(Point, 4326),
  cash_on_hand numeric(12,2) not null default 0,
  cash_limit numeric(12,2) not null default 30000,
  updated_at timestamptz not null default now()
);

-- 6. Pedidos
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id),
  merchant_id uuid not null references public.merchants(id),
  driver_id uuid references public.drivers(id),
  origin_zone_code text not null,
  destination_zone_code text not null,
  is_interurban boolean not null default false,
  delivery_location geography(Point, 4326) not null,
  visual_reference text not null,
  payment_method text not null check (payment_method in ('CASH', 'TRANSFER_MP')),
  payment_status text not null default 'PENDING' check (payment_status in ('PENDING', 'PAID', 'SETTLED')),
  status text not null default 'CREATED' check (status in (
    'CREATED',
    'ACCEPTED_BY_MERCHANT',
    'PREPARING',
    'READY_FOR_PICKUP',
    'ASSIGNED_TO_DRIVER',
    'PICKED_UP',
    'DELIVERED',
    'CANCELLED'
  )),
  subtotal_amount numeric(12,2) not null,
  commission_amount numeric(12,2) not null,
  delivery_fee numeric(12,2) not null,
  total_amount numeric(12,2) not null,
  offline_recorded_at timestamptz,
  created_at timestamptz not null default now()
);

-- 7. Ítems del pedido
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity int not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0)
);

-- Habilitar Row Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.zones enable row level security;
alter table public.merchants enable row level security;
alter table public.products enable row level security;
alter table public.drivers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

-- Políticas base
create policy "zones_public_read" on public.zones for select using (true);
create policy "products_public_read" on public.products for select using (true);
create policy "merchants_public_read" on public.merchants for select using (true);

create policy "profiles_self_select" on public.profiles
  for select using (auth.uid() = id);

create policy "profiles_self_update" on public.profiles
  for update using (auth.uid() = id);

create policy "orders_participants_select" on public.orders
  for select using (
    auth.uid() = client_id
    or auth.uid() = driver_id
    or exists (
      select 1 from public.merchants m
      where m.id = orders.merchant_id and m.owner_id = auth.uid()
    )
  );

create policy "orders_client_insert" on public.orders
  for insert with check (auth.uid() = client_id);