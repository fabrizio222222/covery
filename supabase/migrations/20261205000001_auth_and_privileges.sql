-- =============================================================================
-- COVERY · Migración 2/4 · Autenticación, roles y privilegios base
--
-- Principios:
--   * Denegar por defecto: se revocan los privilegios que Supabase otorga
--     automáticamente a `anon` y `authenticated` y se conceden uno por uno.
--   * El rol vive en public.profiles.role y el usuario NO puede modificarlo.
--     Nunca se usa auth.users.raw_user_meta_data (user_metadata) para
--     autorizar: el usuario puede editarlo.
--   * La autorización consulta la base (no solo el JWT), así una suspensión o
--     un cambio de rol se aplica de inmediato.
--   * Admin exige MFA: el JWT debe tener aal = 'aal2'.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Denegar por defecto
-- -----------------------------------------------------------------------------
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- Objetos que se creen en el futuro en `public` tampoco reciben privilegios
-- automáticos: cada migración debe otorgar explícitamente lo necesario.
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;

-- Los helpers de `private` se usan dentro de políticas RLS, por lo que los
-- roles de la API necesitan USAGE sobre el esquema. El esquema no está
-- expuesto por la API, así que no pueden invocarse como endpoints.
grant usage on schema private to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Errores: códigos estables y mensajes sin detalles internos.
--    Las apps traducen el código a un mensaje amigable (packages/shared).
--    SQLSTATE → HTTP en PostgREST: 42501 → 401/403, P0002 → 404,
--    22023 → 400, P0001 → 400.
-- -----------------------------------------------------------------------------
create or replace function private.fail(p_code text, p_state text default 'P0001')
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using message = p_code, errcode = p_state;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Helpers de identidad y rol (SECURITY DEFINER: leen tablas protegidas por
--    RLS sin recursión; search_path vacío para evitar secuestro de objetos).
-- -----------------------------------------------------------------------------

-- Rol del usuario actual si su cuenta está activa; NULL en cualquier otro caso.
create or replace function private.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = (select auth.uid())
    and p.status = 'active'
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.current_user_role() = 'admin', false)
     and coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
$$;

-- El usuario actual es dueño del comercio (cualquier estado): permite LEER.
create or replace function private.owns_merchant(p_merchant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.merchants m
    join public.profiles p on p.id = m.owner_id
    where m.id = p_merchant_id
      and m.owner_id = (select auth.uid())
      and p.status = 'active'
  )
$$;

-- El usuario actual puede ADMINISTRAR el comercio (dueño y no suspendido).
create or replace function private.can_manage_merchant(p_merchant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.merchants m
    join public.profiles p on p.id = m.owner_id
    where m.id = p_merchant_id
      and m.owner_id = (select auth.uid())
      and m.status <> 'suspended'
      and p.status = 'active'
  )
$$;

-- El comercio es visible al público (aprobado y en zona activa).
create or replace function private.is_public_merchant(p_merchant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.merchants m
    join public.zones z on z.id = m.zone_id
    where m.id = p_merchant_id
      and m.status = 'approved'
      and z.is_active
  )
$$;

-- El usuario actual participa en el pedido (o es admin).
create or replace function private.can_view_order(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin() or exists (
    select 1
    from public.orders o
    where o.id = p_order_id
      and (
        o.client_id = (select auth.uid())
        or o.driver_id = (select auth.uid())
        or private.owns_merchant(o.merchant_id)
      )
  )
$$;

-- Exige sesión, cuenta activa y uno de los roles indicados. Devuelve el uid.
-- Los admins además deben haber pasado MFA (aal2).
create or replace function private.require_role(p_roles text[])
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_role text;
begin
  if v_uid is null then
    perform private.fail('UNAUTHENTICATED', '42501');
  end if;

  select p.role into v_role
  from public.profiles p
  where p.id = v_uid and p.status = 'active';

  if v_role is null or not (v_role = any (p_roles)) then
    perform private.fail('FORBIDDEN', '42501');
  end if;

  if v_role = 'admin' and coalesce((select auth.jwt()) ->> 'aal', '') <> 'aal2' then
    perform private.fail('MFA_REQUIRED', '42501');
  end if;

  return v_uid;
end;
$$;

-- Registro de auditoría (solo invocable desde funciones privilegiadas).
create or replace function private.log_audit(
  p_action    text,
  p_entity    text,
  p_entity_id text,
  p_details   jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values ((select auth.uid()), p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb));
$$;

-- -----------------------------------------------------------------------------
-- 4. Alta de usuario: todo registro nace como 'client'.
--    Los metadatos del registro solo aportan el nombre visible (saneado).
--    Ascender a driver/merchant: flujo de solicitud + aprobación de admin.
--    Crear un admin: solo por SQL desde el dashboard (ver README).
-- -----------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, phone, role)
  values (
    new.id,
    coalesce(nullif(left(btrim(new.raw_user_meta_data ->> 'full_name'), 100), ''), 'Usuario'),
    case when new.phone ~ '^\+?[0-9]{8,15}$' then new.phone else null end,
    'client'
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- -----------------------------------------------------------------------------
-- 5. Columnas que los roles de la API nunca pueden modificar
--    (defensa en profundidad sobre los GRANT por columna de la migración 3).
-- -----------------------------------------------------------------------------
create trigger profiles_guard_columns before update on public.profiles
  for each row execute function private.guard_protected_columns(
    'id', 'role', 'status', 'created_at');

create trigger merchants_guard_columns before update on public.merchants
  for each row execute function private.guard_protected_columns(
    'id', 'owner_id', 'zone_id', 'status', 'commission_rate', 'location', 'created_at');

create trigger products_guard_columns before update on public.products
  for each row execute function private.guard_protected_columns(
    'id', 'merchant_id', 'created_at');

create trigger drivers_guard_columns before update on public.drivers
  for each row execute function private.guard_protected_columns(
    'id', 'zone_id', 'status', 'cash_on_hand', 'cash_limit', 'created_at');

create trigger orders_guard_columns before update on public.orders
  for each row execute function private.guard_protected_columns(
    'id', 'client_id', 'client_request_id', 'merchant_id', 'driver_id', 'status',
    'payment_method', 'payment_status', 'subtotal_amount', 'commission_amount',
    'delivery_fee', 'total_amount', 'delivery_location', 'created_at');

-- -----------------------------------------------------------------------------
-- 6. Permisos de ejecución de funciones: nada por defecto.
--    Solo los helpers que se usan dentro de políticas RLS.
-- -----------------------------------------------------------------------------
revoke all on all functions in schema private from public, anon, authenticated;

grant execute on function
  private.current_user_role(),
  private.is_admin(),
  private.owns_merchant(uuid),
  private.can_manage_merchant(uuid),
  private.is_public_merchant(uuid),
  private.can_view_order(uuid)
to anon, authenticated;
