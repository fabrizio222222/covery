# COVERY

Delivery en moto para El Bolsón y Lago Puelo. Monorepo con pnpm workspaces y Turborepo.

## Estructura

```
COVERY/
├── apps/
│   ├── panel/              Next.js: panel web con secciones /admin y /merchant
│   ├── client/             Expo: app del cliente (comercios, carrito, checkout, pedidos)
│   └── driver/             Expo: app del repartidor (conexión, ubicación, pedidos, historial)
├── packages/
│   ├── shared/             Roles, estados, catálogo de errores y esquemas Zod
│   └── mobile-core/        Común a las apps: sesión cifrada, cliente Supabase, auth, UI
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
- **Repartidores:** no usan el panel; usan la app COVERY Repartidor.

Variables de las Edge Functions: copiá `supabase/functions/.env.example` a
`supabase/functions/.env` (ignorado por git) y completalo.

### Apps móviles (Expo SDK 58)

```bash
cp apps/client/.env.example apps/client/.env.local   # y lo mismo en apps/driver
pnpm --filter @covery/client start                   # escaneá el QR con Expo Go
pnpm --filter @covery/driver start
```

- En el teléfono, `127.0.0.1` es el propio teléfono: en `EXPO_PUBLIC_SUPABASE_URL` poné la IP de tu PC en la red local.
- Solo variables públicas (URL y clave anon). La app no arranca si detecta una clave `service_role` o `sb_secret_`.
- **Sesión:** cifrada con AES-256-GCM; la clave vive en Keychain/Keystore (`expo-secure-store`) y el dato cifrado en AsyncStorage. El token se renueva solo con la app en primer plano. Cerrar sesión revoca la sesión de ese teléfono.
- **Registro:** el email de confirmación abre la app por deep link (`covery://`, `covery-driver://`) con PKCE: solo funciona en el teléfono que hizo el registro.
- **Roles:** cada app verifica el rol en `profiles` y muestra solo lo que corresponde; la seguridad real sigue en RLS y en las RPC.
- **Ubicación del repartidor:** por ahora solo en primer plano (la app abierta). La estructura para segundo plano está documentada en `apps/driver/src/lib/location/tracker.ts`; requiere development build (EAS).
- **Identificadores** `com.covery.client` / `com.covery.driver`: cambialos por los definitivos antes de publicar en las tiendas.

### Mercado Pago

Flujo: el cliente pide un link de pago (`mp-create-preference`), paga en Mercado Pago y MP avisa a `mp-webhook`. El webhook verifica la firma, **consulta el pago en la API de MP** y recién entonces la base marca el pedido como pagado (si el monto coincide exactamente). El comercio no puede aceptar pedidos de MP hasta que estén pagados.

1. En [Tus integraciones](https://www.mercadopago.com.ar/developers/panel/app), en tu aplicación:
   - **Credenciales de prueba** → copiá el Access Token a `MP_ACCESS_TOKEN`.
   - **Webhooks → Configurar notificaciones**: URL `https://<proyecto>.supabase.co/functions/v1/mp-webhook`, evento **Pagos**. Guardá y copiá la **clave secreta** a `MP_WEBHOOK_SECRET`.
2. Cargá los secretos (nunca en el repo): `supabase secrets set MP_ACCESS_TOKEN=... MP_WEBHOOK_SECRET=...`
3. Desplegá: `supabase functions deploy mp-webhook mp-create-preference` (`mp-webhook` va sin verificación de JWT, según `config.jsonc`).
4. Probá con el **simulador de notificaciones** del mismo panel: una notificación sin firma válida debe devolver 401. Después hacé un pago de prueba con un usuario de prueba de MP y verificá en el panel que el pedido pase a "pagado".

Fuera de producción solo se aceptan pagos de prueba; en `ENVIRONMENT=production`, solo pagos reales. Los pagos que requieren devolución (pedido cancelado, pago duplicado, monto distinto) aparecen en `/admin/pedidos`.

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
- [ ] Mercado Pago: credenciales y clave secreta del webhook **de producción** (`MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`) y webhook configurado con la URL de producción.
- [ ] Cargar las zonas reales (polígonos de El Bolsón y Lago Puelo) desde `/admin/zonas`.
- [ ] Crear el primer admin (ver arriba) y activar su MFA.
- [ ] Apps: en Auth → Redirect URLs dejar solo `covery://**` y `covery-driver://**` (sin `exp://**`, que es de desarrollo).
- [ ] Apps: builds con EAS usando las variables públicas de producción; identificadores y textos de permisos definitivos.
- [ ] Apps: antes de publicar, agregar borrado de cuenta desde la app (requisito de App Store y Google Play).
