-- =============================================================================
-- Corrige el alta de repartidores con usuario (admin-create-driver).
--
-- Problema: el trigger de 20261210000001 exigía app_metadata.covery_internal
-- en el INSERT de auth.users, pero Supabase Auth (admin.createUser) inserta
-- primero al usuario y guarda el app_metadata DESPUÉS, con un UPDATE. Toda
-- alta fallaba con "Database error creating new user".
--
-- Solución: la Edge Function, con la sesión del admin, deja una RESERVA de un
-- solo uso (2 minutos) para ese email justo antes de crear la cuenta. El
-- trigger acepta el INSERT del dominio interno solo si hay una reserva vigente
-- y la consume. El registro público nunca tiene reserva: sigue bloqueado.
-- Idempotente: se puede volver a aplicar.
-- =============================================================================

create table if not exists private.driver_login_reservations (
  email       text primary key,
  reserved_by uuid not null,
  expires_at  timestamptz not null
);

revoke all on table private.driver_login_reservations from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Reserva (solo admin con MFA; la llama admin-create-driver).
-- -----------------------------------------------------------------------------
create or replace function public.admin_reserve_driver_login(p_username text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid;
  v_email text;
begin
  v_uid := private.require_role(array['admin']);

  if p_username is null or p_username !~ '^[a-z0-9][a-z0-9._]{2,29}$' then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  v_email := p_username || '@repartidores.covery.app';

  if exists (select 1 from auth.users u where lower(u.email) = v_email) then
    perform private.fail('USERNAME_TAKEN');
  end if;

  delete from private.driver_login_reservations r where r.expires_at < now();
  insert into private.driver_login_reservations (email, reserved_by, expires_at)
  values (v_email, v_uid, now() + interval '2 minutes')
  on conflict (email) do update
    set reserved_by = excluded.reserved_by, expires_at = excluded.expires_at;
end;
$$;

revoke all on function public.admin_reserve_driver_login(text) from public, anon, authenticated;
grant execute on function public.admin_reserve_driver_login(text) to authenticated;

-- -----------------------------------------------------------------------------
-- Triggers sobre auth.users (reemplazan al de 20261210000001).
-- -----------------------------------------------------------------------------
create or replace function private.reserve_driver_login_domain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(coalesce(new.email, '')) like '%@repartidores.covery.app' then
    if tg_op = 'INSERT' then
      -- Alta: solo con una reserva vigente, que se consume.
      delete from private.driver_login_reservations r
      where r.email = lower(new.email) and r.expires_at >= now();
      if not found then
        raise exception using message = 'FORBIDDEN', errcode = '42501';
      end if;
    elsif coalesce(new.raw_app_meta_data ->> 'covery_internal', '') <> 'driver' then
      -- Cambio de email de una cuenta existente hacia el dominio interno.
      raise exception using message = 'FORBIDDEN', errcode = '42501';
    end if;
  end if;
  -- Cambio de email pendiente hacia el dominio interno: nunca.
  if lower(coalesce(new.email_change, '')) like '%@repartidores.covery.app' then
    raise exception using message = 'FORBIDDEN', errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.reserve_driver_login_domain() from public, anon, authenticated;

drop trigger if exists auth_users_reserve_driver_domain on auth.users;
drop trigger if exists auth_users_reserve_driver_domain_insert on auth.users;
drop trigger if exists auth_users_reserve_driver_domain_update on auth.users;

create trigger auth_users_reserve_driver_domain_insert
  before insert on auth.users
  for each row execute function private.reserve_driver_login_domain();

-- Solo cuando el email cambia de verdad (no en cada login ni al guardar el
-- app_metadata).
create trigger auth_users_reserve_driver_domain_update
  before update of email, email_change on auth.users
  for each row
  when (old.email is distinct from new.email or old.email_change is distinct from new.email_change)
  execute function private.reserve_driver_login_domain();
