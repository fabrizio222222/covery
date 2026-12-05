'use server';

import { productInput, reason, updateMerchantInput, uuid } from '@covery/shared';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type ActionResult, check, field, numberField, runAction } from '@/lib/actions';
import { getMyMerchant } from '@/lib/queries/merchant';
import { requireRole } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

// Cada acción vuelve a verificar la sesión: las Server Actions son endpoints
// públicos y no heredan la protección del layout. La base vuelve a verificar
// propiedad y estado en cada RPC / política RLS.

const MERCHANT_RPCS = ['merchant_accept_order', 'merchant_start_preparing', 'merchant_mark_ready'] as const;

const advanceSchema = z.object({ orderId: uuid, rpc: z.enum(MERCHANT_RPCS) });

export async function advanceOrder(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['merchant']);
  return runAction(advanceSchema, { orderId: field(form, 'orderId'), rpc: field(form, 'rpc') }, async (input) => {
    const supabase = await createClient();
    check(await supabase.rpc(input.rpc, { p_order_id: input.orderId }));
    revalidatePath('/merchant');
    return 'Pedido actualizado.';
  });
}

const rejectSchema = z.object({ orderId: uuid, reason });

export async function rejectOrder(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['merchant']);
  return runAction(rejectSchema, { orderId: field(form, 'orderId'), reason: field(form, 'reason') }, async (input) => {
    const supabase = await createClient();
    check(await supabase.rpc('merchant_reject_order', { p_order_id: input.orderId, p_reason: input.reason }));
    revalidatePath('/merchant');
    return 'Pedido rechazado.';
  });
}

function productFromForm(form: FormData) {
  return {
    name: field(form, 'name'),
    description: field(form, 'description') || null,
    price: numberField(form, 'price'),
    isAvailable: form.get('isAvailable') === 'on',
  };
}

export async function createProduct(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await requireRole(['merchant']);
  return runAction(productInput, productFromForm(form), async (input) => {
    const merchant = await getMyMerchant(session.userId);
    if (!merchant) throw { message: 'NOT_FOUND' };
    const supabase = await createClient();
    check(
      await supabase.from('products').insert({
        merchant_id: merchant.id,
        name: input.name,
        description: input.description ?? null,
        price: input.price,
        is_available: input.isAvailable,
      }),
    );
    revalidatePath('/merchant/productos');
    return 'Producto agregado.';
  });
}

const updateProductSchema = productInput.extend({ productId: uuid });

export async function updateProduct(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['merchant']);
  return runAction(updateProductSchema, { ...productFromForm(form), productId: field(form, 'productId') }, async (input) => {
    const supabase = await createClient();
    // RLS limita la actualización a productos de comercios propios; si el
    // producto es ajeno no se actualiza ninguna fila.
    const rows = check(
      await supabase
        .from('products')
        .update({
          name: input.name,
          description: input.description ?? null,
          price: input.price,
          is_available: input.isAvailable,
        })
        .eq('id', input.productId)
        .select('id'),
    );
    if (!rows?.length) throw { message: 'NOT_FOUND' };
    revalidatePath('/merchant/productos');
    return 'Producto guardado.';
  });
}

export async function updateMerchant(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await requireRole(['merchant']);
  const raw = {
    name: field(form, 'name') ?? undefined,
    prepTimeMinutes: numberField(form, 'prepTimeMinutes'),
    visualReference: field(form, 'visualReference') ?? undefined,
    isOpen: form.get('isOpen') === 'on',
  };
  return runAction(updateMerchantInput, raw, async (input) => {
    const merchant = await getMyMerchant(session.userId);
    if (!merchant) throw { message: 'NOT_FOUND' };
    const supabase = await createClient();
    const rows = check(
      await supabase
        .from('merchants')
        .update({
          name: input.name,
          prep_time_minutes: input.prepTimeMinutes,
          visual_reference: input.visualReference,
          is_open: input.isOpen,
        })
        .eq('id', merchant.id)
        .select('id'),
    );
    if (!rows?.length) throw { message: 'FORBIDDEN' };
    revalidatePath('/merchant/comercio');
    return 'Datos guardados.';
  });
}
