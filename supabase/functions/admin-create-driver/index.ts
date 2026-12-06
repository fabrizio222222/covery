/**
 * Alta de repartidores con NOMBRE DE USUARIO + contraseña (y reseteo de su
 * contraseña). Solo admin, con MFA (aal2): lo exige createHandler.
 *
 *   POST { action: 'create', username, password, fullName, zoneId, vehicleType }
 *     → crea juanp@repartidores.covery.app ya confirmado y lo deja como
 *       repartidor APROBADO en su zona. Devuelve { userId, username }.
 *   POST { action: 'reset_password', username, password }
 *     → cambia la contraseña y cierra sus sesiones abiertas.
 *
 * La contraseña inicial la define el admin y el repartidor puede conservarla.
 * Nunca se devuelve ni se registra en logs.
 *
 * Dominio y regla de usuario: iguales a packages/shared/src/driver-login.ts y
 * a la migración 20261210000001_driver_usernames.sql (un test lo verifica).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { z } from 'npm:zod@4.6.7';
import { getServiceRoleKey } from '../_shared/env.ts';
import { AppError, fromDbError } from '../_shared/errors.ts';
import { createHandler } from '../_shared/handler.ts';
import { readJson } from '../_shared/validation.ts';

const DRIVER_LOGIN_DOMAIN = 'repartidores.covery.app';

const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._]{2,29}$/);

/** Misma política que Supabase Auth (config.jsonc) y la app. */
const password = z
  .string()
  .min(10)
  .max(72)
  .regex(/[a-z]/)
  .regex(/[A-Z]/)
  .regex(/[0-9]/);

const bodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    username,
    password,
    fullName: z.string().trim().min(1).max(100),
    zoneId: z.uuid(),
    vehicleType: z.enum(['MOTO', 'AUTO', 'BICI']),
  }),
  z.object({ action: z.literal('reset_password'), username, password }),
]);

Deno.serve(
  createHandler({
    methods: ['POST'],
    roles: ['admin'],
    rateLimit: { name: 'admin-create-driver', limit: 20, windowSec: 60 },
    handle: async ({ req, env, auth }) => {
      if (!auth) throw new AppError('UNAUTHENTICATED');
      const body = await readJson(req, bodySchema);

      // service_role SOLO para la API de administración de Auth. Las reglas de
      // negocio van por RPC con la sesión del admin (quedan auditadas).
      const service = createClient(env.SUPABASE_URL, getServiceRoleKey(), {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });

      if (body.action === 'reset_password') {
        const { data: userId, error } = await auth.supabase.rpc('admin_find_driver_login', { p_username: body.username });
        if (error) throw fromDbError(error);
        const { error: updateError } = await service.auth.admin.updateUserById(userId as string, { password: body.password });
        if (updateError) throw new AppError('INTERNAL_ERROR', { cause: updateError });
        // Cerrar las sesiones abiertas con la contraseña anterior.
        const { error: signOutError } = await service.rpc('admin_revoke_driver_sessions', { p_user_id: userId });
        if (signOutError) console.warn(JSON.stringify({ level: 'warn', code: 'SESSION_REVOKE_FAILED' }));
        return { username: body.username };
      }

      // Reserva de un solo uso: sin ella la base rechaza el dominio interno
      // (también verifica que el usuario esté libre).
      const { error: reserveError } = await auth.supabase.rpc('admin_reserve_driver_login', { p_username: body.username });
      if (reserveError) throw fromDbError(reserveError);

      const { data: created, error: createError } = await service.auth.admin.createUser({
        email: `${body.username}@${DRIVER_LOGIN_DOMAIN}`,
        password: body.password,
        email_confirm: true,
        user_metadata: { full_name: body.fullName },
        // app_metadata solo lo escribe service_role: la base exige esta marca
        // para aceptar el dominio interno.
        app_metadata: { covery_internal: 'driver', username: body.username },
      });
      if (createError || !created.user) {
        if (createError?.code === 'email_exists' || createError?.code === 'user_already_exists') {
          throw new AppError('USERNAME_TAKEN', { cause: createError });
        }
        // El detalle (p. ej. "Database error creating new user") queda en los
        // logs de la función, enlazado por requestId.
        throw new AppError('INTERNAL_ERROR', { cause: { code: createError?.code, status: createError?.status, message: createError?.message } });
      }

      const userId = created.user.id;
      const { error: provisionError } = await auth.supabase.rpc('admin_provision_driver', {
        p_user_id: userId,
        p_zone_id: body.zoneId,
        p_vehicle_type: body.vehicleType,
      });
      if (provisionError) {
        // Sin alta completa no queda una cuenta a medias.
        await service.auth.admin.deleteUser(userId);
        throw fromDbError(provisionError);
      }

      return { userId, username: body.username };
    },
  }),
);
