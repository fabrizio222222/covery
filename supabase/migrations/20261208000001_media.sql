-- =============================================================================
-- COVERY · Imágenes: bucket `media`, logo/portada de comercios, foto de
-- productos y banners promocionales.
--
-- 1. Columnas logo_url / banner_url (merchants) e image_url (products).
-- 2. Tabla public.banners (promos de cada comercio).
-- 3. merchants_public expone logo_url y banner_url.
-- 4. Bucket público `media` y sus políticas RLS en storage.objects.
--
-- Rutas del bucket (las arma @covery/shared → mediaPath):
--   merchants/<merchant_id>/<logo|banner|products|banners>/<uuid>.<jpg|png|webp>
-- El segundo segmento decide quién puede escribir: solo quien administra ese
-- comercio (private.can_manage_merchant). La lectura es pública por URL.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Columnas de imagen
-- -----------------------------------------------------------------------------
alter table public.merchants
  add column if not exists logo_url   text check (logo_url   is null or (char_length(logo_url)   <= 1000 and logo_url   ~ '^https?://')),
  add column if not exists banner_url text check (banner_url is null or (char_length(banner_url) <= 1000 and banner_url ~ '^https?://'));

alter table public.products
  add column if not exists image_url  text check (image_url  is null or (char_length(image_url)  <= 1000 and image_url  ~ '^https?://'));

-- Los GRANT por columna son la lista blanca de lo editable: se suman las nuevas.
grant update (logo_url, banner_url) on public.merchants to authenticated;
grant insert (image_url) on public.products to authenticated;
grant update (image_url) on public.products to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Banners promocionales de cada comercio
-- -----------------------------------------------------------------------------
create table if not exists public.banners (
  id           uuid primary key default gen_random_uuid(),
  merchant_id  uuid not null references public.merchants (id) on delete cascade,
  image_url    text not null check (char_length(image_url) <= 1000 and image_url ~ '^https?://'),
  title        text check (title is null or char_length(title) between 1 and 120),
  sort_order   int  not null default 0 check (sort_order between 0 and 1000),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists banners_merchant_id_idx on public.banners (merchant_id, sort_order);

drop trigger if exists banners_set_updated_at on public.banners;
create trigger banners_set_updated_at before update on public.banners
  for each row execute function private.set_updated_at();

drop trigger if exists banners_guard_columns on public.banners;
create trigger banners_guard_columns before update on public.banners
  for each row execute function private.guard_protected_columns('id', 'merchant_id', 'created_at');

alter table public.banners enable row level security;

grant select on public.banners to anon, authenticated;
grant insert (merchant_id, image_url, title, sort_order, is_active) on public.banners to authenticated;
grant update (image_url, title, sort_order, is_active) on public.banners to authenticated;
grant delete on public.banners to authenticated;

drop policy if exists banners_select_public on public.banners;
create policy banners_select_public on public.banners
  for select to anon, authenticated
  using (is_active and private.is_public_merchant(merchant_id));

drop policy if exists banners_select_owner on public.banners;
create policy banners_select_owner on public.banners
  for select to authenticated
  using (private.owns_merchant(merchant_id));

drop policy if exists banners_select_admin on public.banners;
create policy banners_select_admin on public.banners
  for select to authenticated
  using ((select private.is_admin()));

drop policy if exists banners_insert_owner on public.banners;
create policy banners_insert_owner on public.banners
  for insert to authenticated
  with check (private.can_manage_merchant(merchant_id));

drop policy if exists banners_update_owner on public.banners;
create policy banners_update_owner on public.banners
  for update to authenticated
  using (private.can_manage_merchant(merchant_id))
  with check (private.can_manage_merchant(merchant_id));

drop policy if exists banners_delete_owner on public.banners;
create policy banners_delete_owner on public.banners
  for delete to authenticated
  using (private.can_manage_merchant(merchant_id));

-- -----------------------------------------------------------------------------
-- 3. Vista pública: mismas columnas + logo y portada (agregadas AL FINAL,
--    que es lo único que permite create or replace view).
-- -----------------------------------------------------------------------------
create or replace view public.merchants_public
with (security_barrier = true)
as
select
  m.id,
  m.zone_id,
  m.name,
  m.category,
  m.prep_time_minutes,
  m.is_open,
  m.visual_reference,
  extensions.st_y(m.location::extensions.geometry) as lat,
  extensions.st_x(m.location::extensions.geometry) as lng,
  m.logo_url,
  m.banner_url
from public.merchants m
join public.zones z on z.id = m.zone_id
where m.status = 'approved'
  and z.is_active;

-- -----------------------------------------------------------------------------
-- 4. Storage: bucket público `media`
-- -----------------------------------------------------------------------------
-- Público = los archivos se leen por URL sin sesión (getPublicUrl). Límite de
-- tamaño y tipos también en el bucket: si alguien sube directo a la API de
-- Storage saltándose el panel, igual se rechaza. Sin SVG (puede llevar JS).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ¿El usuario actual administra el comercio dueño de esta ruta del bucket?
-- Valida el formato antes de convertir a uuid (un cast inválido abortaría la
-- consulta con un error en vez de devolver false).
create or replace function private.can_manage_media_object(p_name text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (storage.foldername(p_name))[1] = 'merchants'
    and (storage.foldername(p_name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (storage.foldername(p_name))[3] in ('logo', 'banner', 'products', 'banners')
    and private.can_manage_merchant(((storage.foldername(p_name))[2])::uuid),
    false
  )
$$;

revoke all on function private.can_manage_media_object(text) from public, anon;
grant execute on function private.can_manage_media_object(text) to authenticated;

-- Sin política de SELECT pública: la lectura va por la URL pública del bucket,
-- que no pasa por RLS. Así nadie puede LISTAR el bucket entero por la API.
-- El dueño sí necesita SELECT sobre sus archivos para poder borrarlos.
drop policy if exists media_insert_merchant on storage.objects;
create policy media_insert_merchant on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and private.can_manage_media_object(name));

drop policy if exists media_select_merchant on storage.objects;
create policy media_select_merchant on storage.objects
  for select to authenticated
  using (bucket_id = 'media' and private.can_manage_media_object(name));

drop policy if exists media_delete_merchant on storage.objects;
create policy media_delete_merchant on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and private.can_manage_media_object(name));

-- Sin política de UPDATE: cada subida usa un nombre nuevo (uuid), nunca se
-- sobrescribe un archivo existente (evita cachés con imágenes viejas).
