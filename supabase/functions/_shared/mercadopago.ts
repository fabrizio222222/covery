import { z } from 'zod';
import { AppError } from './errors.ts';

const API_BASE = 'https://api.mercadopago.com';
const TIMEOUT_MS = 10_000;

// -----------------------------------------------------------------------------
// Firma de webhooks
// -----------------------------------------------------------------------------

/**
 * Verifica la cabecera x-signature de una notificación de Mercado Pago.
 *
 * Mismo algoritmo que el SDK oficial (mercadopago 3.x, WebhookSignatureValidator):
 *   x-signature: "ts=<segundos>,v1=<hex>"
 *   mensaje:     "id:<data.id>;request-id:<x-request-id>;ts:<ts>;"
 *                (los pares sin valor se omiten)
 *   firma:       HMAC-SHA256(mensaje, clave secreta del webhook), en hex.
 *
 * Comparación en tiempo constante. Devuelve false ante cualquier formato inválido.
 */
export async function verifyWebhookSignature(input: {
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string | null;
  secret: string;
}): Promise<boolean> {
  const header = input.xSignature?.trim();
  if (!header) return false;

  let ts: string | undefined;
  let v1: string | undefined;
  for (const part of header.split(',')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim().toLowerCase();
    const value = part.slice(eq + 1).trim();
    if (key === 'ts') ts = value;
    else if (key === 'v1') v1 = value.toLowerCase();
  }
  if (!ts || !/^\d+$/.test(ts) || !v1 || !/^[0-9a-f]{64}$/.test(v1)) return false;

  const parts: string[] = [];
  const dataId = input.dataId?.trim();
  const requestId = input.xRequestId?.trim();
  if (dataId) parts.push(`id:${dataId}`);
  if (requestId) parts.push(`request-id:${requestId}`);
  parts.push(`ts:${ts}`);
  const manifest = `${parts.join(';')};`;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(input.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(manifest)));
  const expected = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');

  return constantTimeEqual(expected, v1);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// -----------------------------------------------------------------------------
// API: pagos
// -----------------------------------------------------------------------------

const paymentSchema = z.object({
  id: z.number().int().positive(),
  status: z.string().max(40),
  status_detail: z.string().max(100).nullish(),
  transaction_amount: z.number().nonnegative(),
  currency_id: z.string().max(3),
  live_mode: z.boolean(),
  external_reference: z.string().max(256).nullish(),
  date_approved: z.string().nullish(),
});
export type MpPayment = z.infer<typeof paymentSchema>;

/**
 * Consulta un pago con NUESTRO access token: es la fuente de verdad.
 * Devuelve null si el pago no existe (o no es de nuestra cuenta).
 */
export async function getPayment(paymentId: string, accessToken: string): Promise<MpPayment | null> {
  const res = await mpFetch(`/v1/payments/${encodeURIComponent(paymentId)}`, accessToken, { method: 'GET' });
  if (res.status === 404) return null;
  if (!res.ok) throw new AppError('PAYMENT_PROVIDER_ERROR', { cause: new Error(`MP payments ${res.status}`) });

  const parsed = paymentSchema.safeParse(await res.json());
  if (!parsed.success) {
    throw new AppError('PAYMENT_PROVIDER_ERROR', { cause: new Error('MP payment: respuesta inesperada') });
  }
  return parsed.data;
}

// -----------------------------------------------------------------------------
// API: preferencias (link de pago de Checkout Pro)
// -----------------------------------------------------------------------------

const preferenceResponseSchema = z.object({
  id: z.string(),
  init_point: z.url(),
});

export interface PreferenceInput {
  orderId: string;
  title: string;
  amount: number;
  notificationUrl: string;
  backUrl: string | undefined;
  expiresAt: Date;
}

export async function createPreference(input: PreferenceInput, accessToken: string) {
  const body = {
    items: [{ id: input.orderId, title: input.title, quantity: 1, unit_price: input.amount, currency_id: 'ARS' }],
    // Identifica el pedido al volver la notificación. Lo fija el servidor.
    external_reference: input.orderId,
    notification_url: input.notificationUrl,
    expires: true,
    expiration_date_to: input.expiresAt.toISOString(),
    // Sin medios de pago diferidos (cupones, cajeros): el pedido no puede esperar días.
    payment_methods: { excluded_payment_types: [{ id: 'ticket' }, { id: 'atm' }], installments: 1 },
    ...(input.backUrl
      ? {
          back_urls: { success: input.backUrl, pending: input.backUrl, failure: input.backUrl },
          auto_return: 'approved',
        }
      : {}),
  };

  const res = await mpFetch('/checkout/preferences', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new AppError('PAYMENT_PROVIDER_ERROR', { cause: new Error(`MP preferences ${res.status}`) });

  const parsed = preferenceResponseSchema.safeParse(await res.json());
  if (!parsed.success) {
    throw new AppError('PAYMENT_PROVIDER_ERROR', { cause: new Error('MP preference: respuesta inesperada') });
  }
  return { preferenceId: parsed.data.id, initPoint: parsed.data.init_point };
}

async function mpFetch(path: string, accessToken: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new AppError('PAYMENT_PROVIDER_ERROR', { cause: err });
  }
}
