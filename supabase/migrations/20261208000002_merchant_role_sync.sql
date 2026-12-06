-- =============================================================================
-- COVERY · El dueño de un comercio aprobado siempre tiene rol 'merchant'
--
-- El panel y la base deciden el acceso por profiles.role, no por
-- merchants.status. admin_review_merchant() actualiza los dos, pero si un
-- comercio se aprueba editando la tabla directamente (Table Editor, SQL), el
-- dueño quedaba como 'client' y el panel lo mandaba siempre a /solicitud.
--
-- 1. Trigger: al pasar un comercio a 'approved' (por cualquier vía), promueve
--    a su dueño de 'client' a 'merchant'. Nunca toca admins ni repartidores.
-- 2. Corrige los comercios ya aprobados cuyo dueño sigue como 'client'.
-- =============================================================================

create or replace function private.promote_approved_merchant_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'approved' then
    update public.profiles p
    set role = 'merchant'
    where p.id = new.owner_id
      and p.role = 'client';
  end if;
  return new;
end;
$$;

revoke all on function private.promote_approved_merchant_owner() from public, anon, authenticated;

-- Idempotente: se puede volver a aplicar si el trigger ya existe.
drop trigger if exists merchants_promote_owner on public.merchants;
create trigger merchants_promote_owner
  after insert or update of status on public.merchants
  for each row
  when (new.status = 'approved')
  execute function private.promote_approved_merchant_owner();

-- Corrección de datos existentes.
update public.profiles p
set role = 'merchant'
from public.merchants m
where m.owner_id = p.id
  and m.status = 'approved'
  and p.role = 'client';

-- -----------------------------------------------------------------------------
-- 3. Autocorrección desde el panel: si el usuario actual sigue como 'client'
--    pero es dueño de un comercio aprobado (y su cuenta está activa), pasa a
--    'merchant'. Devuelve true si el usuario quedó como 'merchant'.
--    No da nada que la aprobación no haya dado ya: solo alinea el rol.
-- -----------------------------------------------------------------------------
create or replace function public.sync_my_merchant_role()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_updated int;
begin
  if v_uid is null then
    perform private.fail('UNAUTHENTICATED', '42501');
  end if;

  update public.profiles p
  set role = 'merchant'
  where p.id = v_uid
    and p.role = 'client'
    and p.status = 'active'
    and exists (
      select 1 from public.merchants m
      where m.owner_id = v_uid and m.status = 'approved'
    );
  get diagnostics v_updated = row_count;

  if v_updated > 0 then
    perform private.log_audit('sync_role', 'profiles', v_uid::text, jsonb_build_object('role', 'merchant'));
  end if;

  return exists (
    select 1 from public.profiles p
    where p.id = v_uid and p.role = 'merchant' and p.status = 'active'
  );
end;
$$;

revoke all on function public.sync_my_merchant_role() from public, anon;
grant execute on function public.sync_my_merchant_role() to authenticated;
