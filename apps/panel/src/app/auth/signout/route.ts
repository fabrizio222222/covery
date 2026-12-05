import type { NextRequest } from 'next/server';
import { isSameOrigin, redirectTo } from '@/lib/http';
import { createClient } from '@/lib/supabase/server';

/** Cierre de sesión. Solo POST y solo desde el propio sitio (anti-CSRF). */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 });
  const supabase = await createClient();
  await supabase.auth.signOut();
  return redirectTo('/login', 303);
}
