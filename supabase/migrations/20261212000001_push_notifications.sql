-- =============================================================================
-- COVERY · Notificaciones push de pedidos (Expo Push + Web Push)
--
-- Flujo:
--   1. Registro de destinos:
--        · app del repartidor: Expo Push Token (register_push_token);
--        · panel web del comercio: suscripción Web Push del navegador
--          (register_web_push), solo hacia servicios de push conocidos.
--   2. Un trigger en public.orders encola avisos en private.push_outbox:
--        · comercio: pedido nuevo (efectivo, o Mercado Pago ya pagado);
--        · repartidores conectados de la zona: pedido listo para retirar,
--          ordenados por cercanía al comercio;
--        · repartidor: pedido asignado por otra persona, o pedido cancelado.
--      Solo se encola para usuarios que tienen algún destino registrado.
--   3. Al encolar, pg_net llama a la Edge Function push-dispatch (URL y secreto
--      en Vault). La función toma los pendientes (push_claim_batch), los envía
--      a Expo o al servicio Web Push del navegador (cifrado RFC 8291, VAPID) y
--      registra el resultado (push_finish).
--
-- Si Vault no está configurado, los pedidos funcionan igual: los avisos quedan
-- pendientes y nunca se rompe una transacción de pedido por una notificación.
-- Las notificaciones no incluyen la dirección ni los datos del cliente.
-- =============================================================================

create extension if not exists pg_net;

-- -----------------------------------------------------------------------------
-- Destinos (schema private: solo accesibles por RPC)
-- -----------------------------------------------------------------------------
create table if not exists private.push_tokens (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  token         text not null unique
                check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$'),
  app           text not null check (app in ('driver', 'merchant')),
  platform      text not null check (platform in ('ios', 'android')),
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);
create index if not exists push_tokens_user_app_idx on private.push_tokens (user_id, app);

-- Suscripciones Web Push del panel (comercios). El endpoint solo puede ser de
-- un servicio de push conocido: la Edge Function nunca llama a otra URL.
create table if not exists private.web_push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  app           text not null default 'merchant' check (app in ('merchant')),
  endpoint      text not null unique check (
                  char_length(endpoint) <= 1000
                  and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com)/'
                ),
  p256dh        text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}=*$'),
  auth          text not null check (auth ~ '^[A-Za-z0-9_-]{16,32}=*$'),
  user_agent    text check (char_length(user_agent) <= 300),
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);
create index if not exists web_push_subscriptions_user_idx on private.web_push_subscriptions (user_id, app);

-- -----------------------------------------------------------------------------
-- Cola de avisos
-- -----------------------------------------------------------------------------
create table if not exists private.push_outbox (
  id               bigint generated always as identity primary key,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  app              text not null check (app in ('driver', 'merchant')),
  kind             text not null check (kind in ('order_new', 'order_available', 'order_assigned', 'order_cancelled')),
  order_id         uuid not null references public.orders (id) on delete cascade,
  title            text not null check (char_length(title) <= 120),
  body             text not null check (char_length(body) <= 300),
  data             jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  attempts         int not null default 0,
  last_attempt_at  timestamptz,
  sent_at          timestamptz,
  last_error       text,
  -- El mismo aviso no se repite (p. ej. un pedido que vuelve a estar listo).
  unique (user_id, kind, order_id)
);
create index if not exists push_outbox_pending_idx on private.push_outbox (id) where sent_at is null;

