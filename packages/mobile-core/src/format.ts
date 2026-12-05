import type { OrderStatus, PaymentMethod, PaymentStatus } from '@covery/shared';

const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 });

export function formatMoney(value: number | string | null | undefined): string {
  const n = typeof value === 'string' ? Number(value) : value;
  return n === null || n === undefined || !Number.isFinite(n) ? '—' : money.format(n);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  CREATED: 'Enviado al comercio',
  ACCEPTED_BY_MERCHANT: 'Aceptado',
  PREPARING: 'En preparación',
  READY_FOR_PICKUP: 'Listo para retirar',
  ASSIGNED_TO_DRIVER: 'Repartidor en camino al comercio',
  PICKED_UP: 'En camino',
  DELIVERED: 'Entregado',
  CANCELLED: 'Cancelado',
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: 'Efectivo',
  TRANSFER_MP: 'Mercado Pago',
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  PENDING: 'Pendiente',
  PAID: 'Pagado',
  SETTLED: 'Liquidado',
};
