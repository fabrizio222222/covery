'use server';

import { bannerInput, productInput, reason, updateMerchantInput, uuid } from '@covery/shared';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type ActionResult, check, field, numberField, runAction } from '@/lib/actions';
import { getMyMerchant } from '@/lib/queries/merchant';
import { requireRole } from '@/lib/session';
import { fileField, removeMedia, saveWithMedia } from '@/lib/storage/media';
import { createClient } from '@/lib/supabase/server';
import { forgetWebPushEndpoint, rememberWebPushEndpoint } from '@/lib/web-push';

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

async function requireMyMerchant(userId: string) {
  const merchant = await getMyMerchant(userId);
  if (!merchant) throw { message: 'NOT_FOUND' };
  return merchant;
}

export async function createProduct(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await requireRole(['merchant']);
  return runAction(productInput, productFromForm(form), async (input) => {
    const merchant = await requireMyMerchant(session.userId);
    const supabase = await createClient();
    await saveWithMedia(
      supabase,
      merchant.id,
      { image: { kind: 'products', file: fileField(form, 'image') } },
      async ({ image }) =>
        check(
          await supabase.from('products').insert({
            merchant_id: merchant.id,
            name: input.name,
            description: input.description ?? null,
            price: input.price,
            is_available: input.isAvailable,
            image_url: image ?? null,
          }),
        ),
    );
    revalidatePath('/merchant/productos');
    return 'Producto agregado.';
  });
}

const updateProductSchema = productInput.extend({ productId: uuid, removeImage: z.boolean() });

export async function updateProduct(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['merchant']);
  const raw = { ...productFromForm(form), productId: field(form, 'productId'), removeImage: form.get('removeImage') === 'on' };
  return runAction(updateProductSchema, raw, async (input) => {
    const supabase = await createClient();
    // RLS: solo se leen y actualizan productos de comercios propios. Si el
    // producto es ajeno no aparece y no se sube nada.
    const product = check(
      await supabase.from('products').select('merchant_id, image_url').eq('id', input.productId).maybeSingle(),
    );
    if (!product) throw { message: 'NOT_FOUND' };

    await saveWithMedia(
      supabase,
      product.merchant_id,
      { image_url: { kind: 'products', file: fileField(form, 'image'), remove: input.removeImage, current: product.image_url } },
      async (images) => {
        const rows = check(
          await supabase
            .from('products')
            .update({
              name: input.name,
              description: input.description ?? null,
              price: input.price,
              is_available: input.isAvailable,
              ...images,
            })
            .eq('id', input.productId)
            .select('id'),
        );
        if (!rows?.length) throw { message: 'NOT_FOUND' };
      },
    );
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
    const merchant = await requireMyMerchant(session.userId);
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

const merchantImagesSchema = z.object({ removeLogo: z.boolean(), removeBanner: z.boolean() });

export async function updateMerchantImages(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await requireRole(['merchant']);
  const raw = { removeLogo: form.get('removeLogo') === 'on', removeBanner: form.get('removeBanner') === 'on' };
  return runAction(merchantImagesSchema, raw, async (input) => {
    const merchant = await requireMyMerchant(session.userId);
    const supabase = await createClient();
    await saveWithMedia(
      supabase,
      merchant.id,
      {
        logo_url: { kind: 'logo', file: fileField(form, 'logo'), remove: input.removeLogo, current: merchant.logo_url },
        banner_url: { kind: 'banner', file: fileField(form, 'banner'), remove: input.removeBanner, current: merchant.banner_url },
      },
      async (images) => {
        if (Object.keys(images).length === 0) return;
        const rows = check(await supabase.from('merchants').update(images).eq('id', merchant.id).select('id'));
        if (!rows?.length) throw { message: 'FORBIDDEN' };
      },
    );
    revalidatePath('/merchant/comercio');
    return 'Imágenes guardadas.';
  });
}

// --- Banners promocionales ---

function bannerFromForm(form: FormData) {
  const sortOrder = numberField(form, 'sortOrder');
  return {
    title: field(form, 'title')?.trim() || null,
    sortOrder: Number.isNaN(sortOrder) ? 0 : sortOrder,
    isActive: form.get('isActive') === 'on',
  };
}

export async function createBanner(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await requireRole(['merchant']);
  return runAction(bannerInput, bannerFromForm(form), async (input) => {
    const file = fileField(form, 'image');
    if (!file) throw { message: 'INVALID_INPUT' };
    const merchant = await requireMyMerchant(session.userId);
    const supabase = await createClient();
    await saveWithMedia(supabase, merchant.id, { image: { kind: 'banners', file } }, async ({ image }) =>
      check(
        await supabase.from('banners').insert({
          merchant_id: merchant.id,
          image_url: image as string,
          title: input.title ?? null,
          sort_order: input.sortOrder,
          is_active: input.isActive,
        }),
      ),
    );
    revalidatePath('/merchant/comercio');
    return 'Banner agregado.';
  });
}

const updateBannerSchema = bannerInput.extend({ bannerId: uuid });

export async function updateBanner(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['merchant']);
  return runAction(updateBannerSchema, { ...bannerFromForm(form), bannerId: field(form, 'bannerId') }, async (input) => {
    const supabase = await createClient();
    const banner = check(
      await supabase.from('banners').select('merchant_id, image_url').eq('id', input.bannerId).maybeSingle(),
    );
    if (!banner) throw { message: 'NOT_FOUND' };

    await saveWithMedia(
      supabase,
      banner.merchant_id,
      // El banner siempre tiene imagen: se puede reemplazar, no quitar.
      { image_url: { kind: 'banners', file: fileField(form, 'image'), current: banner.image_url } },
      async (images) => {
        const rows = check(
          await supabase
            .from('banners')
            .update({ title: input.title ?? null, sort_order: input.sortOrder, is_active: input.isActive, ...images })
            .eq('id', input.bannerId)
            .select('id'),
        );
        if (!rows?.length) throw { message: 'NOT_FOUND' };
      },
    );
    revalidatePath('/merchant/comercio');
    return 'Banner guardado.';
  });
}

const deleteBannerSchema = z.object({ bannerId: uuid });

export async function deleteBanner(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['merchant']);
  return runAction(deleteBannerSchema, { bannerId: field(form, 'bannerId') }, async (input) => {
    const supabase = await createClient();
    const rows = check(await supabase.from('banners').delete().eq('id', input.bannerId).select('image_url'));
    const deleted = rows?.[0];
    if (!deleted) throw { message: 'NOT_FOUND' };
    await removeMedia(supabase, deleted.image_url);
    revalidatePath('/merchant/comercio');
    return 'Banner eliminado.';
  });
}

