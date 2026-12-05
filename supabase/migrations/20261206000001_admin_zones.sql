-- =============================================================================
-- COVERY · Migración 5 · Gestión de zonas por RPC
--
-- Hasta ahora el admin escribía `zones` directamente (protegido solo por RLS).
-- Se reemplaza por funciones que validan el polígono (forma, región,
-- superposición y comercios afectados). Los cambios siguen auditados por el
-- trigger zones_audit.
-- =============================================================================

revoke insert, update on public.zones from authenticated;
drop policy if exists zones_insert_admin on public.zones;
drop policy if exists zones_update_admin on public.zones;

-- -----------------------------------------------------------------------------
-- Validación del polígono
-- -----------------------------------------------------------------------------
-- Recibe un GeoJSON Polygon (un solo anillo, sin huecos). Exige:
--   * entre 4 y 201 posiciones (3 a 200 vértices + cierre) y anillo cerrado;
--   * todos los puntos dentro de la región de operación (Comarca Andina,
--     margen amplio): detecta latitud/longitud invertidas;
--   * polígono válido (sin autointersecciones).
create or replace function private.parse_zone_boundary(p_geojson jsonb)
returns extensions.geography
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_ring  jsonb;
  v_count int;
  v_geom  extensions.geometry;
begin
  if p_geojson is null
     or p_geojson ->> 'type' is distinct from 'Polygon'
     or jsonb_typeof(p_geojson -> 'coordinates') is distinct from 'array'
     or jsonb_array_length(p_geojson -> 'coordinates') <> 1 then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  v_ring  := p_geojson -> 'coordinates' -> 0;
  v_count := jsonb_array_length(v_ring);
  if v_count not between 4 and 201 or (v_ring -> 0) is distinct from (v_ring -> (v_count - 1)) then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_ring) p
    where jsonb_typeof(p) <> 'array'
       or jsonb_array_length(p) <> 2
       or jsonb_typeof(p -> 0) <> 'number'
       or jsonb_typeof(p -> 1) <> 'number'
       or (p ->> 0)::numeric not between -72.5 and -70.5   -- longitud
       or (p ->> 1)::numeric not between -43.0 and -41.0   -- latitud
  ) then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  begin
    v_geom := extensions.st_setsrid(extensions.st_geomfromgeojson(p_geojson::text), 4326);
  exception when others then
    perform private.fail('INVALID_INPUT', '22023');
  end;

  if not extensions.st_isvalid(v_geom) or extensions.st_area(v_geom) = 0 then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  return v_geom::extensions.geography;
end;
$$;

-- Falla si la zona (activa) se superpone con otra zona activa. Tocarse en el
-- borde está permitido.
create or replace function private.assert_no_zone_overlap(
  p_zone_id  uuid,
  p_boundary extensions.geography
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.zones z
    where z.is_active
      and z.id is distinct from p_zone_id
      and extensions.st_intersects(z.boundary::extensions.geometry, p_boundary::extensions.geometry)
      and not extensions.st_touches(z.boundary::extensions.geometry, p_boundary::extensions.geometry)
  ) then
    perform private.fail('ZONE_OVERLAP');
  end if;
end;
$$;

