/**
 * push-dispatch: envía los avisos de pedidos encolados en la base.
 *   · channel 'expo' → Expo Push (app del repartidor);
 *   · channel 'web'  → Web Push del navegador (panel del comercio), cifrado
 *     RFC 8291 y firmado con VAPID (RFC 8292).
 *
 * La llama la base de datos (pg_net, desde private.push_kick) cada vez que se
 * encola un aviso. No tiene usuario: se autentica con el secreto compartido
 * x-push-secret (PUSH_DISPATCH_SECRET aquí, covery_push_dispatch_secret en
 * Vault). Usa service_role solo para push_claim_batch / push_finish.
 */
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getServiceRoleKey } from '../_shared/env.ts';
import { AppError } from '../_shared/errors.ts';
import {
  chunk,
  collectResults,
  EXPO_BATCH_SIZE,
  EXPO_PUSH_URL,
  type DispatchResult,
  type ExpoTicket,
  type OutboxMessage,
  safeEqual,
  toExpoMessage,
} from '../_shared/expo-push.ts';
import { createHandler } from '../_shared/handler.ts';
import { sendWebPush, type VapidKeys } from '../_shared/web-push.ts';

const pushEnv = z.object({
  PUSH_DISPATCH_SECRET: z.string().min(32),
  /** Opcional: "Enhanced push security" de Expo (token de acceso de la cuenta). */
  EXPO_ACCESS_TOKEN: z.string().min(20).optional(),
  /** Web Push (panel de comercios). Si faltan, los avisos web quedan con error. */
  VAPID_PUBLIC_KEY: z.string().regex(/^[A-Za-z0-9_-]{86,88}$/).optional(),
  VAPID_PRIVATE_KEY: z.string().regex(/^[A-Za-z0-9_-]{42,44}$/).optional(),
  VAPID_SUBJECT: z.string().regex(/^(mailto:|https:\/\/)/).optional(),
});

const ticketsSchema = z.object({ data: z.array(z.unknown()) });

interface ClaimedRow {
  outbox_id: number;
  channel: 'expo' | 'web';
  target: string;
  p256dh: string | null;
  auth: string | null;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
}

