import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type EasyKashPlanKey =
  | 'easykash_cards'
  | 'easykash_wallets'
  | 'easykash_installments';

export const EASYKASH_PAY_URL = 'https://back.easykash.net/api/directpayv1/pay';
const DEFAULT_EASYKASH_REDIRECT_URL = 'https://aya-salah-gallery-eg.vercel.app/payment-result';

export function resolveEasyKashRedirectUrl(): string {
  const rawBase = String(process.env.SITE_URL || process.env.VITE_SITE_URL || '').trim();
  if (!rawBase) return DEFAULT_EASYKASH_REDIRECT_URL;
  try {
    const normalized = rawBase.replace(/\/+$/, '');
    const candidate = new URL(`${normalized}/payment-result`);
    if (candidate.protocol === 'https:' && candidate.hostname) {
      return candidate.toString();
    }
  } catch {
    // fallback to verified default below
  }
  return DEFAULT_EASYKASH_REDIRECT_URL;
}

export const EASYKASH_REDIRECT_URL = resolveEasyKashRedirectUrl();

export const EASYKASH_PLANS: Record<EasyKashPlanKey, { label: string; paymentOptions: number[] }> = {
  easykash_cards: {
    label: 'الدفع بالبطاقات البنكية / Apple Pay',
    paymentOptions: [2, 6, 31, 35],
  },
  easykash_wallets: {
    label: 'الدفع بالمحافظ الإلكترونية - فوري - أمان',
    paymentOptions: [4, 5, 1],
  },
  easykash_installments: {
    label: 'الدفع بالتقسيط',
    paymentOptions: [
      3, 8, 9, 10, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 32, 33, 34,
    ],
  },
};

export interface EasyKashHandlerResult {
  status: number;
  body: Record<string, unknown>;
}

export interface EasyKashCallbackFields {
  ProductCode?: unknown;
  Amount?: unknown;
  ProductType?: unknown;
  PaymentMethod?: unknown;
  status?: unknown;
  easykashRef?: unknown;
  customerReference?: unknown;
  signatureHash?: unknown;
  voucher?: unknown;
  Voucher?: unknown;
  voucherCode?: unknown;
}

const RESERVED_VARIANTS_KEY = '__product_variants__';
const PROMO_CODES_META_KEY = '__promo_codes__';
const STAFF_DIRECTORY_META_KEY = '__staff_directory__';

function getSupabaseAdmin(): SupabaseClient {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) {
    throw new Error('SERVER_SUPABASE_NOT_CONFIGURED');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalizeDigits(input: string): string {
  return String(input || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeArabicText(input: string): string {
  return normalizeDigits(input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .trim();
}

function parseLocalizedNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string') return null;
  const cleaned = normalizeDigits(value)
    .replace(/[٬,]/g, '')
    .replace(/ج\.?م|egp|رس|ر\.?س/gi, '')
    .replace(/[^\d.-]/g, '')
    .trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function normalizeEgyptianMobile(raw: string): string {
  let digits = normalizeDigits(raw).replace(/\D/g, '');
  if (digits.startsWith('0020')) digits = digits.slice(2);
  if (digits.startsWith('20') && digits.length === 12 && digits[2] === '1') {
    digits = `0${digits.slice(2)}`;
  }
  return digits;
}

function generateNumericCustomerReference(): string {
  // 15 digits total: 10 digits from epoch ms + 5 crypto random digits (pure numeric, fits JS safe integer & BIGINT)
  const tsPart = String(Date.now()).slice(-10);
  const randPart = String(crypto.randomInt(10000, 99999));
  return `${tsPart}${randPart}`;
}

function toExactString(val: unknown): string {
  if (val === undefined || val === null) return '';
  return String(val);
}

/**
 * Exact EasyKash HMAC payload order (NO separators):
 * ProductCode, Amount, ProductType, PaymentMethod, status, easykashRef, customerReference
 */
export function buildEasyKashHmacPayload(fields: EasyKashCallbackFields): string {
  return [
    toExactString(fields.ProductCode),
    toExactString(fields.Amount),
    toExactString(fields.ProductType),
    toExactString(fields.PaymentMethod),
    toExactString(fields.status),
    toExactString(fields.easykashRef),
    toExactString(fields.customerReference),
  ].join('');
}

export function computeEasyKashHmac(
  fields: EasyKashCallbackFields,
  hmacSecret: string
): string {
  const payload = buildEasyKashHmacPayload(fields);
  return crypto.createHmac('sha512', hmacSecret).update(payload, 'utf8').digest('hex');
}

export function verifyEasyKashSignature(
  fields: EasyKashCallbackFields,
  hmacSecret: string
): boolean {
  const secret = String(hmacSecret || '').trim();
  if (!secret) return false;

  const receivedRaw = toExactString(fields.signatureHash).trim().toLowerCase();
  if (!/^[a-f0-9]{128}$/.test(receivedRaw)) {
    return false;
  }

  const expectedHex = computeEasyKashHmac(fields, secret).toLowerCase();
  const receivedBuf = Buffer.from(receivedRaw, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (receivedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(receivedBuf, expectedBuf);
}

interface RawRecord {
  [key: string]: unknown;
}

function normalizeSpecs(extraSpecs: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!extraSpecs) return result;
  if (Array.isArray(extraSpecs)) {
    for (const item of extraSpecs) {
      if (item && typeof item === 'object' && typeof (item as RawRecord).key === 'string') {
        result[String((item as RawRecord).key)] = String((item as RawRecord).value ?? '');
      }
    }
    return result;
  }
  if (typeof extraSpecs === 'object') {
    for (const [k, v] of Object.entries(extraSpecs as RawRecord)) {
      if (v !== null && v !== undefined) {
        result[k] = String(v);
      }
    }
  }
  return result;
}

interface ServerVariant {
  id: string;
  label: string;
  sale_price?: number;
  before_discount_price?: number;
}

function getProductVariants(product: RawRecord): ServerVariant[] {
  const specs = normalizeSpecs(product.extra_specs);
  const raw = specs[RESERVED_VARIANTS_KEY];
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is RawRecord => Boolean(v && typeof v === 'object'))
      .map((v, idx) => {
        const label =
          (v.label ? String(v.label).trim() : '') ||
          [v.size_or_capacity, v.dimensions, v.color, v.material]
            .filter(Boolean)
            .map((x) => String(x).trim())
            .join(' — ');
        return {
          id: String(v.id || `v-${idx + 1}`),
          label,
          sale_price: parseLocalizedNumber(v.sale_price) ?? undefined,
          before_discount_price: parseLocalizedNumber(v.before_discount_price) ?? undefined,
        };
      });
  } catch {
    return [];
  }
}

function isOfferActiveNow(offer: RawRecord, nowMs: number): boolean {
  if (!offer.is_active) return false;
  const THREE_HOURS = 3 * 60 * 60 * 1000;
  const FIFTEEN_MIN = 15 * 60 * 1000;

  if (offer.ends_at) {
    const endMs = Date.parse(String(offer.ends_at));
    if (!Number.isNaN(endMs) && nowMs > endMs) return false;
  }
  if (offer.starts_at) {
    const startMs = Date.parse(String(offer.starts_at));
    const createdMs = offer.created_at ? Date.parse(String(offer.created_at)) : NaN;
    if (!Number.isNaN(startMs)) {
      const withinClockSkew = nowMs >= startMs - THREE_HOURS;
      const recentlyCreated = !Number.isNaN(createdMs) && Math.abs(nowMs - createdMs) <= FIFTEEN_MIN;
      if (!withinClockSkew && !recentlyCreated) return false;
    }
  }
  return true;
}

function parseOfferTargetIds(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x).trim()).filter(Boolean);
    } catch {
      return raw
        .split(/[,\n]+/)
        .map((x) => x.trim())
        .filter(Boolean);
    }
  }
  return [];
}