create or replace function private.assert_fee(p_value numeric)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or p_value < 0 or p_value > 1000000 then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Lectura para el panel (incluye inactivas y el polígono como GeoJSON)
-- -----------------------------------------------------------------------------
create or replace function public.admin_list_zones()
returns table (
  id                        uuid,
  code                      text,
  name                      text,
  province                  text,
  boundary_geojson          jsonb,
  local_base_fee            numeric,
  local_per_km_fee          numeric,
  interurban_base_fee       numeric,
  interurban_per_km_fee     numeric,
  interurban_min_order      numeric,
  weather_surcharge_active  boolean,
  weather_surcharge_amount  numeric,
  is_active                 boolean,
  merchant_count            bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role(array['admin']);
  return query
  select z.id, z.code, z.name, z.province,
         extensions.st_asgeojson(z.boundary::extensions.geometry, 6)::jsonb,
         z.local_base_fee, z.local_per_km_fee, z.interurban_base_fee, z.interurban_per_km_fee,
         z.interurban_min_order, z.weather_surcharge_active, z.weather_surcharge_amount, z.is_active,
         (select count(*) from public.merchants m where m.zone_id = z.id)
  from public.zones z
  order by z.code;
end;
$$;

-- -----------------------------------------------------------------------------
-- Alta de zona
-- -----------------------------------------------------------------------------
create or replace function public.admin_create_zone(
  p_code                   text,
  p_name                   text,
  p_province               text,
  p_boundary               jsonb,
  p_local_base_fee         numeric,
  p_local_per_km_fee       numeric,
  p_interurban_base_fee    numeric,
  p_interurban_per_km_fee  numeric,
  p_interurban_min_order   numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_boundary extensions.geography;
  v_id       uuid;
begin
  perform private.require_role(array['admin']);

  if p_code is null or p_code !~ '^[A-Z0-9_]{2,40}$' then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  if p_province is null or p_province not in ('Rio Negro', 'Chubut') then
    perform private.fail('INVALID_INPUT', '22023');
  end if;
  perform private.assert_fee(p_local_base_fee);
  perform private.assert_fee(p_local_per_km_fee);
  perform private.assert_fee(p_interurban_base_fee);
  perform private.assert_fee(p_interurban_per_km_fee);
  perform private.assert_fee(p_interurban_min_order);

  v_boundary := private.parse_zone_boundary(p_boundary);
  perform private.assert_no_zone_overlap(null, v_boundary);

  if exists (select 1 from public.zones z where z.code = p_code) then
    perform private.fail('ZONE_CODE_TAKEN');
  end if;

  insert into public.zones (
    code, name, province, boundary,
    local_base_fee, local_per_km_fee, interurban_base_fee, interurban_per_km_fee, interurban_min_order
  ) values (
    p_code, private.clean_text(p_name, 2, 100), p_province, v_boundary,
    p_local_base_fee, p_local_per_km_fee, p_interurban_base_fee, p_interurban_per_km_fee, p_interurban_min_order
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Edición de zona. p_boundary null = conservar el polígono actual.
-- El código no se edita (lo referencian los pedidos).
-- -----------------------------------------------------------------------------
create or replace function public.admin_update_zone(
  p_zone_id                  uuid,
  p_name                     text,
  p_boundary                 jsonb,
  p_local_base_fee           numeric,
  p_local_per_km_fee         numeric,
  p_interurban_base_fee      numeric,
  p_interurban_per_km_fee    numeric,
  p_interurban_min_order     numeric,
  p_weather_surcharge_active boolean,
  p_weather_surcharge_amount numeric,
  p_is_active                boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_boundary extensions.geography;
begin
  perform private.require_role(array['admin']);

  perform 1 from public.zones z where z.id = p_zone_id for update;
  if not found then
    perform private.fail('NOT_FOUND', 'P0002');
  end if;

  perform private.assert_fee(p_local_base_fee);
  perform private.assert_fee(p_local_per_km_fee);
  perform private.assert_fee(p_interurban_base_fee);
  perform private.assert_fee(p_interurban_per_km_fee);
  perform private.assert_fee(p_interurban_min_order);
  perform private.assert_fee(p_weather_surcharge_amount);
  if p_weather_surcharge_active is null or p_is_active is null then
    perform private.fail('INVALID_INPUT', '22023');
  end if;

  if p_boundary is null then
    select z.boundary into v_boundary from public.zones z where z.id = p_zone_id;
  else
    v_boundary := private.parse_zone_boundary(p_boundary);
    -- Ningún comercio de la zona puede quedar fuera del nuevo polígono.
    if exists (
      select 1 from public.merchants m
      where m.zone_id = p_zone_id
        and m.status <> 'suspended'
        and not extensions.st_covers(v_boundary, m.location)
    ) then
      perform private.fail('ZONE_EXCLUDES_MERCHANTS');
    end if;
  end if;

  if p_is_active then
    perform private.assert_no_zone_overlap(p_zone_id, v_boundary);
  end if;

  update public.zones z
  set name                     = private.clean_text(p_name, 2, 100),
      boundary                 = v_boundary,
      local_base_fee           = p_local_base_fee,
      local_per_km_fee         = p_local_per_km_fee,
      interurban_base_fee      = p_interurban_base_fee,
      interurban_per_km_fee    = p_interurban_per_km_fee,
      interurban_min_order     = p_interurban_min_order,
      weather_surcharge_active = p_weather_surcharge_active,
      weather_surcharge_amount = p_weather_surcharge_amount,
      is_active                = p_is_active
  where z.id = p_zone_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Permisos: Postgres otorga EXECUTE a PUBLIC en toda función nueva; se revoca
-- explícitamente y se concede solo lo necesario.
-- -----------------------------------------------------------------------------
revoke all on function
  private.parse_zone_boundary(jsonb),
  private.assert_no_zone_overlap(uuid, extensions.geography),
  private.assert_fee(numeric),
  public.admin_list_zones(),
  public.admin_create_zone(text, text, text, jsonb, numeric, numeric, numeric, numeric, numeric),
  public.admin_update_zone(uuid, text, jsonb, numeric, numeric, numeric, numeric, numeric, boolean, numeric, boolean)
from public, anon, authenticated;

grant execute on function
  public.admin_list_zones(),
  public.admin_create_zone(text, text, text, jsonb, numeric, numeric, numeric, numeric, numeric),
  public.admin_update_zone(uuid, text, jsonb, numeric, numeric, numeric, numeric, numeric, boolean, numeric, boolean)
to authenticated;
