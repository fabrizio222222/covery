import { driverUsername } from '@covery/shared';
import { z } from 'zod';

/** Mismas reglas que config.jsonc (mínimo 10, minúsculas, mayúsculas y dígitos). */
export const password = z
  .string()
  .min(10, 'Mínimo 10 caracteres')
  .max(72, 'Máximo 72 caracteres')
  .regex(/[a-z]/, 'Incluí una minúscula')
  .regex(/[A-Z]/, 'Incluí una mayúscula')
  .regex(/[0-9]/, 'Incluí un número');

export const signInInput = z.object({
  email: z.email('Email inválido').trim().toLowerCase(),
  password: z.string().min(1, 'Ingresá tu contraseña').max(72),
});

/** Login de repartidor con nombre de usuario (ver @covery/shared driver-login). */
export const usernameSignInInput = z.object({
  username: driverUsername,
  password: z.string().min(1, 'Ingresá tu contraseña').max(72),
});

export const signUpInput = z.object({
  fullName: z.string().trim().min(1, 'Ingresá tu nombre').max(100),
  email: z.email('Email inválido').trim().toLowerCase(),
  password,
});

type Params = Record<string, string | string[] | undefined>;

export type AuthCallback =
  | { kind: 'code'; code: string }
  | { kind: 'error' }
  | { kind: 'none' };

/**
 * Interpreta los parámetros del deep link de confirmación de email
 * (covery://auth/callback?code=...). Solo acepta un código con formato
 * plausible; cualquier otra cosa se trata como error, sin mostrar el
 * detalle que venga en la URL (podría ser texto inyectado).
 */
export function parseAuthCallback(params: Params): AuthCallback {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  if (first(params.error) || first(params.error_code) || first(params.error_description)) return { kind: 'error' };
  const code = first(params.code);
  if (code === undefined) return { kind: 'none' };
  return /^[A-Za-z0-9._-]{8,512}$/.test(code) ? { kind: 'code', code } : { kind: 'error' };
}