function doesOfferMatchProduct(
  offer: RawRecord,
  product: RawRecord,
  categories: RawRecord[],
  branches: RawRecord[]
): boolean {
  const targetType = String(offer.target_type || '');
  if (targetType === 'all') return true;
  const targets = parseOfferTargetIds(offer.target_ids);
  if (targets.length === 0) return false;
  const normalizedTargets = targets.map((t) => normalizeArabicText(t));

  if (targetType === 'products') {
    const prodId = String(product.id || '').trim().toLowerCase();
    const prodCode = normalizeArabicText(String(product.product_code || ''));
    const prodName = normalizeArabicText(String(product.name || ''));
    return targets.some((t, i) => {
      const nt = normalizedTargets[i];
      return (
        t.toLowerCase() === prodId ||
        (Boolean(prodCode) && nt === prodCode) ||
        (Boolean(prodName) && nt === prodName)
      );
    });
  }

  if (targetType === 'category') {
    const cat = categories.find((c) => String(c.id) === String(product.category_id || ''));
    const catId = String(product.category_id || '').toLowerCase();
    const catSlug = normalizeArabicText(String(cat?.slug || ''));
    const catName = normalizeArabicText(String(cat?.name || ''));
    return targets.some((t, i) => {
      const nt = normalizedTargets[i];
      return (
        t.toLowerCase() === catId ||
        (Boolean(catSlug) && nt === catSlug) ||
        (Boolean(catName) && nt === catName)
      );
    });
  }

  if (targetType === 'branch') {
    const br = branches.find((b) => String(b.id) === String(product.branch_id || ''));
    const brId = String(product.branch_id || '').toLowerCase();
    const brName = normalizeArabicText(String(br?.name || ''));
    return targets.some((t, i) => {
      const nt = normalizedTargets[i];
      return t.toLowerCase() === brId || (Boolean(brName) && nt === brName);
    });
  }

  return false;
}

