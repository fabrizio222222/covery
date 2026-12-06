-- =============================================================================
-- COVERY · Código de entrega de 4 dígitos + seguimiento en tiempo real
--
-- 1. public.order_delivery_codes: un código por pedido. Lo ve SOLO el cliente
--    (y el admin). El repartidor no puede leerlo: se lo pide al cliente en la
--    puerta y lo valida con driver_verify_delivery_code().
-- 2. Trigger: el código se genera cuando un repartidor toma el pedido
--    (ASSIGNED_TO_DRIVER), por cualquier vía. No cambia ninguna RPC existente.
-- 3. driver_verify_delivery_code(): valida el código (5 intentos fallidos como
--    máximo). NO bloquea driver_mark_delivered: el flujo de entrega sigue igual.
-- 4. Realtime: orders y order_delivery_codes en la publicación de Supabase
--    (los cambios respetan RLS: cada usuario recibe solo lo que puede leer).
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- -----------------------------------------------------------------------------
-- 1. Tabla
-- -----------------------------------------------------------------------------
create table if not exists public.order_delivery_codes (
  order_id         uuid primary key references public.orders (id) on delete cascade,
  code             text not null check (code ~ '^[0-9]{4}$'),
  failed_attempts  int  not null default 0 check (failed_attempts >= 0),
  verified_at      timestamptz,
  created_at       timestamptz not null default now()
);

alter table public.order_delivery_codes enable row level security;

-- Sin INSERT/UPDATE/DELETE para las apps: solo el trigger y la RPC escriben.
grant select (order_id, code, verified_at, created_at) on public.order_delivery_codes to authenticated;

-- Idempotente: las políticas y el trigger se recrean si ya existen.
drop policy if exists order_delivery_codes_select_client on public.order_delivery_codes;
create policy order_delivery_codes_select_client on public.order_delivery_codes
  for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = order_id and o.client_id = (select auth.uid())
  ));

drop policy if exists order_delivery_codes_select_admin on public.order_delivery_codes;
create policy order_delivery_codes_select_admin on public.order_delivery_codes
  for select to authenticated
  using ((select private.is_admin()));

-- -----------------------------------------------------------------------------
-- 2. Generación del código
-- -----------------------------------------------------------------------------
-- Aleatorio criptográfico (pgcrypto), siempre 4 dígitos (0000–9999).
create or replace function private.new_delivery_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint & 2147483647) % 10000)::text, 4, '0')
$$;

create or replace function private.assign_delivery_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.order_delivery_codes (order_id, code)
  values (new.id, private.new_delivery_code())
  on conflict (order_id) do nothing;
  return new;
end;
$$;

revoke all on function private.new_delivery_code() from public, anon, authenticated;
revoke all on function private.assign_delivery_code() from public, anon, authenticated;

drop trigger if exists orders_assign_delivery_code on public.orders;
create trigger orders_assign_delivery_code
  after update of status on public.orders
  for each row
  when (new.status = 'ASSIGNED_TO_DRIVER' and old.status is distinct from new.status)
  execute function private.assign_delivery_code();

-- Pedidos que ya están en reparto al aplicar la migración.
insert into public.order_delivery_codes (order_id, code)
select o.id, private.new_delivery_code()
from public.orders o
where o.status in ('ASSIGNED_TO_DRIVER', 'PICKED_UP')
on conflict (order_id) do nothing;

-- -----------------------------------------------------------------------------
-- 3. Validación por el repartidor
-- -----------------------------------------------------------------------------
-- Devuelve true si el código es correcto (o ya se había validado), false si
-- no. Después de 5 intentos fallidos responde TOO_MANY_ATTEMPTS (frena la
-- prueba de las 10.000 combinaciones).
create or replace function public.driver_verify_delivery_code(p_order_id uuid, p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid;
  v_order record;
  v_code  public.order_delivery_codes%rowtype;
begin
  v_uid := private.require_role(array['driver']);

  if p_code is null or p_code !~ '^[0-9]{4}$' then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  select o.status, o.driver_id into v_order
  from public.orders o where o.id = p_order_id;
  if not found or v_order.driver_id is distinct from v_uid then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  if v_order.status <> 'PICKED_UP' then
    perform private.fail('INVALID_ORDER_STATE');
  end if;

  select * into v_code from public.order_delivery_codes c where c.order_id = p_order_id for update;
  if not found then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;

  if v_code.verified_at is not null then
    return true;
  end if;
  if v_code.failed_attempts >= 5 then
    perform private.fail('TOO_MANY_ATTEMPTS');
  end if;

  if v_code.code = p_code then
    update public.order_delivery_codes c set verified_at = now() where c.order_id = p_order_id;
    perform private.log_audit('verify_delivery_code', 'orders', p_order_id::text, '{}'::jsonb);
    return true;
  end if;

  update public.order_delivery_codes c set failed_attempts = c.failed_attempts + 1 where c.order_id = p_order_id;
  return false;
end;
$$;

revoke all on function public.driver_verify_delivery_code(uuid, text) from public, anon, authenticated;
grant execute on function public.driver_verify_delivery_code(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Realtime (si la publicación de Supabase existe; en local y en la nube sí)
-- -----------------------------------------------------------------------------
do $$
declare
  v_table text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;
  foreach v_table in array array['orders', 'order_delivery_codes'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$$;
