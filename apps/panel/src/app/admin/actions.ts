'use server';

import { reason, reviewDriverInput, reviewMerchantInput, settleDriverCashInput, uuid } from '@covery/shared';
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