function computeServerUnitPrice(
  product: RawRecord,
  variant: ServerVariant | null,
  offers: RawRecord[],
  categories: RawRecord[],
  branches: RawRecord[],
  nowMs: number
): { basePrice: number; compareAtPrice: number | null; finalPrice: number; discountAmount: number } {
  const variantPrice = variant?.sale_price && variant.sale_price > 0 ? Number(variant.sale_price) : null;
  const basePrice = variantPrice ?? Number(product.sale_price || 0);
  const rawCompareAt =
    variant?.before_discount_price && variant.before_discount_price > 0
      ? Number(variant.before_discount_price)
      : Number(product.compare_at_price || 0) > 0
      ? Number(product.compare_at_price)
      : null;

  let bestPrice = basePrice;
  let appliedOffer = false;

  for (const offer of offers) {
    if (!isOfferActiveNow(offer, nowMs)) continue;
    if (!doesOfferMatchProduct(offer, product, categories, branches)) continue;

    let candidate = basePrice;
    const val = Number(offer.discount_value || 0);
    if (offer.discount_type === 'percentage') {
      const pct = Math.max(0, Math.min(100, val));
      candidate = Math.max(0, Math.round(basePrice * (1 - pct / 100) * 100) / 100);
    } else if (offer.discount_type === 'fixed_price') {
      candidate = Math.max(0, Math.min(basePrice, val));
    }

    if (candidate < bestPrice) {
      bestPrice = candidate;
      appliedOffer = true;
    }
  }

  const compareAtPrice =
    rawCompareAt && rawCompareAt > bestPrice
      ? rawCompareAt
      : appliedOffer && basePrice > bestPrice
      ? basePrice
      : null;

  const discountAmount = compareAtPrice ? Math.max(0, compareAtPrice - bestPrice) : 0;
  return { basePrice, compareAtPrice, finalPrice: bestPrice, discountAmount };
}

function findActivePromo(
  settings: RawRecord | null,
  rawCode: string
): { code: string; percent: number } | null {
  const needle = String(rawCode || '').trim().toLowerCase();
  if (!needle || !settings) return null;
  const pm = (settings.payment_methods ?? {}) as RawRecord;
  const rawConfig = pm[PROMO_CODES_META_KEY];
  if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) return null;
  const tiers = (rawConfig as RawRecord).tiers;
  if (!Array.isArray(tiers)) return null;

  for (const tier of tiers) {
    if (!tier || typeof tier !== 'object' || Array.isArray(tier)) continue;
    const tObj = tier as RawRecord;
    const percent = Math.round(Number(tObj.percent) * 100) / 100;
    if (tObj.is_active === false || !Number.isFinite(percent) || percent <= 0 || percent > 100) {
      continue;
    }
    const codes = Array.isArray(tObj.codes) ? tObj.codes : [];
    for (const c of codes) {
      if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
      const cObj = c as RawRecord;
      const codeStr = String(cObj.code || '').trim();
      if (cObj.is_active !== false && codeStr.toLowerCase() === needle) {
        return { code: codeStr, percent };
      }
    }
  }
  return null;
}

function findActiveStaff(
  settings: RawRecord | null,
  rawCode: string
): { staff_id: string; full_name: string; employee_code: string } | null {
  const needle = String(rawCode || '').trim().toLowerCase();
  if (!needle || !settings) return null;
  const pm = (settings.payment_methods ?? {}) as RawRecord;
  const rawList = pm[STAFF_DIRECTORY_META_KEY];
  if (!Array.isArray(rawList)) return null;
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as RawRecord;
    const empCode = String(obj.employee_code || '').trim();
    if (obj.is_active !== false && empCode && empCode.toLowerCase() === needle) {
      return {
        staff_id: String(obj.staff_id || '').trim(),
        full_name: String(obj.full_name || '').trim(),
        employee_code: empCode,
      };
    }
  }
  return null;
}

function isSafeHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function isMissingColumnError(err: { code?: string | null; message?: string | null } | null): boolean {
  if (!err) return false;
  const code = String(err.code || '').trim();
  const msg = String(err.message || '').toLowerCase();
  return code === '42703' || code === 'PGRST204' || msg.includes('column') && msg.includes('does not exist');
}

async function markOrderFailed(
  sb: SupabaseClient,
  orderId: string,
  reason: string
): Promise<void> {
  const { error: rollbackErr } = await sb
    .from('orders')
    .update({
      payment_status: 'failed',
      status: 'cancelled',
      updated_at: new Date().toISOString(),
    })
    .eq('id', orderId)
    .or('payment_status.is.null,payment_status.neq.paid');
  if (rollbackErr) {
    console.error(
      `[easykash/create] rollback update failed (${reason}):`,
      `orderId=${orderId}`,
      `code=${String(rollbackErr.code || 'UNKNOWN').trim()}`,
      rollbackErr.message,
      rollbackErr.details,
      rollbackErr.hint
    );
  }
}

