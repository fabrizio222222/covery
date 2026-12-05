import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { publicEnv } from '../env';

/**
 * Cliente de Supabase con la sesión del usuario (desde cookies). Todas sus
 * consultas pasan por RLS. Crear uno nuevo por solicitud; nunca compartirlo.
 *
 * Este panel NO usa la clave service_role: cualquier operación privilegiada
 * debe ser una función RPC que valide permisos en la base.
 */
export async function createClient() {
  const { url, anonKey } = publicEnv();
  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Desde un Server Component no se pueden escribir cookies. No pasa nada:
          // src/proxy.ts refresca la sesión en cada solicitud.
        }
      },
    },
  });
}
