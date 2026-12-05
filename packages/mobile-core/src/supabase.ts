import { createClient, type SupportedStorage } from '@supabase/supabase-js';
import { assertNoSecretsInPublicEnv, parseEnv, publicSupabaseEnv } from '@covery/shared';

/**
 * Valida las variables públicas de la app. Cada app las lee con
 * process.env.EXPO_PUBLIC_* literal (así Expo las incluye en el bundle) y
 * las pasa acá. Si alguien pone una clave privilegiada, la app no arranca.
 */
export function readPublicEnv(raw: { SUPABASE_URL: string | undefined; SUPABASE_ANON_KEY: string | undefined }) {
  assertNoSecretsInPublicEnv(raw);
  return parseEnv(publicSupabaseEnv, raw);
}

/**
 * Cliente de Supabase para las apps móviles.
 * - Sesión en almacenamiento cifrado (ver encrypted-storage.ts).
 * - PKCE: el código del link de confirmación solo sirve en el teléfono que
 *   inició el registro (el verificador queda en su almacenamiento).
 * - detectSessionInUrl: false; los deep links se procesan a mano y validados.
 */
export function createMobileSupabase(
  env: { SUPABASE_URL: string; SUPABASE_ANON_KEY: string },
  storage: SupportedStorage,
) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: {
      storage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  });
}

export type MobileSupabase = ReturnType<typeof createMobileSupabase>;
