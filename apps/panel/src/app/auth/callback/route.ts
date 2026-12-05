import type { NextRequest } from 'next/server';
import { safeNextPath } from '@/lib/format';
import { redirectTo } from '@/lib/http';
import { createClient } from '@/lib/supabase/server';

/** Destino de los enlaces de confirmación de email (flujo PKCE). */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  // Solo rutas internas: evita redirecciones abiertas.
  const next = safeNextPath(request.nextUrl.searchParams.get('next'));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return redirectTo(next);
  }
  return redirectTo('/login?error=link');
}
