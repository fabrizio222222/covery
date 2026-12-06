import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';
import type { Env } from './env.ts';
import { AppError } from './errors.ts';

export type Role = 'client' | 'driver' | 'merchant' | 'admin';

export interface AuthContext {
  userId: string;
  role: Role;
  /**
   * Cliente de Supabase CON LA SESIÓN DEL USUARIO: todas sus consultas pasan
   * por RLS. Es el cliente por defecto para cualquier operación de usuario.
   */
  supabase: SupabaseClient;
}

/**
 * Verifica el JWT contra Supabase Auth (no basta con decodificarlo), carga
 * el perfil desde la base y exige cuenta activa + uno de los roles pedidos.
 * Los admins además deben haber pasado MFA (aal2).
 */
export async function requireAuth(req: Request, env: Env, roles: readonly Role[]): Promise<AuthContext> {
  const header = req.headers.get('Authorization') ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  const token = match?.[1];
  if (!token) throw new AppError('UNAUTHENTICATED');

  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData.user) throw new AppError('UNAUTHENTICATED', { cause: userError });

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role, status')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profileError) throw new AppError('INTERNAL_ERROR', { cause: profileError });
  if (!profile || profile.status !== 'active') throw new AppError('FORBIDDEN');

  const role = profile.role as Role;
  if (!roles.includes(role)) throw new AppError('FORBIDDEN');
  if (role === 'admin' && tokenAal(token) !== 'aal2') throw new AppError('MFA_REQUIRED');

  return { userId: userData.user.id, role, supabase };
}

/** Lee el claim `aal` de un JWT ya verificado por getUser(). */
function tokenAal(token: string): string | undefined {
  try {
    const payload = token.split('.')[1];
    if (!payload) return undefined;
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { aal?: unknown };
    return typeof json.aal === 'string' ? json.aal : undefined;
  } catch {
    return undefined;
  }
}
