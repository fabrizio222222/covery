const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });
const dateTime = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Argentina/Buenos_Aires',
});

export function formatMoney(value: number | string | null | undefined): string {
  return money.format(Number(value ?? 0));
}

export function formatDateTime(value: string | null | undefined): string {
  return value ? dateTime.format(new Date(value)) : '—';
}

export const ORDER_STATUS_LABEL: Record<string, string> = {
  CREATED: 'Nuevo',
  ACCEPTED_BY_MERCHANT: 'Aceptado',
  PREPARING: 'En preparación',
  READY_FOR_PICKUP: 'Listo para retirar',
  ASSIGNED_TO_DRIVER: 'Repartidor asignado',
  PICKED_UP: 'En camino',
  DELIVERED: 'Entregado',
  CANCELLED: 'Cancelado',
};

export const APPROVAL_LABEL: Record<string, string> = {
  pending: 'Pendiente',
  approved: 'Aprobado',
  suspended: 'Suspendido',
};

export const PAYMENT_LABEL: Record<string, string> = {
  CASH: 'Efectivo',
  TRANSFER_MP: 'Mercado Pago',
};

/**
 * Valida el parámetro `next` de un redirect: solo rutas internas.
 * Evita redirecciones abiertas (`?next=https://sitio-malicioso`).
 */
export function safeNextPath(next: string | null | undefined, fallback = '/'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  return next;
}
