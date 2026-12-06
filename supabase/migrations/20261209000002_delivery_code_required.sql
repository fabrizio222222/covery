-- =============================================================================
-- El código de 4 dígitos pasa a ser OBLIGATORIO para entregar.
--
-- driver_mark_delivered no cambia: un trigger sobre orders impide pasar de
-- PICKED_UP a DELIVERED si el código del pedido no fue validado con
-- driver_verify_delivery_code. Así la regla vale para cualquier camino que
-- marque la entrega, no solo para la app.
--
-- Salida de emergencia (cliente sin app, código bloqueado por 5 intentos):
-- un admin puede reiniciar los intentos con admin_reset_delivery_code.
-- =============================================================================

create or replace function private.require_verified_delivery_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.order_delivery_codes c
    where c.order_id = new.id and c.verified_at is not null
  ) then
    perform private.fail('DELIVERY_CODE_REQUIRED');
  end if;
  return new;
end;
$$;

revoke all on function private.require_verified_delivery_code() from public, anon, authenticated;

drop trigger if exists orders_require_delivery_code on public.orders;
create trigger orders_require_delivery_code
  before update of status on public.orders
  for each row
  when (old.status = 'PICKED_UP' and new.status = 'DELIVERED')
  execute function private.require_verified_delivery_code();

-- Reinicia los intentos fallidos de un pedido (soporte). Exige admin.
create or replace function public.admin_reset_delivery_code(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := private.require_role(array['admin']);

  update public.order_delivery_codes c
  set failed_attempts = 0
  where c.order_id = p_order_id;
  if not found then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;

  perform private.log_audit('reset_delivery_code', 'orders', p_order_id::text, '{}'::jsonb);
end;
$$;

revoke all on function public.admin_reset_delivery_code(uuid) from public, anon, authenticated;
grant execute on function public.admin_reset_delivery_code(uuid) to authenticated;