Deno.serve(
  createHandler({
    methods: ['POST'],
    // Sin `roles`: la autenticidad es el secreto compartido.
    rateLimit: { name: 'push-dispatch', limit: 600, windowSec: 60 },
    handle: async ({ req, env, requestId }) => {
      const empty = (v: string | undefined) => (v ? v : undefined);
      const parsed = pushEnv.safeParse({
        PUSH_DISPATCH_SECRET: Deno.env.get('PUSH_DISPATCH_SECRET'),
        EXPO_ACCESS_TOKEN: empty(Deno.env.get('EXPO_ACCESS_TOKEN')),
        VAPID_PUBLIC_KEY: empty(Deno.env.get('VAPID_PUBLIC_KEY')),
        VAPID_PRIVATE_KEY: empty(Deno.env.get('VAPID_PRIVATE_KEY')),
        VAPID_SUBJECT: empty(Deno.env.get('VAPID_SUBJECT')),
      });
      if (!parsed.success) {
        const names = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))];
        throw new Error(`Configuración inválida: ${names.join(', ')}`);
      }
      const cfg = parsed.data;

      if (!safeEqual(req.headers.get('x-push-secret') ?? '', cfg.PUSH_DISPATCH_SECRET)) {
        throw new AppError('UNAUTHENTICATED');
      }

      const admin = createClient(env.SUPABASE_URL, getServiceRoleKey(), {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const { data, error } = await admin.rpc('push_claim_batch', { p_limit: 200 });
      if (error) throw new Error(`push_claim_batch: ${error.message}`);
      const rows = (data ?? []) as ClaimedRow[];
      if (rows.length === 0) return { sent: 0 };

      let result: DispatchResult = { sent: [], errors: {}, invalidTokens: [] };
      const invalidEndpoints: string[] = [];

      // --- Expo (repartidores) ---------------------------------------------
      const expo: OutboxMessage[] = rows
        .filter((r) => r.channel === 'expo')
        .map((r) => ({ outbox_id: r.outbox_id, token: r.target, title: r.title, body: r.body, data: r.data ?? {} }));
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
      };
      if (cfg.EXPO_ACCESS_TOKEN) headers.Authorization = `Bearer ${cfg.EXPO_ACCESS_TOKEN}`;

      for (const batch of chunk(expo, EXPO_BATCH_SIZE)) {
        let tickets: (ExpoTicket | undefined)[] = [];
        try {
          const res = await fetch(EXPO_PUSH_URL, {
            method: 'POST',
            headers,
            body: JSON.stringify(batch.map(toExpoMessage)),
            signal: AbortSignal.timeout(10_000),
          });
          if (res.ok) {
            const body = ticketsSchema.safeParse(await res.json());
            if (body.success) tickets = body.data.data as ExpoTicket[];
          } else {
            tickets = batch.map(() => ({ status: 'error', details: { error: `HTTP_${res.status}` } }) as ExpoTicket);
          }
        } catch {
          tickets = batch.map(() => ({ status: 'error', details: { error: 'NetworkError' } }) as ExpoTicket);
        }
        result = collectResults(batch, tickets, result);
      }

      // --- Web Push (panel de comercios) --------------------------------------
      const web = rows.filter((r) => r.channel === 'web');
      if (web.length > 0) {
        const vapid: VapidKeys | null =
          cfg.VAPID_PUBLIC_KEY && cfg.VAPID_PRIVATE_KEY && cfg.VAPID_SUBJECT
            ? { publicKey: cfg.VAPID_PUBLIC_KEY, privateKey: cfg.VAPID_PRIVATE_KEY, subject: cfg.VAPID_SUBJECT }
            : null;
        const sent = new Set(result.sent);
        const outcomes = await Promise.all(
          web.map(async (r) => {
            if (!vapid) return { r, outcome: { ok: false as const, gone: false, error: 'VAPID_NOT_CONFIGURED' } };
            const d = r.data ?? {};
            const outcome = await sendWebPush(
              {
                endpoint: r.target,
                p256dh: r.p256dh ?? '',
                auth: r.auth ?? '',
                // Lo que recibe el Service Worker del panel (public/sw.js).
                payload: {
                  title: r.title,
                  body: r.body,
                  url: typeof d.url === 'string' ? d.url : '/merchant',
                  tag: typeof d.orderId === 'string' ? `order-${d.orderId}` : undefined,
                },
              },
              vapid,
            );
            return { r, outcome };
          }),
        );
        for (const { r, outcome } of outcomes) {
          const id = r.outbox_id;
          if (outcome.ok) {
            sent.add(id);
            delete result.errors[String(id)];
          } else {
            if (outcome.gone) invalidEndpoints.push(r.target);
            if (!sent.has(id)) result.errors[String(id)] = outcome.error;
          }
        }
        result.sent = [...sent];
      }

      const finish = await admin.rpc('push_finish', {
        p_sent: result.sent,
        p_errors: result.errors,
        p_invalid_tokens: result.invalidTokens,
        p_invalid_endpoints: invalidEndpoints,
      });
      if (finish.error) throw new Error(`push_finish: ${finish.error.message}`);

      // Solo conteos en los logs: nunca tokens, endpoints ni contenido.
      console.log(
        JSON.stringify({
          requestId,
          fn: 'push-dispatch',
          expo: expo.length,
          web: web.length,
          sent: result.sent.length,
          failed: Object.keys(result.errors).length,
          invalidTokens: result.invalidTokens.length,
          invalidEndpoints: invalidEndpoints.length,
        }),
      );
      return { sent: result.sent.length, failed: Object.keys(result.errors).length };
    },
  }),
);
