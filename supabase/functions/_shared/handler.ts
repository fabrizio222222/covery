import { type AuthContext, requireAuth, type Role } from './auth.ts';
import { baseHeaders, isOriginAllowed } from './cors.ts';
import { type Env, getEnv } from './env.ts';
import { AppError, errorResponse } from './errors.ts';
import { clientIp, enforceRateLimit, type RateLimitRule } from './rate-limit.ts';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

interface HandlerContext {
  req: Request;
  env: Env;
  requestId: string;
  /** Presente cuando la función exige roles. */
  auth: AuthContext | undefined;
}

interface HandlerOptions {
  methods: readonly Method[];
  /**
   * Roles autorizados. Omitirlo vuelve la función PÚBLICA: hacerlo solo a
   * propósito (p. ej. webhooks que validan su propia firma).
   */
  roles?: readonly Role[];
  /** Límite por usuario (si hay sesión) o por IP. */
  rateLimit: RateLimitRule;
  handle: (ctx: HandlerContext) => Promise<unknown>;
}

/**
 * Envoltorio común para toda Edge Function. Orden de controles:
 * entorno → CORS/preflight → método → rate limit por IP → auth/rol →
 * rate limit por usuario → handler → respuesta JSON sin datos internos.
 *
 * Uso:
 *   Deno.serve(createHandler({ methods: ['POST'], roles: ['client'],
 *     rateLimit: { name: 'quote', limit: 30, windowSec: 60 },
 *     handle: async ({ req, auth }) => { ... } }));
 */
export function createHandler(options: HandlerOptions): (req: Request) => Promise<Response> {
  return async (req) => {
    const requestId = crypto.randomUUID();
    let headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });

    try {
      const env = getEnv();
      headers = baseHeaders(req, env.ALLOWED_ORIGINS, options.methods);
      headers.set('X-Request-Id', requestId);

      const origin = req.headers.get('Origin');
      // Las apps móviles no envían Origin; los navegadores sí, y debe estar permitido.
      if (origin !== null && !isOriginAllowed(origin, env.ALLOWED_ORIGINS)) {
        throw new AppError('FORBIDDEN');
      }
      if (req.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers });
      }
      if (!options.methods.includes(req.method as Method)) {
        headers.set('Allow', options.methods.join(', '));
        throw new AppError('METHOD_NOT_ALLOWED');
      }

      // Límite previo por IP (frena fuerza bruta antes de tocar Auth).
      await enforceRateLimit(
        env,
        { ...options.rateLimit, name: `${options.rateLimit.name}:ip`, limit: options.rateLimit.limit * 3 },
        clientIp(req),
      );

      const auth = options.roles ? await requireAuth(req, env, options.roles) : undefined;
      if (auth) await enforceRateLimit(env, options.rateLimit, auth.userId);

      const result = await options.handle({ req, env, requestId, auth });
      if (result instanceof Response) return result;

      headers.set('Content-Type', 'application/json; charset=utf-8');
      return new Response(JSON.stringify({ data: result ?? null }), { status: 200, headers });
    } catch (err) {
      return errorResponse(err, requestId, headers);
    }
  };
}
