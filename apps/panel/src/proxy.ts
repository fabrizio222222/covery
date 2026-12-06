import { createServerClient } from '@supabase/ssr';
import { type NextRequest, NextResponse } from 'next/server';
import { publicEnv } from './lib/env';

/** Rutas que requieren sesión. El rol se verifica después, en cada layout y en la base. */
const PROTECTED_PREFIXES = ['/admin', '/merchant', '/solicitud', '/mfa'];

/**
 * Se ejecuta antes de cada página:
 *  1. Genera la Content-Security-Policy con un nonce nuevo por solicitud.
 *  2. Refresca la sesión de Supabase (y reescribe sus cookies).
 *  3. Redirige a /login las rutas protegidas sin sesión.
 *
 * Es un filtro rápido, no la autorización: los layouts verifican rol y MFA,
 * y la base aplica RLS en cada consulta.
 */
export async function proxy(request: NextRequest) {
  const { url, anonKey } = publicEnv();
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = buildCsp(nonce, url);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  let response = NextResponse.next({ request: { headers: requestHeaders } });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        requestHeaders.set('cookie', request.headers.get('cookie') ?? '');
        response = NextResponse.next({ request: { headers: requestHeaders } });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
      },
    },
  });

  // getUser() valida el token contra Supabase Auth (no solo lo decodifica).
  let userId: string | null = null;
  try {
    const { data } = await supabase.auth.getUser();
    userId = data.user?.id ?? null;
  } catch {
    userId = null; // Auth no disponible: tratar como sin sesión.
  }

  const path = request.nextUrl.pathname;
  if (!userId && PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.search = '';
    loginUrl.searchParams.set('next', path);
    const redirect = NextResponse.redirect(loginUrl);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    redirect.headers.set('Content-Security-Policy', csp);
    return redirect;
  }

  response.headers.set('Content-Security-Policy', csp);
  return response;
}

function buildCsp(nonce: string, supabaseUrl: string): string {
  const isDev = process.env.NODE_ENV === 'development';
  const supabase = new URL(supabaseUrl).origin;
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    // Imágenes públicas del bucket `media` de Supabase Storage.
    `img-src 'self' blob: data: ${supabase}`,
    `font-src 'self'`,
    `connect-src 'self' ${supabase}`,
    // Service Worker de avisos (public/sw.js) y manifest del panel.
    `worker-src 'self'`,
    `manifest-src 'self'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export const config = {
  matcher: [
    {
      // sw.js queda afuera: es un archivo estático con sus propias cabeceras (next.config.ts).
      source: '/((?!_next/static|_next/image|favicon.ico|sw.js).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
