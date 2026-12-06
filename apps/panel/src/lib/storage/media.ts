import 'server-only';
import {
  MEDIA_BUCKET,
  MEDIA_MAX_BYTES,
  type MediaKind,
  mediaPath,
  mediaPathFromPublicUrl,
  sniffImageType,
} from '@covery/shared';
import { publicEnv } from '../env';
import type { createClient } from '../supabase/server';

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Subidas al bucket público `media`. Se hacen desde Server Actions con el
 * cliente de la sesión del usuario: las políticas de storage.objects
 * (migración 20261208000001_media.sql) solo le dejan escribir en
 * merchants/<su comercio>/…, así que un id ajeno se rechaza en Storage.
 */

/** Archivo de un <input type="file">; null si no se eligió ninguno. */
export function fileField(form: FormData, name: string): File | null {
  const v = form.get(name);
  return v instanceof File && v.size > 0 ? v : null;
}

/** Sube una imagen y devuelve su ruta y su URL pública. */
export async function uploadMedia(
  supabase: Supabase,
  file: File,
  target: { merchantId: string; kind: MediaKind },
): Promise<{ path: string; publicUrl: string }> {
  if (file.size > MEDIA_MAX_BYTES) throw { message: 'FILE_TOO_LARGE' };

  const bytes = new Uint8Array(await file.arrayBuffer());
  // El tipo real sale de los bytes, no de file.type ni de la extensión.
  const mime = sniffImageType(bytes);
  if (!mime) throw { message: 'INVALID_FILE_TYPE' };

  const path = mediaPath(target.merchantId, target.kind, mime);
  const bucket = supabase.storage.from(MEDIA_BUCKET);
  const { error } = await bucket.upload(path, bytes, {
    contentType: mime,
    // Cada subida tiene nombre nuevo: el archivo nunca cambia, se cachea un año.
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw storageError(error);

  return { path, publicUrl: bucket.getPublicUrl(path).data.publicUrl };
}

/**
 * Borra del bucket la imagen de una URL pública. Es limpieza: si falla (o la
 * URL no es del bucket) solo se registra, nunca rompe la acción del usuario.
 */
export async function removeMedia(supabase: Supabase, publicUrl: string | null | undefined): Promise<void> {
  if (!publicUrl) return;
  const path = mediaPathFromPublicUrl(publicUrl, publicEnv().url);
  if (!path) return;
  const { error } = await supabase.storage.from(MEDIA_BUCKET).remove([path]);
  if (error) console.error('[media] no se pudo borrar', path, error);
}

export interface MediaSlot {
  kind: MediaKind;
  /** Archivo nuevo (reemplaza al actual). */
  file: File | null;
  /** Quitar la imagen actual sin reemplazarla. */
  remove?: boolean;
  /** URL guardada hoy en la base. */
  current?: string | null;
}

/**
 * Flujo completo de "guardar con imágenes", para una o varias columnas:
 *  1. sube los archivos nuevos;
 *  2. llama a `save` con solo las columnas que cambian (URL nueva o null);
 *  3. si `save` falla, borra lo recién subido (no quedan huérfanos);
 *  4. si sale bien, borra las imágenes reemplazadas o quitadas.
 */
export async function saveWithMedia<K extends string, R>(
  supabase: Supabase,
  merchantId: string,
  slots: Record<K, MediaSlot>,
  save: (urls: Partial<Record<K, string | null>>) => Promise<R>,
): Promise<R> {
  const keys = Object.keys(slots) as K[];
  const uploaded: string[] = [];
  const urls: Partial<Record<K, string | null>> = {};

  try {
    for (const key of keys) {
      const slot = slots[key];
      if (slot.file) {
        const { publicUrl } = await uploadMedia(supabase, slot.file, { merchantId, kind: slot.kind });
        uploaded.push(publicUrl);
        urls[key] = publicUrl;
      } else if (slot.remove) {
        urls[key] = null;
      }
    }
    const result = await save(urls);

    for (const key of keys) {
      const previous = slots[key].current;
      if (key in urls && previous && previous !== urls[key]) await removeMedia(supabase, previous);
    }
    return result;
  } catch (err) {
    for (const url of uploaded) await removeMedia(supabase, url);
    throw err;
  }
}

/** Traduce errores de Storage a códigos del catálogo. */
function storageError(error: unknown): unknown {
  const status = Number((error as { status?: unknown; statusCode?: unknown })?.status ??
    (error as { statusCode?: unknown })?.statusCode);
  if (status === 401 || status === 403) return { message: 'FORBIDDEN' };
  if (status === 413) return { message: 'FILE_TOO_LARGE' };
  if (status === 415) return { message: 'INVALID_FILE_TYPE' };
  return error;
}
