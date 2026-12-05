'use server';

import {
  createZoneInput,
  parseBoundaryText,
  reason,
  reviewDriverInput,
  reviewMerchantInput,
  settleDriverCashInput,
  toGeoJsonPolygon,
  updateZoneInput,
  uuid,
} from '@covery/shared';
import { revalidatePath } from 'next/cache';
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
