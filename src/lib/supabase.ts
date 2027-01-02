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
import {
  getDefaultStoreSettings,
  normalizePaymentMethodKey,
  normalizeStoreSettings,
} from './brand';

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

export interface CatalogFetchError {
  resource: 'store_settings' | 'categories' | 'branches' | 'products' | 'offers' | 'governorates';
  code: string;
  message: string;
}

let inFlightCatalogPromise: Promise<CatalogSnapshot> | null = null;
let lastCatalogFetchErrors: CatalogFetchError[] = [];

export function getLastCatalogFetchErrors(): CatalogFetchError[] {
  return [...lastCatalogFetchErrors];
}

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
            'id, name, slug, icon_name, image_url, accent_color, show_in_hero, sort_order, is_active, created_at'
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
            'id, product_code, name, description, category_id, branch_id, sale_price, compare_at_price, stock_quantity, warranty, images, extra_specs, is_featured, is_active, sort_order, created_at, updated_at'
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

    const errors: CatalogFetchError[] = [];
    const recordError = (
      resource: CatalogFetchError['resource'],
      err: { code?: string | null; message?: string | null } | null
    ) => {
      if (!err) return;
      const entry: CatalogFetchError = {
        resource,
        code: String(err.code || 'FETCH_ERROR'),
        message: String(err.message || 'خطأ غير معروف'),
      };
      errors.push(entry);
      console.error(`[supabase] ${resource} load error [${entry.code}]: ${entry.message}`);
    };

    recordError('store_settings', settingsRes.error);
    recordError('categories', categoriesRes.error);
    recordError('branches', branchesRes.error);
    recordError('products', productsRes.error);
    recordError('offers', offersRes.error);
    recordError('governorates', govsRes.error);
    lastCatalogFetchErrors = errors;

    if (categoriesRes.error) {
      throw new Error(
        `تعذر تحميل الأقسام من قاعدة البيانات [${categoriesRes.error.code || 'ERROR'}]: ${categoriesRes.error.message}`
      );
    }
    if (productsRes.error) {
      throw new Error(
        `تعذر تحميل المنتجات من قاعدة البيانات [${productsRes.error.code || 'ERROR'}]: ${productsRes.error.message}`
      );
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

export function extractRpcError(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.ok === false || obj.success === false) {
    return String(obj.error || obj.message || 'تم رفض العملية من قاعدة البيانات');
  }
  if (typeof obj.error === 'string' && obj.error.trim().length > 0) {
    return obj.error.trim();
  }
  return null;
}

export async function loadLatestPaymentMethodsMap(
  localFallback?: Record<string, unknown> | null
): Promise<Record<string, unknown>> {
  const fallbackPm: Record<string, unknown> = { ...(localFallback || {}) };
  try {
    const { data, error } = await supabase
      .from('store_settings')
      .select('payment_methods')
      .eq('id', 1)
      .maybeSingle();
    if (error) {
      console.warn('[supabase] failed to refresh payment_methods before save:', error.message);
      return fallbackPm;
    }
    const livePm = (data as { payment_methods?: unknown } | null)?.payment_methods;
    if (livePm && typeof livePm === 'object' && !Array.isArray(livePm)) {
      return { ...fallbackPm, ...(livePm as Record<string, unknown>) };
    }
  } catch (err) {
    console.warn('[supabase] payment_methods refresh exception:', (err as Error).message);
  }
  return fallbackPm;
}

export function mergeNestedMetaKeys(
  livePm: Record<string, unknown>,
  localFallbackPm: Record<string, unknown>,
  overrides: Record<string, unknown>
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...localFallbackPm, ...livePm };
  for (const key of new Set([...Object.keys(localFallbackPm), ...Object.keys(livePm)])) {
    if (!key.startsWith('__') || !key.endsWith('__')) continue;
    const sourceVal = livePm[key] !== undefined ? livePm[key] : localFallbackPm[key];
    if (sourceVal && typeof sourceVal === 'object' && !Array.isArray(sourceVal)) {
      merged[key] = { ...(sourceVal as Record<string, unknown>) };
    } else if (sourceVal !== undefined) {
      merged[key] = sourceVal;
    }
  }
  return { ...merged, ...overrides };
}

