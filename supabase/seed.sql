-- =============================================================================
-- Datos de DESARROLLO (se cargan con `pnpm db:reset`). Nunca en producción.
--
-- Las zonas son RECTÁNGULOS APROXIMADOS alrededor de cada localidad, solo para
-- probar. No representan límites reales de cobertura: en producción, cargar
-- los polígonos reales desde la cuenta de admin.
-- =============================================================================

insert into public.zones (code, name, province, boundary) values
  ('NODO_BOLSON', 'El Bolsón (aprox. desarrollo)', 'Rio Negro',
   'SRID=4326;POLYGON((-71.60 -42.02, -71.47 -42.02, -71.47 -41.90, -71.60 -41.90, -71.60 -42.02))'),
  ('NODO_PUELO', 'Lago Puelo (aprox. desarrollo)', 'Chubut',
   'SRID=4326;POLYGON((-71.68 -42.12, -71.55 -42.12, -71.55 -42.03, -71.68 -42.03, -71.68 -42.12))')
on conflict (code) do nothing;

-- Usuarios: crearlos desde la app (registro) o desde Studio (Authentication).
-- Para convertir uno en admin, ver README.md → "Cuentas y roles".

-- -----------------------------------------------------------------------------
-- Repartidor de PRUEBA con usuario + contraseña (solo base local).
--   Usuario: prueba1 · Contraseña: Prueba12345
-- En la nube NO se usa este seed: las cuentas reales las crea un admin con la
-- Edge Function admin-create-driver.
-- -----------------------------------------------------------------------------
do $$
declare
  v_id    uuid := '00000000-0000-4000-8000-00000000d001';
  v_email text := 'prueba1@repartidores.covery.app';
begin
  if exists (select 1 from auth.users where id = v_id) then
    return;
  end if;

  -- La base solo acepta el dominio interno con una reserva vigente.
  insert into private.driver_login_reservations (email, reserved_by, expires_at)
  values (v_email, v_id, now() + interval '2 minutes')
  on conflict (email) do nothing;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt('Prueba12345', extensions.gen_salt('bf')), now(),
    jsonb_build_object('provider', 'email', 'providers', array['email'],
                       'covery_internal', 'driver', 'username', 'prueba1'),
    jsonb_build_object('full_name', 'Repartidor de prueba'),
    now(), now(), '', '', '', ''
  );

  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, 'email',
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
          now(), now(), now());

  -- handle_new_user ya creó el perfil como cliente: pasarlo a repartidor aprobado.
  update public.profiles set role = 'driver' where id = v_id;
  insert into public.drivers (id, zone_id, vehicle_type, status)
  select v_id, z.id, 'MOTO', 'approved' from public.zones z where z.code = 'NODO_BOLSON';
end;
$$;
