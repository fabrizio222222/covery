import { z } from 'zod';
import { PAYMENT_METHODS } from '../order-status.ts';
import { geoPoint, reason, uuid, visualReference } from './common.ts';

export const orderItemInput = z.object({
  productId: uuid,
  quantity: z.number().int().min(1).max(100),
});

/**
 * Datos que el cliente envía para crear un pedido. Fijate que NO incluye
 * precios, envío ni total: los calcula la base en create_order().
 */
export const createOrderInput = z.object({
  merchantId: uuid,
  items: z
    .array(orderItemInput)
    .min(1)
    .max(50)
    .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, {
      message: 'Hay productos repetidos',
    }),
  delivery: geoPoint,
  visualReference,
  paymentMethod: z.enum(PAYMENT_METHODS),
  /** UUID generado por la app por cada intento de compra (idempotencia). */
  clientRequestId: uuid,
});
export type CreateOrderInput = z.infer<typeof createOrderInput>;

/** Traduce el input validado a los parámetros de la RPC public.create_order. */
export function toCreateOrderRpcArgs(input: CreateOrderInput) {
  return {
    p_merchant_id: input.merchantId,
    p_items: input.items.map((i) => ({ product_id: i.productId, quantity: i.quantity })),
    p_delivery_lat: input.delivery.lat,
    p_delivery_lng: input.delivery.lng,
    p_visual_reference: input.visualReference,
    p_payment_method: input.paymentMethod,
    p_client_request_id: input.clientRequestId,
  } as const;
}

export const orderIdInput = z.object({ orderId: uuid });

export const cancelOrderInput = z.object({
  orderId: uuid,
  reason: reason.optional(),
});

export const rejectOrderInput = z.object({
  orderId: uuid,
  reason,
});

export const markDeliveredInput = z.object({
  orderId: uuid,
  /** Hora real de entrega si el repartidor estaba sin conexión (ISO 8601). */
  offlineRecordedAt: z.iso.datetime({ offset: true }).optional(),
});
