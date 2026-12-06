'use server';

import {
  createDriverLoginInput,
  createZoneInput,
  parseBoundaryText,
  reason,
  reviewDriverInput,
  reviewMerchantInput,
  settleDriverCashInput,
  toGeoJsonPolygon,
  updateZoneInput,
  userMessage,
  uuid,
} from '@covery/shared';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { type ActionResult, check, field, numberField, runAction } from '@/lib/actions';
import { requireRole } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// requireRole(['admin']) exige además MFA (aal2). La base vuelve a exigirlo
// en cada RPC de admin y deja todo registrado en audit_log.

export async function reviewMerchant(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['admin']);
  const commission = field(form, 'commissionRate');
  const raw = {
    merchantId: field(form, 'merchantId'),
    status: field(form, 'status'),
    commissionRate: commission ? numberField(form, 'commissionRate') : undefined,
  };
  return runAction(reviewMerchantInput, raw, async (input) => {
    const supabase = await createClient();
    check(
      await supabase.rpc('admin_review_merchant', {
        p_merchant_id: input.merchantId,
        p_status: input.status,
        p_commission_rate: input.commissionRate ?? null,
      }),
    );
    revalidatePath('/admin', 'layout');
    return input.status === 'approved' ? 'Comercio aprobado.' : 'Comercio suspendido.';
  });
}

export async function reviewDriver(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['admin']);
  const raw = { driverId: field(form, 'driverId'), status: field(form, 'status') };
  return runAction(reviewDriverInput, raw, async (input) => {
    const supabase = await createClient();
    check(await supabase.rpc('admin_review_driver', { p_driver_id: input.driverId, p_status: input.status }));
    revalidatePath('/admin', 'layout');
    return input.status === 'approved' ? 'Repartidor aprobado.' : 'Repartidor suspendido.';
  });
}

export async function settleDriverCash(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['admin']);
  const raw = { driverId: field(form, 'driverId'), amount: numberField(form, 'amount') };
  return runAction(settleDriverCashInput, raw, async (input) => {
    const supabase = await createClient();
    check(await supabase.rpc('admin_settle_driver_cash', { p_driver_id: input.driverId, p_amount: input.amount }));
    revalidatePath('/admin/repartidores');
    return 'Rendición registrada.';
  });
}

const cancelSchema = z.object({ orderId: uuid, reason });

export async function cancelOrder(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['admin']);
  return runAction(cancelSchema, { orderId: field(form, 'orderId'), reason: field(form, 'reason') }, async (input) => {
    const supabase = await createClient();
    check(await supabase.rpc('admin_cancel_order', { p_order_id: input.orderId, p_reason: input.reason }));
    revalidatePath('/admin/pedidos');
    return 'Pedido cancelado.';
  });
}

// -----------------------------------------------------------------------------
// Zonas
// -----------------------------------------------------------------------------

const BOUNDARY_ERROR =
  'No pudimos leer el límite. Usá una línea por vértice ("latitud, longitud") o pegá un GeoJSON de tipo Polygon.';

function feesFromForm(form: FormData) {
  return {
    localBaseFee: numberField(form, 'localBaseFee'),
    localPerKmFee: numberField(form, 'localPerKmFee'),
    interurbanBaseFee: numberField(form, 'interurbanBaseFee'),
    interurbanPerKmFee: numberField(form, 'interurbanPerKmFee'),
    interurbanMinOrder: numberField(form, 'interurbanMinOrder'),
  };
}

export async function createZone(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['admin']);
  const boundary = parseBoundaryText(field(form, 'boundary') ?? '');
  if (!boundary) return { status: 'error', message: BOUNDARY_ERROR };

  const raw = {
    code: field(form, 'code')?.toUpperCase(),
    name: field(form, 'name'),
    province: field(form, 'province'),
    boundary,
    ...feesFromForm(form),
  };
  return runAction(createZoneInput, raw, async (input) => {
    const supabase = await createClient();
    check(
      await supabase.rpc('admin_create_zone', {
        p_code: input.code,
        p_name: input.name,
        p_province: input.province,
        p_boundary: toGeoJsonPolygon(input.boundary),
        p_local_base_fee: input.localBaseFee,
        p_local_per_km_fee: input.localPerKmFee,
        p_interurban_base_fee: input.interurbanBaseFee,
        p_interurban_per_km_fee: input.interurbanPerKmFee,
        p_interurban_min_order: input.interurbanMinOrder,
      }),
    );
    revalidatePath('/admin/zonas');
    return 'Zona creada.';
  });
}

export async function updateZone(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['admin']);
  // El límite solo se envía si el admin marcó "Modificar límite": así un
  // guardado de tarifas no reescribe el polígono (ni lo redondea).
  let boundary: ReturnType<typeof parseBoundaryText> | undefined;
  if (form.get('changeBoundary') === 'on') {
    boundary = parseBoundaryText(field(form, 'boundary') ?? '');
    if (!boundary) return { status: 'error', message: BOUNDARY_ERROR };
  }

  const raw = {
    zoneId: field(form, 'zoneId'),
    name: field(form, 'name'),
    boundary,
    weatherSurchargeActive: form.get('weatherSurchargeActive') === 'on',
    weatherSurchargeAmount: numberField(form, 'weatherSurchargeAmount'),
    isActive: form.get('isActive') === 'on',
    ...feesFromForm(form),
  };
  return runAction(updateZoneInput, raw, async (input) => {
    const supabase = await createClient();
    check(
      await supabase.rpc('admin_update_zone', {
        p_zone_id: input.zoneId,
        p_name: input.name,
        p_boundary: input.boundary ? toGeoJsonPolygon(input.boundary) : null,
        p_local_base_fee: input.localBaseFee,
        p_local_per_km_fee: input.localPerKmFee,
        p_interurban_base_fee: input.interurbanBaseFee,
        p_interurban_per_km_fee: input.interurbanPerKmFee,
        p_interurban_min_order: input.interurbanMinOrder,
        p_weather_surcharge_active: input.weatherSurchargeActive,
        p_weather_surcharge_amount: input.weatherSurchargeAmount,
        p_is_active: input.isActive,
      }),
    );
    revalidatePath('/admin/zonas');
    return 'Zona guardada.';
  });
}