// -----------------------------------------------------------------------------
// Avisos de pedidos nuevos (Web Push)
// -----------------------------------------------------------------------------
// La base vuelve a validar todo (rol comercio, servicio de push permitido,
// formato de claves). Acá se rechaza temprano lo que no tiene forma de
// suscripción, sin llegar a la base.
const PUSH_ENDPOINT =
  /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com)\//;

const webPushSchema = z.object({
  endpoint: z.string().max(1000).regex(PUSH_ENDPOINT),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}=*$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}=*$/),
  }),
  userAgent: z.string().max(300).optional(),
});

export async function registerWebPush(subscription: unknown): Promise<ActionResult> {
  await requireRole(['merchant']);
  return runAction(webPushSchema, subscription, async (input) => {
    const supabase = await createClient();
    check(
      await supabase.rpc('register_web_push', {
        p_endpoint: input.endpoint,
        p_p256dh: input.keys.p256dh,
        p_auth: input.keys.auth,
        p_user_agent: input.userAgent ?? null,
      }),
    );
    await rememberWebPushEndpoint(input.endpoint);
    return 'Avisos activados en este navegador.';
  });
}

const endpointSchema = z.object({ endpoint: z.string().max(1000).regex(PUSH_ENDPOINT) });

export async function unregisterWebPush(endpoint: unknown): Promise<ActionResult> {
  await requireRole(['merchant']);
  return runAction(endpointSchema, { endpoint }, async (input) => {
    const supabase = await createClient();
    check(await supabase.rpc('unregister_web_push', { p_endpoint: input.endpoint }));
    await forgetWebPushEndpoint();
    return 'Avisos desactivados en este navegador.';
  });
}
