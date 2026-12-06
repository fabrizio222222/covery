import { z } from 'zod';
import { VEHICLE_TYPES } from './roles.ts';

/**
 * Login de repartidores con nombre de usuario.
 *
 * El usuario "juanp" es la cuenta de Supabase Auth juanp@repartidores.covery.app:
 * la app arma ese email y usa el signInWithPassword de siempre. Las cuentas
 * con este dominio solo las crea un admin (Edge Function admin-create-driver);
 * la base rechaza registros públicos con él
 * (migración 20261210000001_driver_usernames.sql).
 *
 * El mismo dominio y la misma regla están en la migración y en la Edge
 * Function: driver-login.test.ts verifica que coincidan.
 */
export const DRIVER_LOGIN_DOMAIN = 'repartidores.covery.app';

/** 3 a 30 caracteres: minúsculas, números, punto y guion bajo; empieza con letra o número. */
export const DRIVER_USERNAME_PATTERN = /^[a-z0-9][a-z0-9._]{2,29}$/;

export const driverUsername = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Mínimo 3 caracteres')
  .max(30, 'Máximo 30 caracteres')
  .regex(DRIVER_USERNAME_PATTERN, 'Solo letras, números, punto y guion bajo');

/** Usuario (ya validado) → email interno de Supabase Auth. */
export function driverLoginEmail(username: string): string {
  return `${username.trim().toLowerCase()}@${DRIVER_LOGIN_DOMAIN}`;
}

/** ¿Es una cuenta de usuario de repartidor? Devuelve el usuario o null. */
export function driverUsernameFromEmail(email: string | null | undefined): string | null {
  const suffix = `@${DRIVER_LOGIN_DOMAIN}`;
  const e = (email ?? '').toLowerCase();
  return e.endsWith(suffix) ? e.slice(0, -suffix.length) : null;
}

/**
 * Contraseña inicial de un repartidor de usuario: misma política que Supabase
 * Auth (supabase/config.jsonc) y que la Edge Function admin-create-driver.
 */
export const driverPassword = z
  .string()
  .min(10, 'Mínimo 10 caracteres')
  .max(72, 'Máximo 72 caracteres')
  .regex(/[a-z]/, 'Incluí una minúscula')
  .regex(/[A-Z]/, 'Incluí una mayúscula')
  .regex(/[0-9]/, 'Incluí un número');

/** Alta de repartidor desde el panel de admin (cuerpo de admin-create-driver). */
export const createDriverLoginInput = z.object({
  username: driverUsername,
  password: driverPassword,
  fullName: z.string().trim().min(1, 'Ingresá el nombre').max(100),
  zoneId: z.uuid(),
  vehicleType: z.enum(VEHICLE_TYPES),
});
export type CreateDriverLoginInput = z.infer<typeof createDriverLoginInput>;
