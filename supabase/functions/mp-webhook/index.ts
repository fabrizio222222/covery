/**
 * Webhook de Mercado Pago (pagos).
 *
 * Público (sin JWT: MP no lo envía), autenticado por FIRMA. Flujo:
 *   1. Verificar x-signature (HMAC-SHA256 con MP_WEBHOOK_SECRET). Si falla: 401.
 *   2. Tomar SOLO el ID del pago de la notificación.
 *   3. Consultar el pago en la API de MP con nuestro access token (fuente de verdad).
 *   4. Registrar el resultado con public.mp_record_payment (service_role), que
 *      valida monto, moneda, modo y estado del pedido, y es idempotente.
 *
 * Respuestas: 200 para todo lo procesado o ignorado a propósito (MP no
 * reintenta); 5xx solo si no pudimos consultar MP o la base (MP reintenta).
 */
import { createClient } from '@supabase/supabase-js';
import { getMpEnv, getServiceRoleKey } from '../_shared/env.ts';
import { AppError } from '../_shared/errors.ts';
import { createHandler } from '../_shared/handler.ts';
import { getPayment, verifyWebhookSignature } from '../_shared/mercadopago.ts';

Deno.serve(
  createHandler({
    methods: ['POST'],
    // Sin `roles`: función pública a propósito. La autenticidad es la firma.
    rateLimit: { name: 'mp-webhook', limit: 120, windowSec: 60 },
    handle: async ({ req, env, requestId }) => {
      const mp = getMpEnv();
      const url = new URL(req.url);
      const dataId = url.searchParams.get('data.id');
      const type = url.searchParams.get('type') ?? url.searchParams.get('topic');

      const valid = await verifyWebhookSignature({
        xSignature: req.headers.get('x-signature'),
        xRequestId: req.headers.get('x-request-id'),
        dataId,
        secret: mp.MP_WEBHOOK_SECRET,
      });
      if (!valid) throw new AppError('UNAUTHENTICATED');

      // Notificaciones firmadas pero que no nos interesan: confirmar y salir.
      if ((type && type !== 'payment') || !dataId || !/^\d{1,20}$/.test(dataId)) {
        log(requestId, 'ignored', { type });
        return { received: true };
      }

      const payment = await getPayment(dataId, mp.MP_ACCESS_TOKEN);
      if (!payment) {
        log(requestId, 'payment_not_found', { paymentId: dataId });
        return { received: true };
      }

      const admin = createClient(env.SUPABASE_URL, getServiceRoleKey(), {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: outcome, error } = await admin.rpc('mp_record_payment', {
        p_mp_payment_id: payment.id,
        p_status: payment.status,
        p_status_detail: payment.status_detail ?? null,
        p_amount: payment.transaction_amount,
        p_currency_id: payment.currency_id,
        p_live_mode: payment.live_mode,
        p_external_reference: payment.external_reference ?? null,
        p_date_approved: payment.date_approved ?? null,
        p_expect_live_mode: mp.expectLiveMode,
      });
      if (error) throw new AppError('INTERNAL_ERROR', { cause: error });

      log(requestId, 'recorded', { paymentId: payment.id, outcome });
      return { received: true };
    },
  }),
);

/** Log estructurado sin datos personales ni secretos. */
function log(requestId: string, event: string, data: Record<string, unknown>) {
  console.info(JSON.stringify({ level: 'info', fn: 'mp-webhook', requestId, event, ...data }));
}
