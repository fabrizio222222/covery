# COVERY

Delivery en moto para El Bolsón y Lago Puelo. Monorepo con pnpm workspaces y Turborepo.

## Estructura

```
COVERY/
├── apps/
│   ├── panel/              Next.js: panel web con secciones /admin y /merchant
│   ├── client/             Expo: app del cliente (próximo lote)
│   └── driver/             Expo: app del repartidor (próximo lote)
├── packages/
│   └── shared/             Roles, estados, catálogo de errores y esquemas Zod
├── supabase/               Backend
│   ├── config.jsonc        Configuración de la CLI (local)
│   ├── migrations/         Esquema, privilegios, RLS y funciones RPC
│   ├── seed.sql            Datos de desarrollo (zonas aproximadas)
│   ├── functions/_shared/  Base común de Edge Functions (auth, CORS, errores, rate limit)
│   └── tests/database/     Tests pgTAP de seguridad y negocio
└── docs/                   Matriz de permisos y modelo de amenazas
```

## Requisitos

- Node 26 (`.nvmrc`) y pnpm 12 (`corepack enable` o `npx pnpm@12.26.0`)
- Docker, para levantar Supabase en local

## Puesta en marcha local

```bash
pnpm install
pnpm db:start          # Levanta Supabase local (Docker)
pnpm db:reset          # Aplica las migraciones desde cero
pnpm db:test           # Tests pgTAP de RLS y RPC
pnpm test              # Tests de packages/
pnpm typecheck
```

### Panel web

```bash
cp apps/panel/.env.example apps/panel/.env.local   # completar con lo que imprime db:start
pnpm --filter @covery/panel dev                    # http://localhost:3000
```

- **Comercios:** se registran en `/registro`, confirman su email y envían la solicitud desde `/solicitud`. Un admin la aprueba en `/admin/comercios`.
- **Admins:** al primer ingreso, el panel exige configurar la app autenticadora (TOTP).
- **Repartidores:** no usan el panel (tendrán su app).

Variables de las Edge Functions: copiá `supabase/functions/.env.example` a
`supabase/functions/.env` (ignorado por git) y completalo.

## Reglas de seguridad del proyecto

1. **Ningún secreto en el repo.** Los `.env` están en `.gitignore`. Solo se versionan los `.env.example`, sin valores reales.
2. **Lo que va en una app es público.** Panel web y apps móviles usan solo `SUPABASE_URL` y la clave `anon`. La `service_role` vive únicamente en secretos de Supabase y nunca sale del servidor.
3. **La base autoriza.** Toda tabla tiene RLS. Las escrituras sensibles (pedidos, estados, dinero y roles) solo se hacen mediante funciones RPC que verifican rol, propiedad y estado. Ocultar un botón en la interfaz no es seguridad.
4. **Denegar por defecto.** Cada tabla, columna o función nueva necesita su `GRANT` explícito en la migración y su test.
5. **Errores con código, sin detalles internos.** La base y las Edge Functions devuelven códigos del catálogo `packages/shared/src/error-codes.ts`.
6. **Nunca `user_metadata` para autorizar.** El usuario puede editarlo. El rol vive en `profiles.role`.

Detalle en [docs/permissions-matrix.md](docs/permissions-matrix.md) y [docs/threat-model.md](docs/threat-model.md).

## Cuentas y roles

- Todo registro nace como **cliente**.
- Para ser **repartidor** o **comercio**, el usuario envía una solicitud (`request_driver_account` / `request_merchant_account`) y un admin la aprueba.
- Los **admins** se crean solo a mano, por SQL, desde el SQL Editor del dashboard de Supabase:

  ```sql
  -- Reemplazar por el UUID del usuario (Authentication → Users)
  update public.profiles set role = 'admin' where id = '<uuid-del-usuario>';
  ```

  El admin debe activar MFA (TOTP) en su cuenta: sin `aal2`, la base no le otorga permisos de administración.

## Puesta en producción (checklist)

- [ ] Proyecto de Supabase separado para desarrollo y producción.
- [ ] `supabase db push` aplica las migraciones (el seed NO se aplica en producción).
- [ ] Panel: definir `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` en el hosting, y servirlo solo por HTTPS.
- [ ] Auth → URL Configuration: `site_url` y redirects con el dominio real del panel (`https://.../auth/callback`).
- [ ] Dashboard → API: exponer solo el esquema `public` (nunca `private`).
- [ ] Auth: confirmación de email, MFA TOTP, contraseña de 10+ caracteres, CAPTCHA (Turnstile) y SMTP propio.
- [ ] `supabase secrets set ENVIRONMENT=production ALLOWED_ORIGINS=https://... UPSTASH_REDIS_REST_URL=... UPSTASH_REDIS_REST_TOKEN=...`
- [ ] Cargar las zonas reales (polígonos de El Bolsón y Lago Puelo). Por ahora por SQL; la pantalla de zonas del panel está pendiente.
- [ ] Crear el primer admin (ver arriba) y activar su MFA.
