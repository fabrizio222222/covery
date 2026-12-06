import type { z } from 'npm:zod@4.6.7';
import { AppError } from './errors.ts';

const DEFAULT_MAX_BYTES = 16 * 1024;

/**
 * Lee el cuerpo JSON con límite de tamaño y lo valida con Zod.
 * Campos desconocidos se descartan (z.object los elimina por defecto).
 */
export async function readJson<T extends z.ZodType>(
  req: Request,
  schema: T,
  maxBytes = DEFAULT_MAX_BYTES,
): Promise<z.infer<T>> {
  const contentType = req.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    throw new AppError('INVALID_INPUT');
  }

  const declared = Number(req.headers.get('Content-Length') ?? '0');
  if (declared > maxBytes) throw new AppError('PAYLOAD_TOO_LARGE');

  const raw = await readLimited(req, maxBytes);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new AppError('INVALID_INPUT');
  }

  const result = schema.safeParse(body);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((i) => i.path.join('.') || '(body)'))];
    throw new AppError('INVALID_INPUT', { fields });
  }
  return result.data;
}

/** Lee el stream cortando si supera el límite (Content-Length puede mentir). */
async function readLimited(req: Request, maxBytes: number): Promise<string> {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new AppError('PAYLOAD_TOO_LARGE');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
