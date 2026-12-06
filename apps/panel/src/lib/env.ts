import { assertNoSecretsInPublicEnv, parseEnv, publicSupabaseEnv } from '@covery/shared';

let cached: { url: string; anonKey: string } | undefined;

/**
 * Variables públicas validadas. Se leen de forma perezosa (al primer uso) y
 * con referencias literales a process.env.NEXT_PUBLIC_*, que es lo que Next
 * reemplaza al compilar el código del navegador.
 */
export function publicEnv(): { url: string; anonKey: string } {
  if (cached) return cached;
  const raw = {
    SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
  assertNoSecretsInPublicEnv(raw);
  const env = parseEnv(publicSupabaseEnv, raw);
  cached = { url: env.SUPABASE_URL, anonKey: env.SUPABASE_ANON_KEY };
  return cached;
}

/**
 * Clave pública VAPID para Web Push (avisos de pedidos del comercio). Es
 * pública por diseño: el navegador la necesita para suscribirse. La privada
 * vive solo en la Edge Function push-dispatch (VAPID_PRIVATE_KEY).
 * Devuelve null si no está configurada (el botón de avisos lo explica).
 */
export function webPushPublicKey(): string | null {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  return key && /^[A-Za-z0-9_-]{86,88}$/.test(key) ? key : null;
}