-- -----------------------------------------------------------------------------
-- Registro de destinos
-- -----------------------------------------------------------------------------
create or replace function public.register_push_token(p_token text, p_app text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  if p_app = 'driver' then
    v_uid := private.require_role(array['driver']);
  elsif p_app = 'merchant' then
    v_uid := private.require_role(array['merchant']);
  else
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$'
     or p_platform is null or p_platform not in ('ios', 'android') then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  -- Un dispositivo pertenece a la última cuenta que inició sesión en él.
  insert into private.push_tokens (user_id, token, app, platform)
  values (v_uid, p_token, p_app, p_platform)
  on conflict (token) do update
    set user_id = excluded.user_id,
        app = excluded.app,
        platform = excluded.platform,
        last_seen_at = now();

  -- Como máximo 5 dispositivos por cuenta y app: se descartan los más viejos.
  delete from private.push_tokens t
  where t.user_id = v_uid and t.app = p_app
    and t.id not in (
      select t2.id from private.push_tokens t2
      where t2.user_id = v_uid and t2.app = p_app
      order by t2.last_seen_at desc
      limit 5
    );
end;
$$;

-- Al cerrar sesión: el dispositivo deja de recibir avisos de esta cuenta.
create or replace function public.unregister_push_token(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    perform private.fail('UNAUTHENTICATED', '42501');
  end if;
  delete from private.push_tokens t where t.token = p_token and t.user_id = v_uid;
end;
$$;

-- Web Push del panel del comercio: alta (al tocar "Activar avisos").
create or replace function public.register_web_push(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
begin
  v_uid := private.require_role(array['merchant']);

  begin
    -- Un navegador pertenece a la última cuenta que activó avisos en él.
    insert into private.web_push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
    values (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
    on conflict (endpoint) do update
      set user_id = excluded.user_id,
          p256dh = excluded.p256dh,
          auth = excluded.auth,
          user_agent = excluded.user_agent,
          last_seen_at = now();
  exception when check_violation or not_null_violation then
    perform private.fail('INVALID_INPUT', '22023');
  end;

  -- Como máximo 5 navegadores por comercio: se descartan los más viejos.
  delete from private.web_push_subscriptions w
  where w.user_id = v_uid
    and w.id not in (
      select w2.id from private.web_push_subscriptions w2
      where w2.user_id = v_uid
      order by w2.last_seen_at desc
      limit 5
    );
end;
$$;

-- Baja (al desactivar avisos o cerrar sesión). Solo la del propio usuario.
create or replace function public.unregister_web_push(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    perform private.fail('UNAUTHENTICATED', '42501');
  end if;
  delete from private.web_push_subscriptions w where w.endpoint = p_endpoint and w.user_id = v_uid;
end;
$$;

-- -----------------------------------------------------------------------------
-- Encolado y disparo
-- -----------------------------------------------------------------------------
create or replace function private.money_ar(p_amount numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select '$ ' || replace(to_char(round(coalesce(p_amount, 0)), 'FM999,999,999,990'), ',', '.');
$$;

create or replace function private.push_enqueue(
  p_user uuid, p_app text, p_kind text, p_order uuid, p_title text, p_body text, p_data jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.push_tokens t where t.user_id = p_user and t.app = p_app)
     and not exists (select 1 from private.web_push_subscriptions w where w.user_id = p_user and w.app = p_app) then
    return;
  end if;
  insert into private.push_outbox (user_id, app, kind, order_id, title, body, data)
  values (p_user, p_app, p_kind, p_order, left(p_title, 120), left(p_body, 300),
          coalesce(p_data, '{}'::jsonb) || jsonb_build_object('type', p_kind, 'orderId', p_order))
  on conflict (user_id, kind, order_id) do nothing;
end;
$$;

-- Llama a push-dispatch. URL y secreto viven en Vault:
--   covery_push_dispatch_url    → https://<ref>.supabase.co/functions/v1/push-dispatch
--   covery_push_dispatch_secret → el mismo valor que PUSH_DISPATCH_SECRET de la función
create or replace function private.push_kick()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url    text;
  v_secret text;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'covery_push_dispatch_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'covery_push_dispatch_secret';
  if v_url is null or v_secret is null then
    return null;
  end if;
  -- pg_net encola la llamada dentro de esta transacción y la envía después del
  -- commit: la función siempre ve los avisos ya guardados.
  perform net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 10000
  );
  return null;
exception when others then
  -- Una notificación nunca debe impedir crear o mover un pedido.
  raise warning 'push_kick: %', sqlerrm;
  return null;
end;
$$;

drop trigger if exists push_outbox_kick on private.push_outbox;
create trigger push_outbox_kick
  after insert on private.push_outbox
  for each statement execute function private.push_kick();

-- -----------------------------------------------------------------------------
-- Trigger de pedidos
-- -----------------------------------------------------------------------------
create or replace function private.orders_push_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant record;
  v_driver   record;
  v_short    text := upper(left(new.id::text, 6));
begin
  select m.name, m.owner_id, m.zone_id, m.location into v_merchant
  from public.merchants m where m.id = new.merchant_id;
  if not found then
    return null;
  end if;

  -- Comercio: pedido nuevo que ya puede aceptar (efectivo, o MP acreditado).
  if (tg_op = 'INSERT' and new.status = 'CREATED' and (new.payment_method = 'CASH' or new.payment_status = 'PAID'))
     or (tg_op = 'UPDATE' and new.status = 'CREATED' and new.payment_method <> 'CASH'
         and old.payment_status = 'PENDING' and new.payment_status = 'PAID') then
    perform private.push_enqueue(
      v_merchant.owner_id, 'merchant', 'order_new', new.id,
      'Nuevo pedido #' || v_short,
      'Total ' || private.money_ar(new.subtotal_amount) || ' · ' ||
        case when new.payment_method = 'CASH' then 'efectivo' else 'pagado con Mercado Pago' end ||
        '. Aceptalo en el panel.',
      jsonb_build_object('screen', 'merchant_orders', 'url', '/merchant')
    );
  end if;

  if tg_op <> 'UPDATE' or new.status is not distinct from old.status then
    return null;
  end if;

  -- Repartidores: pedido listo para retirar en su zona.
  if new.status = 'READY_FOR_PICKUP' and new.driver_id is null then
    for v_driver in
      select d.id,
             case when d.current_location is not null
                  then extensions.st_distance(d.current_location, v_merchant.location) end as meters
      from public.drivers d
      join public.profiles p on p.id = d.id and p.status = 'active'
      where d.zone_id = v_merchant.zone_id
        and d.status = 'approved'
        and d.is_online
        -- Conectado de verdad: envió ubicación hace poco (la app manda al menos
        -- cada 60 s). Un teléfono que se cerró sin desconectarse no recibe avisos.
        and d.location_updated_at > now() - interval '10 minutes'
        -- El mismo criterio que driver_claim_order: libres y con margen de efectivo.
        and not exists (
          select 1 from public.orders o
          where o.driver_id = d.id and o.status in ('ASSIGNED_TO_DRIVER', 'PICKED_UP')
        )
        and (new.payment_method <> 'CASH' or d.cash_on_hand + new.total_amount <= d.cash_limit)
      order by meters nulls last
      limit 20
    loop
      perform private.push_enqueue(
        v_driver.id, 'driver', 'order_available', new.id,
        'Pedido listo en ' || v_merchant.name,
        coalesce('A ' || case when v_driver.meters < 1000 then (round(v_driver.meters / 100) * 100)::int || ' m'
                              else to_char(v_driver.meters / 1000, 'FM990.0') || ' km' end || ' · ', '') ||
          'Envío ' || private.money_ar(new.delivery_fee) || ' · ' ||
          case when new.payment_method = 'CASH' then 'cobrás ' || private.money_ar(new.total_amount) || ' en efectivo'
               else 'ya pagado' end,
        jsonb_build_object('screen', 'disponibles')
      );
    end loop;

  -- Repartidor: le asignaron un pedido (si lo tomó él mismo, no hace falta avisarle).
  elsif new.status = 'ASSIGNED_TO_DRIVER' and new.driver_id is not null
        and new.driver_id is distinct from (select auth.uid()) then
    perform private.push_enqueue(
      new.driver_id, 'driver', 'order_assigned', new.id,
      'Te asignaron un pedido',
      'Retiralo en ' || v_merchant.name || ' · envío ' || private.money_ar(new.delivery_fee),
      jsonb_build_object('screen', 'pedido-activo')
    );

  -- Repartidor: se canceló el pedido que tenía en curso.
  elsif new.status = 'CANCELLED' and coalesce(new.driver_id, old.driver_id) is not null
        and old.status in ('ASSIGNED_TO_DRIVER', 'PICKED_UP') then
    perform private.push_enqueue(
      coalesce(new.driver_id, old.driver_id), 'driver', 'order_cancelled', new.id,
      'Pedido cancelado',
      'Se canceló el pedido de ' || v_merchant.name || '. No hace falta que sigas con la entrega.',
      jsonb_build_object('screen', 'inicio')
    );
  end if;

  return null;
exception when others then
  raise warning 'orders_push_notify: %', sqlerrm;
  return null;
end;
$$;

drop trigger if exists orders_push_notify_insert on public.orders;
create trigger orders_push_notify_insert
  after insert on public.orders
  for each row execute function private.orders_push_notify();

drop trigger if exists orders_push_notify_update on public.orders;
create trigger orders_push_notify_update
  after update of status, payment_status on public.orders
  for each row execute function private.orders_push_notify();

-- -----------------------------------------------------------------------------
-- RPC de la Edge Function push-dispatch (solo service_role)
-- -----------------------------------------------------------------------------
-- Toma avisos pendientes (recientes: un aviso de hace más de 15 min ya no sirve)
-- y devuelve un mensaje por destino: channel = 'expo' (token en `target`) o
-- 'web' (endpoint en `target` + claves p256dh/auth). last_attempt_at evita que
-- dos ejecuciones simultáneas envíen el mismo aviso.
drop function if exists public.push_claim_batch(int);
create or replace function public.push_claim_batch(p_limit int default 100)
returns table (
  outbox_id bigint, channel text, target text, p256dh text, auth text,
  title text, body text, data jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with picked as (
    select o.id from private.push_outbox o
    where o.sent_at is null
      and o.attempts < 5
      and o.created_at > now() - interval '15 minutes'
      and (o.last_attempt_at is null or o.last_attempt_at < now() - interval '30 seconds')
    order by o.id
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
    for update skip locked
  ), claimed as (
    update private.push_outbox o
    set attempts = o.attempts + 1, last_attempt_at = now()
    from picked where o.id = picked.id
    returning o.id, o.user_id, o.app, o.title, o.body, o.data
  )
  select c.id, 'expo'::text, t.token, null::text, null::text, c.title, c.body, c.data
  from claimed c
  join private.push_tokens t on t.user_id = c.user_id and t.app = c.app
  union all
  select c.id, 'web'::text, w.endpoint, w.p256dh, w.auth, c.title, c.body, c.data
  from claimed c
  join private.web_push_subscriptions w on w.user_id = c.user_id and w.app = c.app;
end;
$$;

-- Registra el resultado: avisos enviados, errores y destinos dados de baja
-- (tokens de Expo con DeviceNotRegistered; endpoints web con 404/410).
drop function if exists public.push_finish(bigint[], jsonb, text[]);
create or replace function public.push_finish(
  p_sent bigint[], p_errors jsonb, p_invalid_tokens text[], p_invalid_endpoints text[] default '{}'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.push_outbox o set sent_at = now(), last_error = null
  where o.id = any (coalesce(p_sent, '{}'));

  update private.push_outbox o set last_error = left(e.value, 300)
  from jsonb_each_text(coalesce(p_errors, '{}'::jsonb)) e
  where o.id = e.key::bigint and o.sent_at is null;

  delete from private.push_tokens t where t.token = any (coalesce(p_invalid_tokens, '{}'));
  delete from private.web_push_subscriptions w where w.endpoint = any (coalesce(p_invalid_endpoints, '{}'));

  -- Limpieza: la cola guarda una semana de historial.
  delete from private.push_outbox o where o.created_at < now() - interval '7 days';
end;
$$;

revoke all on function
  public.register_push_token(text, text, text),
  public.unregister_push_token(text),
  public.register_web_push(text, text, text, text),
  public.unregister_web_push(text),
  public.push_claim_batch(int),
  public.push_finish(bigint[], jsonb, text[], text[])
from public, anon, authenticated;

grant execute on function
  public.register_push_token(text, text, text),
  public.unregister_push_token(text),
  public.register_web_push(text, text, text, text),
  public.unregister_web_push(text)
to authenticated;

grant execute on function
  public.push_claim_batch(int),
  public.push_finish(bigint[], jsonb, text[], text[])
to service_role;

revoke all on function
  private.money_ar(numeric),
  private.push_enqueue(uuid, text, text, uuid, text, text, jsonb),
  private.push_kick(),
  private.orders_push_notify()
from public, anon, authenticated;
