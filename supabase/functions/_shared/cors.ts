/**
 * CORS con lista blanca explícita (ALLOWED_ORIGINS).
 *
 * Recordatorio: CORS solo lo aplican los navegadores. No protege contra apps
 * móviles, curl ni scripts; la protección real es autenticación + RLS.
 * Su función acá es impedir que otra web use la sesión de un usuario logueado
 * en el panel.
 */
const ALLOWED_HEADERS = 'authorization, x-client-info, apikey, content-type';

export function isOriginAllowed(origin: string | null, allowed: readonly string[]): boolean {
  return origin !== null && allowed.includes(origin);
}

/** Cabeceras base de toda respuesta: CORS (si corresponde) y endurecimiento. */
export function baseHeaders(req: Request, allowed: readonly string[], methods: readonly string[]): Headers {
  const headers = new Headers({
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    Vary: 'Origin',
  });
  const origin = req.headers.get('Origin');
  if (isOriginAllowed(origin, allowed)) {
    headers.set('Access-Control-Allow-Origin', origin!);
    headers.set('Access-Control-Allow-Headers', ALLOWED_HEADERS);
    headers.set('Access-Control-Allow-Methods', [...methods, 'OPTIONS'].join(', '));
    headers.set('Access-Control-Max-Age', '600');
  }
  return headers;
}
