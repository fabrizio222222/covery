import { z } from 'zod';

/**
 * Valida variables de entorno al arrancar. Si falta o está mal alguna, la app
 * no inicia. El error lista solo los NOMBRES de las variables, nunca sus valores.
 */
export function parseEnv<T extends z.ZodType>(schema: T, source: Record<string, string | undefined>): z.infer<T> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((i) => i.path.join('.')))];
    throw new Error(`Variables de entorno inválidas o faltantes: ${names.join(', ')}`);
  }
  return result.data;
}

/**
 * Variables PÚBLICAS: todo lo que se incluye en el bundle del panel web o de
 * las apps móviles es visible para cualquiera. Solo la URL del proyecto y la
 * clave pública (anon / publishable).
 */
export const publicSupabaseEnv = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_ANON_KEY: z.string().min(20),
});

/**
 * Corta el arranque si alguien puso por error una clave privilegiada en una
 * variable pública (service_role en formato JWT o una clave sb_secret_...).
 */
export function assertNoSecretsInPublicEnv(env: Record<string, string | undefined>): void {
  for (const [name, value] of Object.entries(env)) {
    if (!value) continue;
    if (value.startsWith('sb_secret_') || jwtRole(value) === 'service_role') {
      throw new Error(`La variable ${name} contiene una clave privilegiada y no puede ser pública.`);
    }
  }
}

function jwtRole(value: string): string | undefined {
  const parts = value.split('.');
  if (parts.length !== 3 || !parts[1]) return undefined;
  try {
    const payload: unknown = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload === 'object' && payload !== null && 'role' in payload
      ? String((payload as { role: unknown }).role)
      : undefined;
  } catch {
    return undefined;
  }
}
