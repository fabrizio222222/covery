import { z } from 'zod';

/**
 * Bloques de validación reutilizables. Los límites replican los CHECK de la
 * base; si cambiás uno, cambiá el otro (la base siempre tiene la última palabra).
 */
export const uuid = z.uuid();

export const latitude = z.number().finite().min(-90).max(90);
export const longitude = z.number().finite().min(-180).max(180);

export const geoPoint = z.object({
  lat: latitude,
  lng: longitude,
});

export const visualReference = z.string().trim().min(3).max(300);

/** Teléfono con código de país, sin espacios: +5492944123456 */
export const phone = z.string().trim().regex(/^\+?[0-9]{8,15}$/, 'Formato de teléfono inválido');

/** Monto en pesos con hasta 2 decimales. */
export const money = z
  .number()
  .finite()
  .min(0)
  .max(10_000_000)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, {
    message: 'Máximo 2 decimales',
  });

export const reason = z.string().trim().min(3).max(300);
