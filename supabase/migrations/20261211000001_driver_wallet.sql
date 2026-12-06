-- =============================================================================
-- Billetera del repartidor: sus rendiciones de efectivo.
--
-- Las rendiciones se registran con admin_settle_driver_cash, que descuenta
-- drivers.cash_on_hand y deja el monto en audit_log (action 'settle_cash',
-- entity 'drivers', entity_id = id del repartidor, details.amount). audit_log
-- es solo para admins; esta RPC le devuelve al repartidor ÚNICAMENTE sus
-- propias rendiciones (fecha y monto), sin quién la registró ni otros datos.
--
-- Solo lectura. Las entregas y el efectivo en mano ya los lee de
-- driver_order_history y drivers. Idempotente.
-- =============================================================================

create or replace function public.driver_cash_settlements(p_from timestamptz, p_to timestamptz)
returns table (settled_at timestamptz, amount numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := private.require_role(array['driver']);

  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '400 days' then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  return query
  select a.created_at, (a.details ->> 'amount')::numeric
  from public.audit_log a
  where a.action = 'settle_cash'
    and a.entity = 'drivers'
    and a.entity_id = v_uid::text
    and a.created_at >= p_from
    and a.created_at <  p_to
    and (a.details ->> 'amount') ~ '^[0-9]+(\.[0-9]+)?$'
  order by a.created_at;
end;
$$;

revoke all on function public.driver_cash_settlements(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.driver_cash_settlements(timestamptz, timestamptz) to authenticated;

-- Las consultas de la billetera filtran por repartidor + fecha de entrega.
create index if not exists orders_driver_delivered_idx
  on public.orders (driver_id, delivered_at)
  where status = 'DELIVERED';
