import { z } from 'zod';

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
