import 'server-only';
import { createClient } from '../supabase/server';

export interface MyMerchant {
  id: string;
  name: string;
  category: string;
  status: 'pending' | 'approved' | 'suspended';
  commission_rate: number;
  prep_time_minutes: number;
  visual_reference: string;
  is_open: boolean;
  zone_id: string;
}

/** Comercio del usuario actual (RLS: solo el propio). */
export async function getMyMerchant(userId: string): Promise<MyMerchant | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('merchants')
    .select('id, name, category, status, commission_rate, prep_time_minutes, visual_reference, is_open, zone_id')
    .eq('owner_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data as MyMerchant | null;
}