export async function handleEasyKashCreate(
  body: Record<string, unknown>
): Promise<EasyKashHandlerResult> {
  const apiKey = (process.env.EASYKASH_API_KEY || '').trim();
  if (!apiKey) {
    return {
      status: 503,
      body: { error: 'بوابة EasyKash غير مهيأة على الخادم (EASYKASH_API_KEY مفقود).' },
    };
  }

  let sb: SupabaseClient;
  try {
    sb = getSupabaseAdmin();
  } catch {
    return {
      status: 503,
      body: { error: 'إعدادات قاعدة البيانات على الخادم غير مكتملة (SUPABASE_SERVICE_ROLE_KEY).' },
    };
  }

  const planKeyRaw = String(body.planKey || '').trim();
  if (!(planKeyRaw in EASYKASH_PLANS)) {
    return {
      status: 400,
      body: { error: 'طريقة الدفع المختارة غير صالحة لـ EasyKash.' },
    };
  }
  const planKey = planKeyRaw as EasyKashPlanKey;
  const planConfig = EASYKASH_PLANS[planKey];

  const customerName = String(body.customerName || '').trim();
  const customerPhone = normalizeEgyptianMobile(String(body.customerPhone || ''));
  const customerPhone2Raw = String(body.customerPhone2 || '').trim();
  const customerPhone2 = customerPhone2Raw ? normalizeEgyptianMobile(customerPhone2Raw) : null;
  const customerEmailRaw = String(body.customerEmail || '').trim();
  const governorateId = String(body.governorateId || '').trim();
  const address = String(body.address || '').trim();
  const notes = String(body.notes || '').trim();
  const promoCodeRaw = String(body.promoCode || '').trim();
  const employeeCodeRaw = String(body.employeeCode || '').trim();
  const rawItems = Array.isArray(body.items) ? body.items : [];

  if (!customerName || customerName.length < 2) {
    return { status: 400, body: { error: 'يرجى إدخال الاسم بالكامل.' } };
  }
  if (!/^\d{10,15}$/.test(customerPhone)) {
    return { status: 400, body: { error: 'يرجى إدخال رقم هاتف صحيح.' } };
  }
  if (!address) {
    return { status: 400, body: { error: 'يرجى إدخال العنوان بالتفصيل.' } };
  }
  if (rawItems.length === 0 || rawItems.length > 50) {
    return { status: 400, body: { error: 'السلة فارغة أو تحتوي على عدد عناصر غير صالح.' } };
  }

  const sanitizedItems: { productId: string; variantId: string | null; quantity: number }[] = [];
  for (const item of rawItems) {
    if (!item || typeof item !== 'object') {
      return { status: 400, body: { error: 'بيانات أحد المنتجات غير صالحة.' } };
    }
    const obj = item as RawRecord;
    const productId = String(obj.product_id || obj.productId || '').trim();
    const variantIdRaw = obj.variant_id ?? obj.variantId;
    const variantId = variantIdRaw ? String(variantIdRaw).trim() : null;
    const quantity = Math.floor(Number(obj.quantity));
    if (!productId || !Number.isFinite(quantity) || quantity < 1 || quantity > 1000) {
      return { status: 400, body: { error: 'كمية أو معرف منتج غير صالح.' } };
    }
    sanitizedItems.push({ productId, variantId, quantity });
  }

  const productIds = Array.from(new Set(sanitizedItems.map((i) => i.productId)));

  const [settingsRes, productsRes, offersRes, catsRes, branchesRes, govsRes] = await Promise.all([
    sb.from('store_settings').select('*').eq('id', 1).maybeSingle(),
    sb.from('products').select('*').in('id', productIds),
    sb.from('offers').select('*').eq('is_active', true),
    sb.from('categories').select('id, name, slug'),
    sb.from('branches').select('id, name'),
    sb.from('governorates').select('id, name, shipping_fee, is_active').eq('is_active', true),
  ]);

  if (productsRes.error) {
    console.error(
      '[easykash/create] products query error:',
      `code=${String(productsRes.error.code || 'UNKNOWN').trim()}`,
      productsRes.error.message,
      productsRes.error.details,
      productsRes.error.hint
    );
    return { status: 502, body: { error: 'تعذر قراءة بيانات المنتجات من قاعدة البيانات.' } };
  }
  if (settingsRes.error) {
    console.error(
      '[easykash/create] settings query error:',
      `code=${String(settingsRes.error.code || 'UNKNOWN').trim()}`,
      settingsRes.error.message,
      settingsRes.error.details,
      settingsRes.error.hint
    );
    return { status: 502, body: { error: 'تعذر قراءة إعدادات المتجر من قاعدة البيانات.' } };
  }
  if (offersRes.error) {
    const pgCode = String(offersRes.error.code || 'UNKNOWN').trim();
    console.error(
      '[easykash/create] offers query error:',
      `code=${pgCode}`,
      offersRes.error.message,
      offersRes.error.details,
      offersRes.error.hint
    );
    return { status: 502, body: { error: `تعذر قراءة العروض من قاعدة البيانات [${pgCode}].` } };
  }
  if (catsRes.error) {
    const pgCode = String(catsRes.error.code || 'UNKNOWN').trim();
    console.error(
      '[easykash/create] categories query error:',
      `code=${pgCode}`,
      catsRes.error.message,
      catsRes.error.details,
      catsRes.error.hint
    );
    return { status: 502, body: { error: `تعذر قراءة الأقسام من قاعدة البيانات [${pgCode}].` } };
  }
  if (branchesRes.error) {
    const pgCode = String(branchesRes.error.code || 'UNKNOWN').trim();
    console.error(
      '[easykash/create] branches query error:',
      `code=${pgCode}`,
      branchesRes.error.message,
      branchesRes.error.details,
      branchesRes.error.hint
    );
    return { status: 502, body: { error: `تعذر قراءة الفروع من قاعدة البيانات [${pgCode}].` } };
  }
  if (govsRes.error) {
    const pgCode = String(govsRes.error.code || 'UNKNOWN').trim();
    console.error(
      '[easykash/create] governorates query error:',
      `code=${pgCode}`,
      govsRes.error.message,
      govsRes.error.details,
      govsRes.error.hint
    );
    return { status: 502, body: { error: `تعذر قراءة المحافظات وأسعار الشحن من قاعدة البيانات [${pgCode}].` } };
  }

  const settings = (settingsRes.data || null) as RawRecord | null;
  const products = (productsRes.data || []) as RawRecord[];
  const offers = (offersRes.data || []) as RawRecord[];
  const categories = (catsRes.data || []) as RawRecord[];
  const branches = (branchesRes.data || []) as RawRecord[];
  const governorates = (govsRes.data || []) as RawRecord[];

  const shippingStopped =
    Boolean(settings?.free_shipping_enabled) && Number(settings?.free_shipping_threshold ?? 0) <= 0;

  let selectedGov: RawRecord | null = null;
  if (!shippingStopped && governorates.length > 0) {
    if (!governorateId) {
      return { status: 400, body: { error: 'يرجى اختيار المحافظة لحساب الشحن.' } };
    }
    selectedGov = governorates.find((g) => String(g.id) === governorateId) || null;
    if (!selectedGov) {
      return { status: 400, body: { error: 'المحافظة المختارة غير متاحة حالياً.' } };
    }
  }

  const nowMs = Date.now();
  let subtotal = 0;
  let discountTotal = 0;
  const qtyByProduct = new Map<string, number>();

  const computedOrderItems: {
    product_id: string;
    product_code: string;
    product_name: string;
    variant_label: string | null;
    quantity: number;
    unit_price: number;
    original_price: number | null;
    cost_unit_price: number;
    line_total: number;
  }[] = [];

  for (const reqItem of sanitizedItems) {
    const product = products.find((p) => String(p.id) === reqItem.productId);
    if (!product || product.is_active === false) {
      return { status: 400, body: { error: 'أحد المنتجات في الطلب لم يعد متاحاً.' } };
    }

    const totalQtyForProduct = (qtyByProduct.get(reqItem.productId) || 0) + reqItem.quantity;
    qtyByProduct.set(reqItem.productId, totalQtyForProduct);

    const stockQty = Number(product.stock_quantity ?? 0);
    if (!Number.isFinite(stockQty) || stockQty <= 0) {
      return {
        status: 400,
        body: { error: `المنتج "${String(product.name || '')}" نفدت كميته من المخزون.` },
      };
    }
    if (totalQtyForProduct > stockQty) {
      return {
        status: 400,
        body: {
          error: `الكمية المطلوبة من "${String(product.name || '')}" تتجاوز المتوفر بالمخزون (${stockQty}).`,
        },
      };
    }

    const variants = getProductVariants(product);
    const variant = reqItem.variantId
      ? variants.find((v) => v.id === reqItem.variantId) || null
      : null;

    if (reqItem.variantId && variants.length > 0 && !variant) {
      return {
        status: 400,
        body: { error: `الاختيار المحدد للمنتج "${String(product.name || '')}" غير متاح.` },
      };
    }

    const price = computeServerUnitPrice(product, variant, offers, categories, branches, nowMs);
    const lineTotal = Math.round(price.finalPrice * reqItem.quantity * 100) / 100;
    subtotal = Math.round((subtotal + lineTotal) * 100) / 100;
    discountTotal = Math.round((discountTotal + price.discountAmount * reqItem.quantity) * 100) / 100;

    const parsedCost = parseLocalizedNumber(product.cost_price);
    const costUnitPrice = parsedCost !== null && parsedCost >= 0 ? parsedCost : 0;
    const rawProductCode = String(product.product_code ?? '').trim();
    const safeProductId = String(product.id).trim();
    const safeProductCode = rawProductCode || `PRD-${safeProductId.slice(0, 8) || 'UNKNOWN'}`;

    computedOrderItems.push({
      product_id: safeProductId,
      product_code: safeProductCode,
      product_name: String(product.name || ''),
      variant_label: variant?.label || null,
      quantity: reqItem.quantity,
      unit_price: price.finalPrice,
      original_price: price.compareAtPrice ?? price.basePrice,
      cost_unit_price: costUnitPrice,
      line_total: lineTotal,
    });
  }

  let appliedPromo: { code: string; percent: number } | null = null;
  let promoDiscountAmount = 0;
  if (promoCodeRaw) {
    appliedPromo = findActivePromo(settings, promoCodeRaw);
    if (!appliedPromo) {
      return { status: 400, body: { error: 'كود الخصم غير صحيح أو غير نشط.' } };
    }
    promoDiscountAmount = Math.round((subtotal * appliedPromo.percent) / 100 * 100) / 100;
  }

  let matchedEmployee: { staff_id: string; full_name: string; employee_code: string } | null = null;
  if (employeeCodeRaw) {
    matchedEmployee = findActiveStaff(settings, employeeCodeRaw);
    if (!matchedEmployee) {
      return { status: 400, body: { error: 'كود الموظف غير صحيح أو غير نشط.' } };
    }
  }

  const subtotalAfterPromo = Math.max(0, Math.round((subtotal - promoDiscountAmount) * 100) / 100);
  const freeThreshold = Number(settings?.free_shipping_threshold ?? 0);
  const freeEnabled = Boolean(settings?.free_shipping_enabled) && freeThreshold > 0;
  const shippingFee = shippingStopped
    ? 0
    : freeEnabled && subtotalAfterPromo >= freeThreshold
    ? 0
    : Math.max(0, Number(selectedGov?.shipping_fee || 0));

  const serverTotal = Math.round((subtotalAfterPromo + shippingFee) * 100) / 100;
  if (!Number.isFinite(serverTotal) || serverTotal <= 0) {
    return { status: 400, body: { error: 'إجمالي الطلب غير صالح للدفع الإلكتروني.' } };
  }

  const noteParts: string[] = [];
  if (notes) noteParts.push(notes);
  if (matchedEmployee) {
    const empParts = [`كود الموظف: ${matchedEmployee.employee_code}`];
    if (matchedEmployee.full_name) empParts.push(`الموظف: ${matchedEmployee.full_name}`);
    if (matchedEmployee.staff_id) empParts.push(`staff_id: ${matchedEmployee.staff_id}`);
    noteParts.push(`[${empParts.join(' | ')}]`);
  }
  if (appliedPromo && promoDiscountAmount > 0) {
    noteParts.push(
      `[كود الخصم: ${appliedPromo.code} | نسبة الخصم: ${appliedPromo.percent}% | قيمة الخصم: ${promoDiscountAmount}]`
    );
  }
  noteParts.push(`[بوابة الدفع: EasyKash | الفئة: ${planConfig.label}]`);
  const enrichedNotes = noteParts.join('\n');

  let customerReference = generateNumericCustomerReference();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { data: existing, error: dupErr } = await sb
      .from('orders')
      .select('id')
      .eq('payment_customer_ref', customerReference)
      .maybeSingle();
    if (dupErr) {
      if (isMissingColumnError(dupErr)) {
        return {
          status: 503,
          body: {
            error:
              'أعمدة الدفع الإلكتروني (payment_customer_ref وغيرها) غير مضافة بعد في جدول orders بقاعدة البيانات. يرجى تشغيل كود SQL المطلوب في Supabase أولاً.',
          },
        };
      }
      break;
    }
    if (!existing) break;
    customerReference = generateNumericCustomerReference();
  }

  const orderInsertPayload: Record<string, unknown> = {
    customer_name: customerName,
    customer_phone: customerPhone,
    governorate_id: selectedGov ? String(selectedGov.id) : null,
    governorate_name:
      (selectedGov ? String(selectedGov.name || '').trim() : '') ||
      governorateId ||
      'غير محدد',
    address_details: address,
    notes: enrichedNotes,
    payment_method: planKey,
    payment_channel: planKey,
    payment_provider: 'easykash',
    payment_status: 'pending',
    payment_customer_ref: customerReference,
    subtotal,
    discount_total: Math.round((discountTotal + promoDiscountAmount) * 100) / 100,
    shipping_fee: shippingFee,
    total_amount: serverTotal,
    status: 'new',
  };

  const { data: insertedOrder, error: insertErr } = await sb
    .from('orders')
    .insert(orderInsertPayload)
    .select('id, order_number, invoice_code, total_amount')
    .single();

  if (insertErr || !insertedOrder) {
    const pgCode = String(insertErr?.code || 'UNKNOWN').trim();
    console.error(
      '[easykash/create] order insert error:',
      `code=${pgCode}`,
      insertErr?.message,
      insertErr?.details,
      insertErr?.hint
    );
    if (isMissingColumnError(insertErr)) {
      return {
        status: 503,
        body: {
          error:
            'بعض أعمدة الدفع الإلكتروني مفقودة في جدول orders. يرجى تشغيل كود SQL في Supabase ثم إعادة المحاولة.',
        },
      };
    }
    const nonMissingReason =
      pgCode === '42501'
        ? 'خطأ صلاحيات (RLS) أثناء حفظ الطلب'
        : pgCode === '23502' || pgCode === '23503' || pgCode === '23505' || pgCode === '23514'
        ? 'تم رفض الطلب بسبب قيد في قاعدة البيانات (Constraint)'
        : pgCode === '22P02' || pgCode === '22003' || pgCode === '22007'
        ? 'تنسيق أو نوع إحدى القيم غير متوافق مع جدول orders'
        : 'تعذر حفظ الطلب في قاعدة البيانات';
    return {
      status: 502,
      body: {
        error: `${nonMissingReason} [${pgCode}].`,
      },
    };
  }

  const orderId = String(insertedOrder.id);

  // Persist order items linked to the pending order (best-effort rollback flags order failed & cancelled, never deletes)
  const itemRows = computedOrderItems.map((ci) => ({
    order_id: orderId,
    product_id: ci.product_id,
    product_code:
      String(ci.product_code || '').trim() || `PRD-${String(ci.product_id || 'UNKNOWN').slice(0, 8)}`,
    product_name: ci.product_name,
    quantity: ci.quantity,
    original_unit_price: ci.original_price ?? ci.unit_price,
    final_unit_price: ci.unit_price,
    cost_unit_price:
      Number.isFinite(ci.cost_unit_price) && ci.cost_unit_price >= 0 ? ci.cost_unit_price : 0,
    line_total: ci.line_total,
  }));

  const { error: itemsErr } = await sb.from('order_items').insert(itemRows);
  if (itemsErr) {
    const pgCode = String(itemsErr.code || 'UNKNOWN').trim();
    console.error(
      '[easykash/create] order_items insert error:',
      `code=${pgCode}`,
      itemsErr.message,
      itemsErr.details,
      itemsErr.hint
    );
    await markOrderFailed(sb, orderId, 'order_items insert failed');
    if (isMissingColumnError(itemsErr)) {
      return {
        status: 503,
        body: {
          error: `بعض أعمدة جدول order_items مفقودة في قاعدة البيانات [${pgCode}].`,
        },
      };
    }
    const itemsReason =
      pgCode === '42501'
        ? 'خطأ صلاحيات (RLS) أثناء حفظ تفاصيل منتجات الطلب'
        : pgCode === '23502' || pgCode === '23503' || pgCode === '23505' || pgCode === '23514'
        ? 'تم رفض تفاصيل منتجات الطلب بسبب قيد في قاعدة البيانات (Constraint)'
        : pgCode === '22P02' || pgCode === '22003' || pgCode === '22007'
        ? 'تنسيق أو نوع إحدى قيم تفاصيل المنتجات غير متوافق مع جدول order_items'
        : 'تعذر حفظ تفاصيل منتجات الطلب';
    return { status: 502, body: { error: `${itemsReason} [${pgCode}].` } };
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const customerEmail = emailRegex.test(customerEmailRaw)
    ? customerEmailRaw
    : 'ayasalahgallery34@gmail.com';

  const easyKashPayload = {
    amount: serverTotal,
    currency: 'EGP',
    paymentOptions: planConfig.paymentOptions,
    cashExpiry: 3,
    name: customerName,
    email: customerEmail,
    mobile: customerPhone,
    redirectUrl: resolveEasyKashRedirectUrl(),
    customerReference,
  };

  try {
    const gatewayRes = await fetch(EASYKASH_PAY_URL, {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(easyKashPayload),
    });

    const gatewayJson = (await gatewayRes.json().catch(() => ({}))) as RawRecord;
    const nestedData =
      gatewayJson.data && typeof gatewayJson.data === 'object' && !Array.isArray(gatewayJson.data)
        ? (gatewayJson.data as RawRecord)
        : null;

    const redirectUrl = String(
      gatewayJson.redirectUrl ||
        gatewayJson.redirect_url ||
        nestedData?.redirectUrl ||
        nestedData?.redirect_url ||
        ''
    ).trim();

    if (!gatewayRes.ok || !redirectUrl || !isSafeHttpsUrl(redirectUrl)) {
      console.error(
        '[easykash/create] gateway rejected request:',
        gatewayRes.status,
        JSON.stringify(gatewayJson).slice(0, 300)
      );
      await markOrderFailed(sb, orderId, 'gateway rejected request');
      return {
        status: 502,
        body: {
          error:
            String(gatewayJson.message || gatewayJson.error || '').trim() ||
            'تعذر إنشاء رابط الدفع لدى بوابة EasyKash. يرجى المحاولة لاحقاً.',
        },
      };
    }

    const immediateRef = String(
      gatewayJson.easykashRef || nestedData?.easykashRef || ''
    ).trim();
    const immediateVoucher = String(
      gatewayJson.voucher || gatewayJson.voucherCode || nestedData?.voucher || ''
    ).trim();
    if (immediateRef || immediateVoucher) {
      const { error: refUpdateErr } = await sb
        .from('orders')
        .update({
          ...(immediateRef ? { payment_reference: immediateRef } : {}),
          ...(immediateVoucher ? { payment_voucher: immediateVoucher } : {}),
        })
        .eq('id', orderId);
      if (refUpdateErr) {
        console.error(
          '[easykash/create] immediate ref/voucher update error:',
          `orderId=${orderId}`,
          `code=${String(refUpdateErr.code || 'UNKNOWN').trim()}`,
          refUpdateErr.message,
          refUpdateErr.details,
          refUpdateErr.hint
        );
      }
    }

    return {
      status: 200,
      body: {
        ok: true,
        redirectUrl,
        customerReference,
        orderId,
        orderNumber: insertedOrder.order_number ?? null,
        amount: serverTotal,
      },
    };
  } catch (err) {
    console.error('[easykash/create] fetch failed:', (err as Error).message);
    await markOrderFailed(sb, orderId, 'gateway fetch exception');
    return {
      status: 502,
      body: { error: 'تعذر الاتصال ببوابة الدفع EasyKash حالياً.' },
    };
  }
}

