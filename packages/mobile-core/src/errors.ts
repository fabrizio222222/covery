import { ERROR_MESSAGES, isErrorCode, toErrorCode, type ErrorCode } from '@covery/shared';

/**
 * Código de error de una llamada a Edge Function. supabase-js devuelve
 * FunctionsHttpError con la respuesta en `context`; nuestro cuerpo de error
 * es { error: { code } }. Nunca se muestra el texto crudo.
 */
export async function functionErrorCode(error: unknown): Promise<ErrorCode> {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const body = (await context.clone().json()) as { error?: { code?: unknown } };
      if (isErrorCode(body.error?.code)) return body.error.code;
    } catch {
      // cuerpo no JSON: se cae al caso general
    }
  }
  return toErrorCode(error);
}

/** Mensaje para el usuario. Errores de red se reconocen aparte. */
export function friendlyMessage(error: unknown): string {
  const message = (error as { message?: unknown } | null)?.message;
  if (typeof message === 'string' && /network request failed|failed to fetch/i.test(message)) {
    return 'Sin conexión. Revisá tu internet y probá de nuevo.';
  }
  return ERROR_MESSAGES[toErrorCode(error)];
}
