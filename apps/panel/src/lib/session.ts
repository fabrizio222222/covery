import 'server-only';
import type { Role } from '@covery/shared';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { createClient } from './supabase/server';

export interface Session {
  userId: string;
  email: string | undefined;
  fullName: string;
  role: Role;
  /** Nivel de autenticación de la sesión actual: aal1 (contraseña) o aal2 (MFA). */
  aal: 'aal1' | 'aal2';
  /** true si el usuario tiene MFA configurado y esta sesión todavía no lo verificó. */
  mfaPending: boolean;
}

/**
 * Sesión del usuario para la solicitud actual (memorizada por solicitud).
 * Devuelve null si no hay sesión válida o la cuenta está suspendida.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const supabase = await createClient();

  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return null;

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name, role, status')
    .eq('id', user.id)
    .maybeSingle<{ full_name: string; role: Role; status: string }>();
  if (!profile || profile.status !== 'active') return null;

  const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const aal = aalData?.currentLevel === 'aal2' ? 'aal2' : 'aal1';

  return {
    userId: user.id,
    email: user.email,
    fullName: profile.full_name,
    role: profile.role,
    aal,
    mfaPending: aalData?.nextLevel === 'aal2' && aal !== 'aal2',
  };
});

/** Página de inicio que corresponde a cada rol dentro del panel. */
export function homeFor(session: Session): string {
  if (session.mfaPending) return '/mfa';
  switch (session.role) {
    case 'admin':
      return session.aal === 'aal2' ? '/admin' : '/mfa';
    case 'merchant':
      return '/merchant';
    case 'client':
      return '/solicitud';
    default:
      return '/sin-acceso';
  }
}

/**
 * Exige sesión y uno de los roles indicados; si no, redirige.
 * Los admins además deben haber verificado MFA en esta sesión.
 *
 * Usar en cada layout protegido Y al inicio de cada Server Action
 * (las acciones son endpoints públicos: no heredan la protección del layout).
 */
export async function requireRole(roles: readonly Role[]): Promise<Session> {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.mfaPending) redirect('/mfa');
  if (!roles.includes(session.role)) redirect('/sin-acceso');
  if (session.role === 'admin' && session.aal !== 'aal2') redirect('/mfa');
  return session;
}
