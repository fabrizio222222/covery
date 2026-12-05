-- =============================================================================
-- COVERY · Migración 6 · Pagos con Mercado Pago
--
-- Un pedido TRANSFER_MP solo pasa a PAID mediante public.mp_record_payment(),
-- que ejecuta EXCLUSIVAMENTE la Edge Function mp-webhook con la clave
-- service_role, después de:
--   1. verificar la firma HMAC de la notificación, y
--   2. consultar el pago en la API de Mercado Pago con nuestro access token
--      (los datos de la notificación no se usan como fuente de verdad).
-- Esta función vuelve a validar monto, moneda, modo y estado del pedido.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Registro de pagos recibidos (uno por ID de pago de MP: idempotencia)
-- -----------------------------------------------------------------------------
create table if not exists public.mp_payments (
  mp_payment_id       bigint primary key,
  order_id            uuid references public.orders (id),
  status              text not null,
  status_detail       text,
  transaction_amount  numeric(12,2),
  currency_id         text,
  live_mode           boolean not null,
  external_reference  text,
  date_approved       timestamptz,
  outcome             text not null check (outcome in (
                        'applied',              -- el pedido pasó a PAID con este pago
                        'already_applied',      -- notificación repetida de un pago ya aplicado
                        'not_approved',         -- pago pendiente/rechazado: solo se registra
                        'reversed',             -- pago aplicado que luego se devolvió/contracargó
                        'wrong_mode',           -- pago de prueba en producción (o al revés)
                        'unknown_order',        -- external_reference no corresponde a un pedido
                        'order_not_payable',    -- el pedido no es TRANSFER_MP
                        'amount_mismatch',      -- monto o moneda distintos al total del pedido
                        'order_cancelled',      -- pago aprobado de un pedido cancelado
                        'duplicate_payment'     -- segundo pago aprobado de un pedido ya pagado
                      )),
  times_seen          int not null default 1,
  first_seen_at       timestamptz not null default now(),
  last_seen_at        timestamptz not null default now()
);
create index if not exists mp_payments_order_id_idx on public.mp_payments (order_id);

alter table public.mp_payments enable row level security;

grant select on public.mp_payments to authenticated;

create policy mp_payments_select_admin on public.mp_payments
  for select to authenticated
  using ((select private.is_admin()));

