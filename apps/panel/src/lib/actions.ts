import 'server-only';
import { toErrorCode, userMessage } from '@covery/shared';
import { unstable_rethrow } from 'next/navigation';
import type { z } from 'zod';

export type ActionResult =
  | { status: 'idle' }
  | { status: 'ok'; message: string }
  | { status: 'error'; message: string };

/**
 * Ejecuta una Server Action con validación y manejo de errores uniforme:
 *  - valida la entrada con Zod (nunca se confía en el FormData);
 *  - traduce errores de Supabase/PostgREST a mensajes del catálogo;
 *  - registra en el servidor los errores inesperados, sin mostrarlos.
 */
export async function runAction<S extends z.ZodType>(
  schema: S,
  raw: unknown,
  fn: (input: z.infer<S>) => Promise<string>,
): Promise<ActionResult> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { status: 'error', message: userMessage({ message: 'INVALID_INPUT' }) };
  }
  try {
    return { status: 'ok', message: await fn(parsed.data) };
  } catch (err) {
    // redirect()/notFound() de Next usan excepciones internas: dejarlas pasar.
    unstable_rethrow(err);
    if (toErrorCode(err) === 'INTERNAL_ERROR') console.error('[server-action]', err);
    return { status: 'error', message: userMessage(err) };
  }
}

/** Lanza el error de Supabase si lo hay (para usar dentro de runAction). */
export function check<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw result.error;
  return result.data;
}

/** Lee un campo de texto del FormData (null si falta o no es texto). */
export function field(form: FormData, name: string): string | null {
  const v = form.get(name);
  return typeof v === 'string' ? v : null;
}

/** Lee un número del FormData; NaN si falta (Zod lo rechaza). */
export function numberField(form: FormData, name: string): number {
  const v = field(form, name);
  return v === null || v.trim() === '' ? Number.NaN : Number(v.replace(',', '.'));
}
