-- =============================================================================
-- Repartidores con NOMBRE DE USUARIO + contraseña.
--
-- No es otro sistema de login: el usuario "juanp" es la cuenta de Supabase Auth
-- juanp@repartidores.covery.app. La app arma ese email y usa el mismo
-- signInWithPassword (contraseñas, límites de intentos y sesión de Supabase).
-- El control de repartidor aprobado/activo no cambia (layout + RPC).
--
-- Las cuentas las crea solo un admin, con la Edge Function admin-create-driver
-- (service_role). Esta migración:
--   1. Reserva el dominio: nadie puede registrarse (ni cambiar su email) a
--      @repartidores.covery.app por su cuenta. Solo pasan los usuarios que
--      la función crea con app_metadata.covery_internal = 'driver'
--      (app_metadata no se puede escribir desde el registro público).
--   2. admin_provision_driver: deja la cuenta como repartidor aprobado.
--   3. admin_find_driver_login: usuario → id, para resetear contraseñas.
--
-- Si se cambia el dominio, cambiarlo también en packages/shared/src/driver-login.ts
-- y supabase/functions/admin-create-driver (un test los compara).
-- Idempotente: se puede volver a aplicar.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Dominio reservado
-- -----------------------------------------------------------------------------
create or replace function private.reserve_driver_login_domain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(coalesce(new.email, '')) like '%@repartidores.covery.app'
     and coalesce(new.raw_app_meta_data ->> 'covery_internal', '') <> 'driver' then
    raise exception using message = 'FORBIDDEN', errcode = '42501';
  end if;
  -- Cambio de email pendiente hacia el dominio interno: tampoco.
  if lower(coalesce(new.email_change, '')) like '%@repartidores.covery.app' then
    raise exception using message = 'FORBIDDEN', errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.reserve_driver_login_domain() from public, anon, authenticated;

drop trigger if exists auth_users_reserve_driver_domain on auth.users;
create trigger auth_users_reserve_driver_domain
  before insert or update of email, email_change on auth.users
  for each row execute function private.reserve_driver_login_domain();

-- -----------------------------------------------------------------------------
-- 2. Alta como repartidor aprobado (la llama la Edge Function con la sesión
--    del admin, así queda registrado quién lo hizo).
-- -----------------------------------------------------------------------------
create or replace function public.admin_provision_driver(
  p_user_id      uuid,
  p_zone_id      uuid,
  p_vehicle_type text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  perform private.require_role(array['admin']);

  if p_vehicle_type is null or p_vehicle_type not in ('MOTO', 'AUTO', 'BICI') then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  if not exists (select 1 from public.zones z where z.id = p_zone_id) then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  -- Solo cuentas creadas por admin-create-driver (dominio interno).
  if not exists (
    select 1 from auth.users u
    where u.id = p_user_id
      and lower(u.email) like '%@repartidores.covery.app'
      and u.raw_app_meta_data ->> 'covery_internal' = 'driver'
  ) then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;

  select p.role into v_role from public.profiles p where p.id = p_user_id for update;
  if not found then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  if v_role not in ('client', 'driver') then
    perform private.fail('ROLE_CONFLICT');
  end if;

  update public.profiles p set role = 'driver' where p.id = p_user_id;
  insert into public.drivers (id, zone_id, vehicle_type, status)
  values (p_user_id, p_zone_id, p_vehicle_type, 'approved')
  on conflict (id) do update set status = 'approved';

  perform private.log_audit('provision', 'drivers', p_user_id::text,
    jsonb_build_object('vehicle_type', p_vehicle_type));
end;
$$;

revoke all on function public.admin_provision_driver(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_provision_driver(uuid, uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Usuario → id de la cuenta (para resetear su contraseña). Solo admin.
-- -----------------------------------------------------------------------------
create or replace function public.admin_find_driver_login(p_username text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.require_role(array['admin']);

  if p_username is null or p_username !~ '^[a-z0-9][a-z0-9._]{2,29}$' then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  select u.id into v_id
  from auth.users u
  where lower(u.email) = p_username || '@repartidores.covery.app'
    and u.raw_app_meta_data ->> 'covery_internal' = 'driver';
  if v_id is null then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  return v_id;
end;
$$;

revoke all on function public.admin_find_driver_login(text) from public, anon, authenticated;
grant execute on function public.admin_find_driver_login(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Cerrar las sesiones de un repartidor de usuario (tras resetear su
--    contraseña). Solo service_role (la Edge Function), nunca desde las apps.
--    Los access tokens ya emitidos vencen solos (≤ 1 h); los refresh tokens
--    se borran con la sesión.
-- -----------------------------------------------------------------------------
create or replace function public.admin_revoke_driver_sessions(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from auth.users u
    where u.id = p_user_id and u.raw_app_meta_data ->> 'covery_internal' = 'driver'
  ) then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  delete from auth.sessions s where s.user_id = p_user_id;
end;
$$;

revoke all on function public.admin_revoke_driver_sessions(uuid) from public, anon, authenticated;
grant execute on function public.admin_revoke_driver_sessions(uuid) to service_role;