-- -----------------------------------------------------------------------------
-- Aplicar un pago verificado (solo service_role)
-- Devuelve el outcome registrado.
-- -----------------------------------------------------------------------------
create or replace function public.mp_record_payment(
  p_mp_payment_id      bigint,
  p_status             text,
  p_status_detail      text,
  p_amount             numeric,
  p_currency_id        text,
  p_live_mode          boolean,
  p_external_reference text,
  p_date_approved      timestamptz,
  p_expect_live_mode   boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order     record;
  v_order_id  uuid;
  v_prev      public.mp_payments%rowtype;
  v_outcome   text;
begin
  -- Además del GRANT (solo service_role), se verifica el rol del JWT.
  if coalesce((select auth.jwt()) ->> 'role', '') <> 'service_role' then
    perform private.fail('FORBIDDEN', '42501');
  end if;

  if p_mp_payment_id is null or p_mp_payment_id <= 0
     or p_status is null or p_live_mode is null or p_expect_live_mode is null then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  -- Serializa el procesamiento de un mismo pago (notificaciones simultáneas).
  perform pg_advisory_xact_lock(hashtextextended('mp_payment:' || p_mp_payment_id::text, 0));

  select * into v_prev from public.mp_payments mp where mp.mp_payment_id = p_mp_payment_id;

  if p_external_reference ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    v_order_id := p_external_reference::uuid;
    select o.id, o.status, o.payment_method, o.payment_status, o.total_amount into v_order
    from public.orders o where o.id = v_order_id
    for update;
    if not found then
      v_order_id := null;
    end if;
  end if;

  -- Decidir el resultado. Solo la rama 'applied' modifica el pedido.
  if p_live_mode is distinct from p_expect_live_mode then
    v_outcome := 'wrong_mode';
  elsif v_order_id is null then
    v_outcome := 'unknown_order';
  elsif p_status <> 'approved' then
    v_outcome := case
      when v_prev.outcome in ('applied', 'already_applied', 'reversed')
           and p_status in ('refunded', 'charged_back', 'cancelled') then 'reversed'
      else 'not_approved'
    end;
  elsif v_order.payment_method <> 'TRANSFER_MP' then
    v_outcome := 'order_not_payable';
  elsif p_currency_id is distinct from 'ARS' or p_amount is distinct from v_order.total_amount then
    v_outcome := 'amount_mismatch';
  elsif v_prev.outcome in ('applied', 'already_applied') then
    v_outcome := 'already_applied';
  elsif v_order.status = 'CANCELLED' then
    v_outcome := 'order_cancelled';
  elsif v_order.payment_status <> 'PENDING' then
    v_outcome := 'duplicate_payment';
  else
    v_outcome := 'applied';
  end if;

  if v_outcome = 'applied' then
    update public.orders o set payment_status = 'PAID' where o.id = v_order_id;
    perform private.log_audit('mp_payment_applied', 'orders', v_order_id::text,
      jsonb_build_object('mp_payment_id', p_mp_payment_id, 'amount', p_amount));
  elsif v_outcome in ('order_cancelled', 'duplicate_payment', 'amount_mismatch', 'reversed')
        and v_prev.outcome is distinct from v_outcome then
    -- Requieren intervención de un admin (devolución o revisión manual).
    perform private.log_audit('mp_payment_needs_review', 'orders', coalesce(v_order_id::text, p_external_reference),
      jsonb_build_object('mp_payment_id', p_mp_payment_id, 'outcome', v_outcome, 'status', p_status,
                         'amount', p_amount, 'currency', p_currency_id));
  end if;

  insert into public.mp_payments as mp (
    mp_payment_id, order_id, status, status_detail, transaction_amount, currency_id,
    live_mode, external_reference, date_approved, outcome
  ) values (
    p_mp_payment_id, v_order_id, p_status, left(p_status_detail, 100), p_amount, left(p_currency_id, 3),
    p_live_mode, left(p_external_reference, 64), p_date_approved, v_outcome
  )
  on conflict (mp_payment_id) do update
  set status        = excluded.status,
      status_detail = excluded.status_detail,
      date_approved = excluded.date_approved,
      outcome       = excluded.outcome,
      times_seen    = mp.times_seen + 1,
      last_seen_at  = now();

  return v_outcome;
end;
$$;

-- -----------------------------------------------------------------------------
-- El comercio no acepta pedidos con Mercado Pago hasta que estén pagados.
-- -----------------------------------------------------------------------------
create or replace function public.merchant_accept_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- payment_status solo avanza (PENDING → PAID), así que verificarlo antes
  -- del bloqueo que toma merchant_transition no abre una carrera.
  if exists (
    select 1 from public.orders o
    where o.id = p_order_id
      and o.payment_method = 'TRANSFER_MP'
      and o.payment_status = 'PENDING'
      and private.can_manage_merchant(o.merchant_id)
  ) then
    perform private.fail('PAYMENT_PENDING');
  end if;
  perform private.merchant_transition(p_order_id, 'CREATED', 'ACCEPTED_BY_MERCHANT');
end;
$$;

-- -----------------------------------------------------------------------------
-- Datos para generar el link de pago (lo usa mp-create-preference con la
-- sesión del cliente). Valida propiedad y estado; el monto sale de la base.
-- -----------------------------------------------------------------------------
create or replace function public.get_order_for_payment(p_order_id uuid)
returns table (order_id uuid, total_amount numeric, merchant_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid;
  v_order record;
begin
  v_uid := private.require_role(array['client']);

  select o.id, o.client_id, o.status, o.payment_method, o.payment_status, o.total_amount, m.name as merchant_name
    into v_order
  from public.orders o
  join public.merchants m on m.id = o.merchant_id
  where o.id = p_order_id;

  if not found or v_order.client_id <> v_uid then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;
  if v_order.payment_method <> 'TRANSFER_MP'
     or v_order.payment_status <> 'PENDING'
     or v_order.status <> 'CREATED' then
    perform private.fail('ORDER_NOT_PAYABLE');
  end if;

  return query select v_order.id, v_order.total_amount, v_order.merchant_name;
end;
$$;

-- -----------------------------------------------------------------------------
-- Permisos
-- -----------------------------------------------------------------------------
revoke all on function
  public.mp_record_payment(bigint, text, text, numeric, text, boolean, text, timestamptz, boolean),
  public.merchant_accept_order(uuid),
  public.get_order_for_payment(uuid)
from public, anon, authenticated;

grant execute on function
  public.mp_record_payment(bigint, text, text, numeric, text, boolean, text, timestamptz, boolean)
to service_role;

grant execute on function
  public.merchant_accept_order(uuid),
  public.get_order_for_payment(uuid)
to authenticated;
