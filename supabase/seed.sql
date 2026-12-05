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
