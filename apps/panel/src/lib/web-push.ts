import 'server-only';
import { cookies } from 'next/headers';

/**
 * Cookie httpOnly con el endpoint Web Push de este navegador. Sirve para dar
 * de baja la suscripción al cerrar sesión (la ruta /auth/signout no puede
 * leer el Service Worker). No es un secreto: el endpoint sin las claves
 * p256dh/auth no permite enviar avisos.
 */
export const WEB_PUSH_COOKIE = 'covery_wp';

export async function rememberWebPushEndpoint(endpoint: string) {
  (await cookies()).set(WEB_PUSH_COOKIE, endpoint, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
}

export async function forgetWebPushEndpoint() {
  (await cookies()).delete(WEB_PUSH_COOKIE);
}
