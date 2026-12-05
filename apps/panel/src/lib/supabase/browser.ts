import { createBrowserClient } from '@supabase/ssr';
import { publicEnv } from '../env';

/**
 * Cliente para el navegador. Se usa solo para autenticación (login, registro,
 * MFA): así Supabase Auth ve la IP real del usuario y sus límites por IP y el
 * CAPTCHA funcionan. Las operaciones de negocio van por Server Actions.
 */
export function createClient() {
  const { url, anonKey } = publicEnv();
  return createBrowserClient(url, anonKey);
}
