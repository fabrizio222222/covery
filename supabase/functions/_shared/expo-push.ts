/**
 * Envío a Expo Push (https://docs.expo.dev/push-notifications/sending-notifications/).
 * Lógica pura separada del I/O para poder testearla.
 */

export interface OutboxMessage {
  outbox_id: number;
  token: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
}

export interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  sound: 'default';
  priority: 'high';
  channelId: string;
  /** Segundos: un aviso de pedido viejo ya no sirve. */
  ttl: number;
}

export type ExpoTicket =
  | { status: 'ok'; id: string }
  | { status: 'error'; message?: string; details?: { error?: string } };

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Máximo de mensajes por pedido HTTP que acepta Expo. */
export const EXPO_BATCH_SIZE = 100;
/** Canal Android creado por la app del repartidor (expo-notifications). */
export const ANDROID_CHANNEL_ID = 'pedidos';

export function toExpoMessage(m: OutboxMessage): ExpoMessage {
  return {
    to: m.token,
    title: m.title,
    body: m.body,
    data: m.data ?? {},
    sound: 'default',
    priority: 'high',
    channelId: ANDROID_CHANNEL_ID,
    ttl: 600,
  };
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export interface DispatchResult {
  /** Avisos con al menos un dispositivo que Expo aceptó. */
  sent: number[];
  /** Avisos sin ningún envío aceptado → último error (se reintentan). */
  errors: Record<string, string>;
  /** Tokens que Expo dio de baja: se borran. */
  invalidTokens: string[];
}

/**
 * Cruza los mensajes enviados con los tickets de Expo (mismo orden). Un aviso
 * cuenta como enviado si al menos uno de sus dispositivos lo aceptó.
 */
export function collectResults(
  batch: OutboxMessage[],
  tickets: (ExpoTicket | undefined)[],
  result: DispatchResult = { sent: [], errors: {}, invalidTokens: [] },
): DispatchResult {
  const ok = new Set(result.sent);
  batch.forEach((m, i) => {
    const t = tickets[i];
    if (t?.status === 'ok') {
      ok.add(m.outbox_id);
      delete result.errors[String(m.outbox_id)];
      return;
    }
    const code = t?.details?.error ?? (t ? 'UnknownError' : 'MissingTicket');
    if (code === 'DeviceNotRegistered') result.invalidTokens.push(m.token);
    if (!ok.has(m.outbox_id)) result.errors[String(m.outbox_id)] = code;
  });
  result.sent = [...ok];
  return result;
}

/** Comparación en tiempo constante para el secreto compartido. */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}
