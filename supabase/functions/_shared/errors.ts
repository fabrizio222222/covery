/**
 * Errores de las Edge Functions.
 *
 * Al cliente solo le llega { error: { code, requestId, fields? } }. El `code`
 * pertenece al catálogo de packages/shared/src/error-codes.ts (un test lo
 * verifica) y la app lo traduce a un mensaje. Stack traces, SQL y mensajes
 * internos van solo a los logs, enlazados por requestId.
 */
export type ErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'MFA_REQUIRED'
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'PAYLOAD_TOO_LARGE'
  | 'METHOD_NOT_ALLOWED'
  | 'RATE_LIMITED'
  | 'ORDER_NOT_PAYABLE'
  | 'USERNAME_TAKEN'
  | 'PAYMENT_PROVIDER_ERROR'
  | 'INTERNAL_ERROR';

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  MFA_REQUIRED: 403,
  NOT_FOUND: 404,
  INVALID_INPUT: 400,
  PAYLOAD_TOO_LARGE: 413,
  METHOD_NOT_ALLOWED: 405,
  RATE_LIMITED: 429,
  ORDER_NOT_PAYABLE: 409,
  USERNAME_TAKEN: 409,
  PAYMENT_PROVIDER_ERROR: 502,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  /** Nombres de campos inválidos (nunca valores). */
  readonly fields: string[] | undefined;

  constructor(code: ErrorCode, options?: { fields?: string[]; cause?: unknown }) {
    super(code, { cause: options?.cause });
    this.code = code;
    this.status = STATUS[code];
    this.fields = options?.fields;
  }
}

/**
 * Traduce un error de la base (código estable lanzado por private.fail) a
 * AppError. Cualquier otro error se vuelve INTERNAL_ERROR, sin detalles.
 */
export function fromDbError(error: unknown): AppError {
  const message = (error as { message?: unknown } | null)?.message;
  if (typeof message === 'string' && Object.hasOwn(STATUS, message)) return new AppError(message as ErrorCode, { cause: error });
  return new AppError('INTERNAL_ERROR', { cause: error });
}

export function errorResponse(err: unknown, requestId: string, headers: Headers): Response {
  const appError = err instanceof AppError ? err : new AppError('INTERNAL_ERROR', { cause: err });

  // Log interno: completo para 5xx, resumido para errores esperados.
  if (appError.status >= 500) {
    console.error(JSON.stringify({ level: 'error', requestId, code: appError.code, cause: describe(appError.cause) }));
  } else {
    console.warn(JSON.stringify({ level: 'warn', requestId, code: appError.code }));
  }

  if (appError.code === 'RATE_LIMITED') headers.set('Retry-After', '60');
  headers.set('Content-Type', 'application/json; charset=utf-8');

  return new Response(
    JSON.stringify({
      error: {
        code: appError.code,
        requestId,
        ...(appError.fields ? { fields: appError.fields } : {}),
      },
    }),
    { status: appError.status, headers },
  );
}

function describe(cause: unknown): unknown {
  if (cause instanceof Error) return { name: cause.name, message: cause.message, stack: cause.stack };
  return cause;
}
