import { z } from 'zod';

/**
 * Reglas del bucket público `media` de Supabase Storage. Replican la
 * configuración del bucket y las políticas de la migración
 * 20261208000001_media.sql: si cambiás una, cambiá la otra.
 */
export const MEDIA_BUCKET = 'media';

/** 2 MiB, igual que file_size_limit del bucket. */
export const MEDIA_MAX_BYTES = 2 * 1024 * 1024;

export const MEDIA_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type MediaMimeType = (typeof MEDIA_MIME_TYPES)[number];

const EXTENSION: Record<MediaMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Carpeta dentro del comercio; la política de Storage solo acepta estas. */
export const MEDIA_KINDS = ['logo', 'banner', 'products', 'banners'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/**
 * Ruta limpia y no adivinable para un archivo nuevo:
 *   merchants/<merchantId>/<kind>/<uuid>.<ext>
 * Nunca usa el nombre original del archivo (puede traer caracteres raros,
 * datos personales o `../`). Cada subida es un nombre nuevo: no se pisan
 * archivos ni quedan imágenes viejas en caché.
 */
export function mediaPath(merchantId: string, kind: MediaKind, mime: MediaMimeType, id: string = crypto.randomUUID()): string {
  const merchant = z.uuid().parse(merchantId);
  const file = z.uuid().parse(id);
  return `merchants/${merchant}/${kind}/${file}.${EXTENSION[mime]}`;
}

/**
 * Detecta el tipo real de la imagen por sus primeros bytes. No se confía en
 * el `type` que manda el navegador ni en la extensión del nombre.
 */
export function sniffImageType(bytes: Uint8Array): MediaMimeType | null {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 8 &&
    b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 // WEBP
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Extrae la ruta dentro del bucket a partir de una URL pública
 * (…/storage/v1/object/public/media/<ruta>). null si la URL no es del bucket.
 */
export function mediaPathFromPublicUrl(url: string, supabaseUrl: string): string | null {
  const prefix = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${MEDIA_BUCKET}/`;
  if (!url.startsWith(prefix)) return null;
  const path = decodeURIComponent(url.slice(prefix.length).split(/[?#]/)[0] ?? '');
  return /^merchants\/[0-9a-f-]{36}\/[a-z]+\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(path) ? path : null;
}