/**
 * Alta de repartidor con NOMBRE DE USUARIO + contraseña. Llama a la Edge
 * Function admin-create-driver con la sesión del admin (aal2): la función
 * crea la cuenta y la base la deja como repartidor aprobado (auditado).
 * La contraseña no se guarda ni se registra en ningún lado del panel.
 *
 * Ante un error se muestra el detalle exacto (código, HTTP y requestId para
 * buscarlo en los logs de la función): esta pantalla es solo para admins.
 */
export async function createDriverLogin(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['admin']);
  const ref = crypto.randomUUID().slice(0, 8);
  try {
    return await createDriverLoginSteps(form, ref);
  } catch (err) {
    // redirect()/notFound() de Next usan excepciones internas: dejarlas pasar.
    unstable_rethrow(err);
    const e = err as { name?: string; message?: string };
    console.error(`[admin-create-driver] ref ${ref}`, err);
    return {
      status: 'error',
      message: `Error en el panel antes de llamar a la función: ${e.name ?? 'Error'}: ${String(e.message ?? err).slice(0, 200)} [ref ${ref}, ver la terminal del panel]`,
    };
  }
}

async function createDriverLoginSteps(form: FormData, ref: string): Promise<ActionResult> {
  const parsed = createDriverLoginInput.safeParse({
    username: field(form, 'username'),
    password: field(form, 'password'),
    fullName: field(form, 'fullName'),
    zoneId: field(form, 'zoneId'),
    vehicleType: field(form, 'vehicleType'),
  });
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${FIELD_LABEL[String(i.path[0])] ?? String(i.path[0])}: ${i.message}`);
    return { status: 'error', message: `Revisá los datos. ${problems.join(' · ')}` };
  }
  const input = parsed.data;

  const supabase = await createClient();
  // El token del admin, explícito: la función exige un JWT de usuario con aal2.
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) return { status: 'error', message: 'Tu sesión venció. Volvé a ingresar (con el segundo factor) e intentá de nuevo.' };

  const { error } = await supabase.functions.invoke('admin-create-driver', {
    headers: { Authorization: `Bearer ${token}` },
    body: { action: 'create', ...input },
  });
  if (error) {
    const detail = await describeFunctionError(error);
    console.error(`[admin-create-driver] ref ${ref}`, detail.log);
    return { status: 'error', message: detail.message };
  }
  revalidatePath('/admin/repartidores');
  return { status: 'ok', message: `Repartidor creado. Usuario: ${input.username}. Ya puede ingresar en la app con esa contraseña.` };
}

const FIELD_LABEL: Record<string, string> = {
  username: 'Usuario',
  password: 'Contraseña',
  fullName: 'Nombre',
  zoneId: 'Zona',
  vehicleType: 'Vehículo',
};

/**
 * Traduce el error de functions.invoke a un mensaje con el detalle exacto:
 *  - respuesta de la función { error: { code, requestId } } → mensaje del
 *    catálogo + código + HTTP + requestId;
 *  - respuesta del gateway de Supabase (JWT inválido, función inexistente)
 *    → HTTP + texto devuelto;
 *  - sin respuesta (red, URL) → mensaje del error.
 */
async function describeFunctionError(error: unknown): Promise<{ message: string; log: unknown }> {
  const e = error as { name?: string; message?: string; context?: unknown };
  const res = e.context instanceof Response ? e.context : null;
  if (!res) {
    return { message: `No se pudo llamar a admin-create-driver: ${e.message ?? 'error de red'} (${e.name ?? 'Error'}).`, log: error };
  }
  const text = await res.text().catch(() => '');
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // No es JSON: lo devolvió el gateway, no la función.
  }
  const fnError = (body as { error?: { code?: unknown; requestId?: unknown } } | null)?.error;
  if (fnError && typeof fnError.code === 'string') {
    const code = fnError.code;
    const hint = HINTS[code] ? ` ${HINTS[code]}` : '';
    return {
      message: `${userMessage({ error: { code } })}${hint} [código ${code} · HTTP ${res.status} · requestId ${String(fnError.requestId ?? '-')}]`,
      log: { status: res.status, body },
    };
  }
  const gateway = (body as { message?: unknown; msg?: unknown; code?: unknown } | null) ?? null;
  const gatewayText = String(gateway?.message ?? gateway?.msg ?? text).slice(0, 200) || '(sin cuerpo)';
  return {
    message: `El servidor de funciones rechazó la llamada: HTTP ${res.status}${gateway?.code ? ` · ${String(gateway.code)}` : ''} · ${gatewayText}`,
    log: { status: res.status, text: text.slice(0, 500) },
  };
}

/** Qué revisar según el código que devolvió la función. */
const HINTS: Record<string, string> = {
  MFA_REQUIRED: 'Cerrá sesión y volvé a entrar completando el segundo factor (aal2).',
  UNAUTHENTICATED: 'La función no reconoció tu sesión: volvé a ingresar.',
  FORBIDDEN: 'Tu cuenta no es admin activa, o el origen del panel no está en ALLOWED_ORIGINS de la función.',
  INTERNAL_ERROR: 'Buscá el requestId en Supabase → Edge Functions → admin-create-driver → Logs.',
  INVALID_INPUT: 'Algún dato no pasó la validación de la función.',
};
