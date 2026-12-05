import type { Role } from './roles.ts';

/** Estados del pedido. Espejo del CHECK de public.orders.status. */
export const ORDER_STATUSES = [
  'CREATED',
  'ACCEPTED_BY_MERCHANT',
  'PREPARING',
  'READY_FOR_PICKUP',
  'ASSIGNED_TO_DRIVER',
  'PICKED_UP',
  'DELIVERED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ['CASH', 'TRANSFER_MP'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['PENDING', 'PAID', 'SETTLED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const TERMINAL_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set(['DELIVERED', 'CANCELLED']);

/** Estados en los que el cliente puede ver la ubicación del repartidor. */
export const TRACKABLE_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'ASSIGNED_TO_DRIVER',
  'PICKED_UP',
]);

interface Transition {
  from: OrderStatus;
  to: OrderStatus;
  by: Role;
  /** Función RPC que ejecuta la transición. */
  rpc: string;
}

/**
 * Máquina de estados. Es la misma que aplican las funciones RPC de
 * supabase/migrations/20261205000003_business_rpcs.sql; aquí solo se usa
 * para decidir qué botones mostrar.
 */
export const ORDER_TRANSITIONS: readonly Transition[] = [
  { from: 'CREATED', to: 'ACCEPTED_BY_MERCHANT', by: 'merchant', rpc: 'merchant_accept_order' },
  { from: 'CREATED', to: 'CANCELLED', by: 'merchant', rpc: 'merchant_reject_order' },
  { from: 'CREATED', to: 'CANCELLED', by: 'client', rpc: 'client_cancel_order' },
  { from: 'ACCEPTED_BY_MERCHANT', to: 'PREPARING', by: 'merchant', rpc: 'merchant_start_preparing' },
  { from: 'PREPARING', to: 'READY_FOR_PICKUP', by: 'merchant', rpc: 'merchant_mark_ready' },
  { from: 'READY_FOR_PICKUP', to: 'ASSIGNED_TO_DRIVER', by: 'driver', rpc: 'driver_claim_order' },
  { from: 'ASSIGNED_TO_DRIVER', to: 'PICKED_UP', by: 'driver', rpc: 'driver_mark_picked_up' },
  { from: 'PICKED_UP', to: 'DELIVERED', by: 'driver', rpc: 'driver_mark_delivered' },
];

export function availableTransitions(status: OrderStatus, role: Role): readonly Transition[] {
  if (role === 'admin') {
    return TERMINAL_ORDER_STATUSES.has(status)
      ? []
      : [{ from: status, to: 'CANCELLED', by: 'admin', rpc: 'admin_cancel_order' }];
  }
  return ORDER_TRANSITIONS.filter((t) => t.from === status && t.by === role);
}
