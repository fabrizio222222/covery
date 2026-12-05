'use server';

import { requestMerchantAccountInput } from '@covery/shared';
import { revalidatePath } from 'next/cache';
import { type ActionResult, check, field, numberField, runAction } from '@/lib/actions';
import { requireRole } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';

export async function requestMerchant(_prev: ActionResult, form: FormData): Promise<ActionResult> {
  await requireRole(['client']);
  const raw = {
    name: field(form, 'name'),
    category: field(form, 'category'),
    zoneId: field(form, 'zoneId'),
    location: { lat: numberField(form, 'lat'), lng: numberField(form, 'lng') },
    visualReference: field(form, 'visualReference'),
  };
  return runAction(requestMerchantAccountInput, raw, async (input) => {
    const supabase = await createClient();
    check(
      await supabase.rpc('request_merchant_account', {
        p_name: input.name,
        p_category: input.category,
        p_zone_id: input.zoneId,
        p_lat: input.location.lat,
        p_lng: input.location.lng,
        p_visual_reference: input.visualReference,
      }),
    );
    revalidatePath('/solicitud');
    return 'Solicitud enviada. Te avisaremos cuando un administrador la revise.';
  });
}
