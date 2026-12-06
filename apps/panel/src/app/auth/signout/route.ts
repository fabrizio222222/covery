import type { NextRequest } from 'next/server';
import { isSameOrigin, redirectTo } from '@/lib/http';
import { createClient } from '@/lib/supabase/server';
import { WEB_PUSH_COOKIE } from '@/lib/web-push';

/** Cierre de sesión. Solo POST y solo desde el propio sitio (anti-CSRF). */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 });
  const supabase = await createClient();
  // Este navegador deja de recibir avisos de pedidos de esta cuenta. Se hace
  // antes de cerrar la sesión (la RPC solo borra suscripciones propias).
  const endpoint = request.cookies.get(WEB_PUSH_COOKIE)?.value;
  if (endpoint) {
    await supabase.rpc('unregister_web_push', { p_endpoint: endpoint }).then(
      () => undefined,
      () => undefined,
    );
  }
  await supabase.auth.signOut();
  const response = redirectTo('/login', 303);
  if (endpoint) response.headers.append('Set-Cookie', `${WEB_PUSH_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
  return response;
}
