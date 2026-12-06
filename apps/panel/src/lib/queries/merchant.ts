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
  logo_url: string | null;
  banner_url: string | null;
}

export interface MyProduct {
  id: string;
  name: string;
  description: string | null;
  price: number;
  is_available: boolean;
  image_url: string | null;
}

export interface MyBanner {
  id: string;
  image_url: string;
  title: string | null;
  sort_order: number;
  is_active: boolean;
}

/** Comercio del usuario actual (RLS: solo el propio). */
export async function getMyMerchant(userId: string): Promise<MyMerchant | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('merchants')
    .select(
      'id, name, category, status, commission_rate, prep_time_minutes, visual_reference, is_open, zone_id, logo_url, banner_url',
    )
    .eq('owner_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data as MyMerchant | null;
}

/** Productos del comercio, incluidos los no disponibles (RLS: dueño). */
export async function getMyProducts(merchantId: string): Promise<MyProduct[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('products')
    .select('id, name, description, price, is_available, image_url')
    .eq('merchant_id', merchantId)
    .order('name');
  if (error) throw error;
  return (data ?? []) as MyProduct[];
}

/** Banners del comercio, incluidos los inactivos (RLS: dueño). */
export async function getMyBanners(merchantId: string): Promise<MyBanner[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('banners')
    .select('id, image_url, title, sort_order, is_active')
    .eq('merchant_id', merchantId)
    .order('sort_order')
    .order('created_at');
  if (error) throw error;
  return (data ?? []) as MyBanner[];
}