export interface CreateOrderSecureItem {
  product_id: string;
  product_code: string | null;
  product_name: string;
  variant_id: string | null;
  variant_label: string | null;
  quantity: number;
  unit_price: number;
  original_price: number;
  final_unit_price?: number;
  original_unit_price?: number;
  line_total?: number;
}

export interface CreateOrderSecureParams {
  customerName: string;
  customerPhone: string;
  customerPhone2: string | null;
  governorateId: string | null;
  address?: string | null;
  notes: string | null;
  paymentMethod: unknown;
  paymentChannel?: string | null;
  allowEmptyGovernorate?: boolean;
  items: CreateOrderSecureItem[];
}

export interface CreateOrderSecureResult {
  paymentMethod: 'cod' | 'instapay' | 'vodafone_cash' | 'kashier';
  record: Record<string, unknown>;
}

export async function createOrderSecure(
  params: CreateOrderSecureParams
): Promise<CreateOrderSecureResult> {
  const canonicalPaymentMethod = normalizePaymentMethodKey(params.paymentMethod);
  if (!canonicalPaymentMethod) {
    throw new Error('يرجى اختيار وسيلة دفع صالحة (الدفع عند الاستلام، إنستا باي، فودافون كاش، أو كاشير).');
  }
  const cleanGovId = params.governorateId ? params.governorateId.trim() : '';
  if (!cleanGovId && !params.allowEmptyGovernorate) {
    throw new Error('يرجى اختيار محافظة نشطة من القائمة لإتمام الطلب.');
  }

  const cleanAddress = params.address ? params.address.trim() : '';
  const baseNotes = (params.notes || '').trim();
  const notesWithAddress =
    cleanAddress && !baseNotes.includes(cleanAddress)
      ? [`العنوان: ${cleanAddress}`, baseNotes].filter(Boolean).join(' | ')
      : baseNotes || null;

  const primaryPayload = {
    p_customer_name: params.customerName,
    p_customer_phone: params.customerPhone,
    p_customer_phone_2: params.customerPhone2,
    p_governorate_id: cleanGovId || null,
    p_items: params.items,
    p_notes: notesWithAddress,
    p_payment_method: canonicalPaymentMethod,
  };

  let { data: orderData, error: rpcError } = await supabase.rpc(
    'create_order_secure',
    primaryPayload
  );

  // Only retry with the 9-param signature if PostgREST explicitly reports PGRST202 (function signature mismatch)
  if (rpcError?.code === 'PGRST202') {
    const extendedRes = await supabase.rpc('create_order_secure', {
      ...primaryPayload,
      p_address: cleanAddress || '',
      p_payment_channel: params.paymentChannel || null,
    });
    orderData = extendedRes.data;
    rpcError = extendedRes.error;
  }

  const bodyErr =
    orderData && typeof orderData === 'object' && !Array.isArray(orderData)
      ? (orderData as Record<string, unknown>)
      : null;
  const bodyFailed =
    bodyErr &&
    (bodyErr.ok === false ||
      bodyErr.success === false ||
      (typeof bodyErr.error === 'string' && bodyErr.error.trim().length > 0));

  if (rpcError || !orderData || bodyFailed) {
    const errCode = String(rpcError?.code || bodyErr?.code || 'ORDER_ERROR').trim();
    const errMessage = String(
      rpcError?.message || bodyErr?.error || bodyErr?.message || 'تعذر تسجيل الطلب على الخادم.'
    ).trim();
    const lowerMsg = errMessage.toLowerCase();
    if (
      canonicalPaymentMethod === 'kashier' &&
      (errCode === '22P02' || errCode === '23514' || lowerMsg.includes('payment_method'))
    ) {
      throw new Error(
        'بوابة كاشير (Kashier) غير مفعّلة في قاعدة البيانات حالياً. يرجى اختيار الدفع عند الاستلام أو إنستا باي أو فودافون كاش أو EasyKash.'
      );
    }
    if (errCode === '42501' || lowerMsg.includes('row-level security')) {
      throw new Error(`[${errCode}] تعذر تسجيل الطلب بسبب صلاحيات قاعدة البيانات: ${errMessage}`);
    }
    throw new Error(`[${errCode}] ${errMessage}`);
  }

  const record =
    bodyErr && bodyErr.order && typeof bodyErr.order === 'object'
      ? (bodyErr.order as Record<string, unknown>)
      : bodyErr || {};

  return { paymentMethod: canonicalPaymentMethod, record };
}
