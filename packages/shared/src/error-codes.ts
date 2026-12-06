/**
 * Códigos de error estables que devuelven la base (private.fail) y las Edge
 * Functions. Las apps muestran SIEMPRE el mensaje de este catálogo, nunca el
 * texto crudo del servidor.
 *
 * Un test (error-codes.test.ts) verifica que todo código usado en las
 * migraciones SQL esté en este catálogo.
 */
export const ERROR_MESSAGES = {
  // Sesión y permisos
  UNAUTHENTICATED: 'Tenés que iniciar sesión para continuar.',
  FORBIDDEN: 'No tenés permiso para realizar esta acción.',
  MFA_REQUIRED: 'Esta acción requiere verificación en dos pasos.',
  NOT_FOUND: 'No encontramos lo que buscás.',

  // Entrada
  INVALID_INPUT: 'Revisá los datos ingresados.',
  PAYLOAD_TOO_LARGE: 'La solicitud es demasiado grande.',
  METHOD_NOT_ALLOWED: 'Operación no permitida.',
  INVALID_FILE_TYPE: 'La imagen tiene que ser JPG, PNG o WebP.',
  FILE_TOO_LARGE: 'La imagen pesa demasiado (máximo 2 MB).',

  // Pedidos
  INVALID_ORDER_STATE: 'El pedido ya cambió de estado. Actualizá la pantalla.',
  TOO_MANY_ACTIVE_ORDERS: 'Tenés demasiados pedidos en curso. Esperá a que se completen.',
  MERCHANT_UNAVAILABLE: 'El comercio no está recibiendo pedidos en este momento.',
  OUT_OF_COVERAGE: 'La dirección está fuera de nuestra zona de cobertura.',
  PRODUCT_UNAVAILABLE: 'Alguno de los productos ya no está disponible.',
  BELOW_MINIMUM_ORDER: 'El pedido no alcanza el mínimo para envíos entre localidades.',
  ORDER_NOT_AVAILABLE: 'Este pedido ya no está disponible.',
  ORDER_NOT_PAYABLE: 'Este pedido no admite pago con Mercado Pago o ya fue pagado.',
  PAYMENT_PENDING: 'El cliente todavía no completó el pago con Mercado Pago.',
  PAYMENT_PROVIDER_ERROR: 'Mercado Pago no respondió. Probá de nuevo en unos minutos.',

  // Zonas
  ZONE_OVERLAP: 'La zona se superpone con otra zona activa.',
  ZONE_CODE_TAKEN: 'Ya existe una zona con ese código.',
  ZONE_EXCLUDES_MERCHANTS: 'El nuevo límite deja comercios de la zona afuera. Revisá el polígono.',

  // Cuentas
  ALREADY_REQUESTED: 'Ya tenés una solicitud registrada.',
  USERNAME_TAKEN: 'Ese nombre de usuario ya está en uso.',
  ROLE_CONFLICT: 'La cuenta ya tiene otro rol asignado.',

  // Repartidores
  DRIVER_NOT_APPROVED: 'Tu cuenta de repartidor todavía no está aprobada.',
  DRIVER_OFFLINE: 'Tenés que estar conectado para ver y tomar pedidos.',
  DRIVER_BUSY: 'Ya tenés un pedido en curso.',
  CASH_LIMIT_EXCEEDED: 'Superaste tu límite de efectivo. Rendí el efectivo para seguir.',
  DELIVERY_CODE_REQUIRED: 'Validá el código de entrega del cliente antes de marcar el pedido como entregado.',
  TOO_MANY_ATTEMPTS: 'Demasiados códigos incorrectos. Llamá al cliente o a soporte para continuar.',

  // Infraestructura
  RATE_LIMITED: 'Demasiados intentos. Probá de nuevo en unos minutos.',
  INTERNAL_ERROR: 'Ocurrió un error inesperado. Probá de nuevo.',
} as const;

export type ErrorCode = keyof typeof ERROR_MESSAGES;

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_MESSAGES, value);
}

/**
 * Normaliza un error de Supabase/PostgREST o de una Edge Function a un código
 * conocido. Cualquier cosa no reconocida se vuelve INTERNAL_ERROR, para no
 * mostrar al usuario mensajes internos (nombres de tablas, SQL, etc.).
 */
export function toErrorCode(error: unknown): ErrorCode {
  if (error && typeof error === 'object') {
    const e = error as { message?: unknown; code?: unknown; error?: { code?: unknown } };
    if (isErrorCode(e.error?.code)) return e.error.code;
    if (isErrorCode(e.message)) return e.message;
    if (e.code === '42501') return 'FORBIDDEN';
    if (e.code === 'PGRST301' || e.code === 'PGRST302') return 'UNAUTHENTICATED';
  }
  return 'INTERNAL_ERROR';
}

export function userMessage(error: unknown): string {
  return ERROR_MESSAGES[toErrorCode(error)];
}
