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
