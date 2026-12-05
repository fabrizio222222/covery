import 'server-only';
import type { NextRequest } from 'next/server';

/**
 * Redirección con Location relativo: no depende de cómo el servidor ve su
 * propio host (detrás de un proxy puede no coincidir con el del usuario).
 * Recibe solo rutas internas ya validadas (ver safeNextPath).
 */
export function redirectTo(path: string, status: 303 | 307 = 307): Response {
  return new Response(null, { status, headers: { Location: path, 'Cache-Control': 'no-store' } });
}

/**
 * true si la solicitud viene de este mismo sitio. Compara la cabecera Origin
 * con Host (un sitio ajeno no puede falsear ninguna de las dos desde el
 * navegador de la víctima). Sin Origin (navegadores antiguos) se rechaza.
 */
export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
