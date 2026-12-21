import { createClient } from '@supabase/supabase-js';
import type {
  Branch,
  CatalogSnapshot,
  Category,
  Governorate,
  Offer,
  Product,
  StorePulse,
} from '../types';
import { getDefaultStoreSettings, normalizeStoreSettings } from './brand';

export const DEFAULT_SUPABASE_URL = 'https://elderesmiowwkgpbvffw.supabase.co';
export const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Pw_-T9wdfSNze9F3FXAhlw_FdUTpcpw';

const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || DEFAULT_SUPABASE_URL;
const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  DEFAULT_SUPABASE_PUBLISHABLE_KEY;

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

let inFlightCatalogPromise: Promise<CatalogSnapshot> | null = null;

export async function fetchStorePulse(): Promise<StorePulse | null> {
  try {
    const { data, error } = await supabase
      .from('store_pulse')
      .select('key, seq, updated_at')
      .eq('key', 'global')
      .maybeSingle();
    if (error) {
      console.error('[supabase] fetchStorePulse error:', error.message);
      return null;
    }
    if (!data) return null;
    return data as StorePulse;
  } catch (err) {
    console.error('[supabase] fetchStorePulse failed:', (err as Error).message);
    return null;
  }
}

export async function fetchPublicCatalog(forceFreshPulse?: number): Promise<CatalogSnapshot> {
  if (inFlightCatalogPromise) {
    return inFlightCatalogPromise;
  }

  inFlightCatalogPromise = (async () => {
    const [pulseRes, settingsRes, categoriesRes, branchesRes, productsRes, offersRes, govsRes] =
      await Promise.all([
        forceFreshPulse !== undefined ? Promise.resolve(null) : fetchStorePulse(),
        supabase.from('store_settings').select('*').eq('id', 1).maybeSingle(),
        supabase
          .from('categories')
          .select(
            'id, name, slug, image_url, icon_name, accent_color, show_in_hero, sort_order, is_active, created_at'
          )
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
        supabase
          .from('branches')
          .select('id, category_id, name, image_url, sort_order, is_active, created_at')
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
        supabase
          .from('products')
          .select(
            'id, product_code, name, description, category_id, branch_id, sale_price, stock_quantity, warranty, images, extra_specs, is_featured, is_active, sort_order, created_at, updated_at'
          )
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
        supabase
          .from('offers')
          .select(
            'id, title, description, discount_type, discount_value, target_type, target_ids, starts_at, ends_at, is_active, created_at'
          )
          .eq('is_active', true)
          .order('created_at', { ascending: false }),
        supabase
          .from('governorates')
          .select('id, name, shipping_fee, is_active, sort_order')
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
      ]);

    if (categoriesRes.error) {
      console.error('[supabase] categories load error:', categoriesRes.error.message);
      throw new Error(`تعذر تحميل الأقسام من قاعدة البيانات: ${categoriesRes.error.message}`);
    }
    if (settingsRes.error) {
      console.error('[supabase] store_settings load error:', settingsRes.error.message);
    }
    if (branchesRes.error) {
      console.error('[supabase] branches load error:', branchesRes.error.message);
    }
    if (productsRes.error) {
      console.error('[supabase] products load error:', productsRes.error.message);
    }
    if (offersRes.error) {
      console.error('[supabase] offers load error:', offersRes.error.message);
    }
    if (govsRes.error) {
      console.error('[supabase] governorates load error:', govsRes.error.message);
    }

    const settings = settingsRes.data
      ? normalizeStoreSettings(settingsRes.data)
      : getDefaultStoreSettings();

    const snapshot: CatalogSnapshot = {
      pulse: forceFreshPulse ?? pulseRes?.seq ?? Date.now(),
      updatedAt: pulseRes?.updated_at ?? new Date().toISOString(),
      settings,
      categories: ((categoriesRes.data || []) as Category[]).filter((c) => c.is_active !== false),
      branches: ((branchesRes.data || []) as Branch[]).filter((b) => b.is_active !== false),
      products: ((productsRes.data || []) as Product[]).filter((p) => p.is_active !== false),
      offers: ((offersRes.data || []) as Offer[]).filter((o) => o.is_active !== false),
      governorates: ((govsRes.data || []) as Governorate[]).filter((g) => g.is_active !== false),
    };

    return snapshot;
  })().finally(() => {
    inFlightCatalogPromise = null;
  });

  return inFlightCatalogPromise;
}
