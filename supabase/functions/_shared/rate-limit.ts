import type { Env } from './env.ts';
import { AppError } from './errors.ts';

export interface RateLimitRule {
  /** Nombre del límite (p. ej. "quote"); separa contadores entre funciones. */
  name: string;
  /** Máximo de solicitudes por ventana. */
  limit: number;
  /** Duración de la ventana en segundos. */
  windowSec: number;
}

const memory = new Map<string, { count: number; resetAt: number }>();

/**
 * Ventana fija por clave (usuario o IP). En producción usa Upstash Redis
 * (compartido entre instancias). En desarrollo, sin Upstash configurado, usa
 * memoria local (solo de referencia: cada instancia tiene su propio contador).
 */
export async function enforceRateLimit(env: Env, rule: RateLimitRule, key: string): Promise<void> {
  const bucket = Math.floor(Date.now() / 1000 / rule.windowSec);
  const redisKey = `rl:${rule.name}:${key}:${bucket}`;

  const count =
    env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
      ? await incrementRedis(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN, redisKey, rule.windowSec)
      : incrementMemory(redisKey, rule.windowSec);

  if (count > rule.limit) throw new AppError('RATE_LIMITED');
}

async function incrementRedis(url: string, token: string, key: string, windowSec: number): Promise<number> {
  const res = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([
      ['INCR', key],
      ['EXPIRE', key, String(windowSec), 'NX'],
    ]),
  });
  if (!res.ok) {
    // Falla cerrada: si no podemos contar, no dejamos pasar.
    throw new AppError('INTERNAL_ERROR', { cause: new Error(`rate limit backend ${res.status}`) });
  }
  const data = (await res.json()) as Array<{ result?: unknown }>;
  const count = Number(data[0]?.result);
  if (!Number.isFinite(count)) throw new AppError('INTERNAL_ERROR', { cause: new Error('rate limit response') });
  return count;
}

function incrementMemory(key: string, windowSec: number): number {
  const now = Date.now();
  const entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSec * 1000 });
    if (memory.size > 10_000) {
      for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
    }
    return 1;
  }
  entry.count += 1;
  return entry.count;
}

/** IP del cliente según el proxy de Supabase (primer valor de X-Forwarded-For). */
export function clientIp(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
}
