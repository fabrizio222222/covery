/**
 * Genera el link de pago (Checkout Pro) de un pedido con Mercado Pago.
 *
 * Solo el cliente dueño del pedido, solo pedidos TRANSFER_MP en estado
 * CREATED y sin pagar. El monto sale de la base (get_order_for_payment);
 * el cuerpo de la solicitud solo aporta el ID del pedido.
 */
import { z } from 'zod';
import { getMpEnv } from '../_shared/env.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { createHandler } from '../_shared/handler.ts';
import { createPreference } from '../_shared/mercadopago.ts';
import { readJson } from '../_shared/validation.ts';

const bodySchema = z.object({ orderId: z.uuid() });

/** El link vence a los 30 minutos: un pedido de comida no puede esperar más. */
const LINK_TTL_MS = 30 * 60 * 1000;

Deno.serve(
  createHandler({
    methods: ['POST'],
    roles: ['client'],
    rateLimit: { name: 'mp-create-preference', limit: 10, windowSec: 60 },
    handle: async ({ req, auth }) => {
      if (!auth) throw new AppError('UNAUTHENTICATED');
      const mp = getMpEnv();
      const { orderId } = await readJson(req, bodySchema);

      // Con la sesión del usuario: la base verifica propiedad y estado.
      const { data, error } = await auth.supabase.rpc('get_order_for_payment', { p_order_id: orderId });
      if (error) throw fromDbError(error);
      const order = (data as Array<{ order_id: string; total_amount: number; merchant_name: string }> | null)?.[0];
      if (!order) throw new AppError('NOT_FOUND');

      const preference = await createPreference(
        {
          orderId: order.order_id,
          title: `Pedido COVERY · ${order.merchant_name}`.slice(0, 120),
          amount: Number(order.total_amount),
          notificationUrl: mp.notificationUrl,
          backUrl: mp.MP_BACK_URL,
          expiresAt: new Date(Date.now() + LINK_TTL_MS),
        },
        mp.MP_ACCESS_TOKEN,
      );

      return { initPoint: preference.initPoint };
    },
  }),
);