export async function handleEasyKashCallback(
  fields: EasyKashCallbackFields,
  httpMethod: string
): Promise<EasyKashHandlerResult> {
  const hmacSecret = (process.env.EASYKASH_HMAC_SECRET || '').trim();
  if (!hmacSecret) {
    return {
      status: 503,
      body: { ok: false, error: 'EASYKASH_HMAC_SECRET is not configured' },
    };
  }

  const isSignatureValid = verifyEasyKashSignature(fields, hmacSecret);
  if (!isSignatureValid) {
    return {
      status: 403,
      body: { ok: false, error: 'Invalid signatureHash' },
    };
  }

  const customerReference = toExactString(fields.customerReference).trim();
  if (!/^\d{5,30}$/.test(customerReference)) {
    return {
      status: 400,
      body: { ok: false, error: 'Invalid customerReference' },
    };
  }

  let sb: SupabaseClient;
  try {
    sb = getSupabaseAdmin();
  } catch {
    return {
      status: 503,
      body: { ok: false, error: 'Server Supabase credentials are not configured' },
    };
  }

  const { data: order, error: findErr } = await sb
    .from('orders')
    .select('id, total_amount, payment_status, payment_channel')
    .eq('payment_customer_ref', customerReference)
    .maybeSingle();

  if (findErr) {
    console.error('[easykash/callback] order lookup error:', findErr.code, findErr.message);
    return { status: 502, body: { ok: false, error: 'Order lookup failed' } };
  }
  if (!order) {
    return { status: 404, body: { ok: false, error: 'Order not found' } };
  }

  const rawStatus = toExactString(fields.status).trim().toUpperCase();
  const easykashRef = toExactString(fields.easykashRef).trim() || null;
  const paymentMethod = toExactString(fields.PaymentMethod).trim() || null;
  const voucher =
    toExactString(fields.voucher || fields.Voucher || fields.voucherCode).trim() || null;
  const callbackAmountRaw = toExactString(fields.Amount).replace(/,/g, '').trim();
  const callbackAmount = Number(callbackAmountRaw);
  const expectedAmount = Number(order.total_amount ?? 0);

  // Best-effort audit log entry (non-fatal if optional table is not yet created)
  try {
    const { error: cbLogErr } = await sb.from('easykash_callbacks').insert({
      order_id: order.id,
      customer_reference: customerReference,
      easykash_ref: easykashRef,
      product_code: toExactString(fields.ProductCode).trim() || null,
      product_type: toExactString(fields.ProductType).trim() || null,
      payment_method: paymentMethod,
      status: rawStatus || null,
      amount: Number.isFinite(callbackAmount) ? callbackAmount : null,
      voucher,
      http_method: httpMethod,
      signature_valid: true,
    });
    if (cbLogErr) {
      console.error(
        '[easykash/callback] audit log insert error:',
        `code=${String(cbLogErr.code || 'UNKNOWN').trim()}`,
        cbLogErr.message,
        cbLogErr.details,
        cbLogErr.hint
      );
    }
  } catch (cbErr) {
    console.error('[easykash/callback] audit log insert exception:', (cbErr as Error).message);
  }

  // Idempotency guard: never update an order already marked paid
  if (String(order.payment_status || '').toLowerCase() === 'paid') {
    return {
      status: 200,
      body: { ok: true, alreadyPaid: true, customerReference },
    };
  }

  if (rawStatus === 'PAID') {
    const amountMatches =
      Number.isFinite(callbackAmount) &&
      callbackAmount > 0 &&
      Number.isFinite(expectedAmount) &&
      expectedAmount > 0 &&
      Math.abs(callbackAmount - expectedAmount) <= 0.01;

    if (!amountMatches) {
      console.error('[easykash/callback] amount mismatch:', {
        customerReference,
        callbackAmount,
        expectedAmount,
      });
      return {
        status: 400,
        body: { ok: false, error: 'Payment amount mismatch' },
      };
    }

    const nowIso = new Date().toISOString();
    const { data: updatedRows, error: updateErr } = await sb
      .from('orders')
      .update({
        payment_status: 'paid',
        payment_provider: 'easykash',
        payment_reference: easykashRef,
        payment_paid_at: nowIso,
        payment_channel: paymentMethod || order.payment_channel || null,
        ...(voucher ? { payment_voucher: voucher } : {}),
        updated_at: nowIso,
      })
      .eq('id', order.id)
      .or('payment_status.is.null,payment_status.neq.paid')
      .select('id');

    if (updateErr) {
      console.error('[easykash/callback] order paid update error:', updateErr.code, updateErr.message);
      return { status: 502, body: { ok: false, error: 'Failed to update order status' } };
    }

    const didMarkPaid = Array.isArray(updatedRows) && updatedRows.length > 0;
    if (didMarkPaid) {
      try {
        const { error: pulseErr } = await sb.rpc('bump_store_pulse');
        if (pulseErr) {
          console.error(
            '[easykash/callback] bump_store_pulse error:',
            `code=${String(pulseErr.code || 'UNKNOWN').trim()}`,
            pulseErr.message,
            pulseErr.details,
            pulseErr.hint
          );
        }
      } catch (pulseExc) {
        console.error('[easykash/callback] bump_store_pulse exception:', (pulseExc as Error).message);
      }
    }

    return {
      status: 200,
      body: {
        ok: true,
        paid: didMarkPaid,
        alreadyPaid: !didMarkPaid,
        customerReference,
      },
    };
  }

  const failedStatuses = new Set(['FAILED', 'EXPIRED', 'CANCELLED', 'CANCELED', 'DECLINED', 'REJECTED']);
  if (failedStatuses.has(rawStatus)) {
    const { error: failErr } = await sb
      .from('orders')
      .update({
        payment_status: 'failed',
        payment_reference: easykashRef,
        ...(voucher ? { payment_voucher: voucher } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id)
      .or('payment_status.is.null,payment_status.eq.pending');

    if (failErr) {
      console.error(
        '[easykash/callback] order failed update error:',
        `code=${String(failErr.code || 'UNKNOWN').trim()}`,
        failErr.message,
        failErr.details,
        failErr.hint
      );
      return { status: 502, body: { ok: false, error: 'Failed to update order status' } };
    }

    return {
      status: 200,
      body: { ok: true, status: 'failed', customerReference },
    };
  }

  // Pending / NEW / awaiting cash voucher payment
  if (easykashRef || voucher) {
    const { error: pendingErr } = await sb
      .from('orders')
      .update({
        ...(easykashRef ? { payment_reference: easykashRef } : {}),
        ...(voucher ? { payment_voucher: voucher } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', order.id)
      .or('payment_status.is.null,payment_status.eq.pending');
    if (pendingErr) {
      console.error(
        '[easykash/callback] order pending update error:',
        `code=${String(pendingErr.code || 'UNKNOWN').trim()}`,
        pendingErr.message,
        pendingErr.details,
        pendingErr.hint
      );
    }
  }

  return {
    status: 200,
    body: { ok: true, status: 'pending', customerReference },
  };
}
