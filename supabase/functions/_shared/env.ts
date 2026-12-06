import { z } from 'npm:zod@4.6.7';

const schema = z
  .object({
    ENVIRONMENT: z.enum(['development', 'staging', 'production']).default('development'),
    SUPABASE_URL: z.url(),
    SUPABASE_ANON_KEY: z.string().min(20),
    ALLOWED_ORIGINS: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      ),
    UPSTASH_REDIS_REST_URL: z.url().optional(),
    UPSTASH_REDIS_REST_TOKEN: z.string().min(10).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.ALLOWED_ORIGINS.includes('*')) {
      ctx.addIssue({ code: 'custom', path: ['ALLOWED_ORIGINS'], message: 'No se permite "*"' });
    }
    if (env.ENVIRONMENT === 'production') {
      if (env.ALLOWED_ORIGINS.some((o) => !o.startsWith('https://'))) {
        ctx.addIssue({ code: 'custom', path: ['ALLOWED_ORIGINS'], message: 'Solo https en producción' });
      }
      if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
        ctx.addIssue({ code: 'custom', path: ['UPSTASH_REDIS_REST_URL'], message: 'Rate limiting obligatorio' });
      }
    }
  });

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/**
 * Lee y valida el entorno una sola vez por instancia. Si algo falta, la
 * función falla al arrancar en vez de funcionar a medias. El error menciona
 * solo los nombres de las variables, nunca sus valores.
 */
export function getEnv(): Env {
  if (cached) return cached;
  const empty = (v: string | undefined) => (v === '' ? undefined : v);
  const result = schema.safeParse({
    ENVIRONMENT: empty(Deno.env.get('ENVIRONMENT')),
    SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
    SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY'),
    ALLOWED_ORIGINS: empty(Deno.env.get('ALLOWED_ORIGINS')),
    UPSTASH_REDIS_REST_URL: empty(Deno.env.get('UPSTASH_REDIS_REST_URL')),
    UPSTASH_REDIS_REST_TOKEN: empty(Deno.env.get('UPSTASH_REDIS_REST_TOKEN')),
  });
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => i.path.join('.')))];
    throw new Error(`Configuración inválida: ${names.join(', ')}`);
  }
  cached = result.data;
  return cached;
}

// -----------------------------------------------------------------------------
// Mercado Pago: solo lo cargan las funciones de pago.
// -----------------------------------------------------------------------------
const mpSchema = z.object({
  MP_ACCESS_TOKEN: z.string().min(20),
  MP_WEBHOOK_SECRET: z.string().min(16),
  /** URL pública de mp-webhook. Por defecto, la de este proyecto. */
  MP_NOTIFICATION_URL: z.url().optional(),
  /** Página a la que vuelve el cliente tras pagar (opcional hasta tener la app). */
  MP_BACK_URL: z.url().optional(),
});

export type MpEnv = z.infer<typeof mpSchema> & { notificationUrl: string; expectLiveMode: boolean };

let mpCached: MpEnv | undefined;

export function getMpEnv(): MpEnv {
  if (mpCached) return mpCached;
  const base = getEnv();
  const empty = (v: string | undefined) => (v === '' ? undefined : v);
  const result = mpSchema.safeParse({
    MP_ACCESS_TOKEN: Deno.env.get('MP_ACCESS_TOKEN'),
    MP_WEBHOOK_SECRET: Deno.env.get('MP_WEBHOOK_SECRET'),
    MP_NOTIFICATION_URL: empty(Deno.env.get('MP_NOTIFICATION_URL')),
    MP_BACK_URL: empty(Deno.env.get('MP_BACK_URL')),
  });
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => i.path.join('.')))];
    throw new Error(`Configuración de Mercado Pago inválida: ${names.join(', ')}`);
  }
  const notificationUrl = result.data.MP_NOTIFICATION_URL ?? `${base.SUPABASE_URL}/functions/v1/mp-webhook`;
  if (base.ENVIRONMENT === 'production' && !notificationUrl.startsWith('https://')) {
    throw new Error('Configuración de Mercado Pago inválida: MP_NOTIFICATION_URL debe ser https');
  }
  mpCached = {
    ...result.data,
    notificationUrl,
    // Solo producción acepta pagos reales; los demás entornos, solo de prueba.
    expectLiveMode: base.ENVIRONMENT === 'production',
  };
  return mpCached;
}

/**
 * Clave service_role (la inyecta Supabase en el runtime). Solo para
 * mp-webhook, que no tiene usuario. Nunca devolverla ni registrarla en logs.
 */
export function getServiceRoleKey(): string {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!key || key.length < 20) throw new Error('Configuración inválida: SUPABASE_SERVICE_ROLE_KEY');
  return key;
}
