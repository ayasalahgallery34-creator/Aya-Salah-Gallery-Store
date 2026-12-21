import type {
  Branch,
  Category,
  EffectivePriceResult,
  Offer,
  Product,
  ProductSpecItem,
  ProductVariant,
  StoreSettings,
} from '../types';
import { normalizeArabicText, normalizeDigits, getPaymentMethodConfig } from './brand';

export const RESERVED_BEFORE_DISCOUNT_KEY = '__before_discount_price__';
export const RESERVED_VARIANTS_KEY = '__product_variants__';
const LEGACY_BEFORE_DISCOUNT_KEYS = [
  RESERVED_BEFORE_DISCOUNT_KEY,
  'السعر قبل الخصم',
  'سعر قبل الخصم',
];

export function parseLocalizedNumber(value: unknown): number | null {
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

export function normalizeSpecsRecord(
  extraSpecs: Product['extra_specs']
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!extraSpecs) return result;
  if (Array.isArray(extraSpecs)) {
    for (const item of extraSpecs) {
      if (item && typeof item.key === 'string') {
        result[item.key] = String(item.value ?? '');
      }
    }
    return result;
  }
  if (typeof extraSpecs === 'object') {
    for (const [k, v] of Object.entries(extraSpecs)) {
      if (v !== null && v !== undefined) {
        result[k] = String(v);
      }
    }
  }
  return result;
}

export function getProductVariants(product: Product): ProductVariant[] {
  const specs = normalizeSpecsRecord(product.extra_specs);
  const raw = specs[RESERVED_VARIANTS_KEY];
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v) => v && typeof v === 'object')
      .map((v, idx) => ({
        id: String(v.id || `v-${idx + 1}`),
        size_or_capacity: v.size_or_capacity ? String(v.size_or_capacity).trim() : undefined,
        dimensions: v.dimensions ? String(v.dimensions).trim() : undefined,
        color: v.color ? String(v.color).trim() : undefined,
        material: v.material ? String(v.material).trim() : undefined,
        label: v.label ? String(v.label).trim() : undefined,
        sale_price: parseLocalizedNumber(v.sale_price) ?? undefined,
        before_discount_price: parseLocalizedNumber(v.before_discount_price) ?? undefined,
      }));
  } catch {
    return [];
  }
}

export function formatVariantLabel(variant: ProductVariant | null | undefined): string {
  if (!variant) return '';
  if (variant.label) return variant.label;
  const parts = [
    variant.size_or_capacity,
    variant.dimensions,
    variant.color,
    variant.material,
  ].filter(Boolean);
  return parts.join(' — ');
}

export function getVisibleProductSpecs(product: Product): ProductSpecItem[] {
  const specs = normalizeSpecsRecord(product.extra_specs);
  return Object.entries(specs)
    .filter(([key, val]) => {
      if (!val || !String(val).trim()) return false;
      if (key.startsWith('__') && key.endsWith('__')) return false;
      if (LEGACY_BEFORE_DISCOUNT_KEYS.includes(key.trim())) return false;
      return true;
    })
    .map(([key, value]) => ({ key, value }));
}

export function getProductBeforeDiscountPrice(
  product: Product,
  variant?: ProductVariant | null
): number | null {
  if (variant && variant.before_discount_price && variant.before_discount_price > 0) {
    return variant.before_discount_price;
  }
  if (product.compare_at_price && Number(product.compare_at_price) > 0) {
    return Number(product.compare_at_price);
  }
  const specs = normalizeSpecsRecord(product.extra_specs);
  for (const key of LEGACY_BEFORE_DISCOUNT_KEYS) {
    const val = parseLocalizedNumber(specs[key]);
    if (val && val > 0) return val;
  }
  return null;
}

export function isOfferActiveNow(offer: Offer, nowMs = Date.now()): boolean {
  if (!offer.is_active) return false;
  const THREE_HOURS = 3 * 60 * 60 * 1000;
  const FIFTEEN_MIN = 15 * 60 * 1000;

  if (offer.ends_at) {
    const endMs = Date.parse(offer.ends_at);
    if (!Number.isNaN(endMs) && nowMs > endMs) return false;
  }

  if (offer.starts_at) {
    const startMs = Date.parse(offer.starts_at);
    const createdMs = offer.created_at ? Date.parse(offer.created_at) : NaN;
    if (!Number.isNaN(startMs)) {
      const withinClockSkew = nowMs >= startMs - THREE_HOURS;
      const recentlyCreated = !Number.isNaN(createdMs) && Math.abs(nowMs - createdMs) <= FIFTEEN_MIN;
      if (!withinClockSkew && !recentlyCreated) {
        return false;
      }
    }
  }
  return true;
}

function parseOfferTargetIds(raw: Offer['target_ids']): string[] {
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

export function doesOfferMatchProduct(
  offer: Offer,
  product: Product,
  categories: Category[] = [],
  branches: Branch[] = []
): boolean {
  if (offer.target_type === 'all') return true;
  const targets = parseOfferTargetIds(offer.target_ids);
  if (targets.length === 0) return false;
  const normalizedTargets = targets.map((t) => normalizeArabicText(t));

  if (offer.target_type === 'products') {
    const prodId = String(product.id || '').trim().toLowerCase();
    const prodCode = normalizeArabicText(product.product_code || '');
    const prodName = normalizeArabicText(product.name || '');
    return targets.some((t, i) => {
      const nt = normalizedTargets[i];
      return (
        t.toLowerCase() === prodId ||
        (prodCode && nt === prodCode) ||
        (prodName && nt === prodName)
      );
    });
  }

  if (offer.target_type === 'category') {
    const cat = categories.find((c) => c.id === product.category_id);
    const catId = String(product.category_id || '').toLowerCase();
    const catSlug = normalizeArabicText(cat?.slug || '');
    const catName = normalizeArabicText(cat?.name || '');
    return targets.some((t, i) => {
      const nt = normalizedTargets[i];
      return (
        t.toLowerCase() === catId ||
        (catSlug && nt === catSlug) ||
        (catName && nt === catName)
      );
    });
  }

  if (offer.target_type === 'branch') {
    const br = branches.find((b) => b.id === product.branch_id);
    const brId = String(product.branch_id || '').toLowerCase();
    const brName = normalizeArabicText(br?.name || '');
    return targets.some((t, i) => {
      const nt = normalizedTargets[i];
      return t.toLowerCase() === brId || (brName && nt === brName);
    });
  }

  return false;
}

export function computeEffectivePrice(
  product: Product,
  offers: Offer[] = [],
  variant?: ProductVariant | null,
  categories: Category[] = [],
  branches: Branch[] = [],
  nowMs = Date.now()
): EffectivePriceResult {
  const variantPrice = variant?.sale_price && variant.sale_price > 0 ? Number(variant.sale_price) : null;
  const basePrice = variantPrice ?? Number(product.sale_price || 0);
  const rawCompareAt = getProductBeforeDiscountPrice(product, variant);

  let bestPrice = basePrice;
  let appliedOffer: Offer | null = null;

  for (const offer of offers) {
    if (!isOfferActiveNow(offer, nowMs)) continue;
    if (!doesOfferMatchProduct(offer, product, categories, branches)) continue;

    let candidate = basePrice;
    const val = Number(offer.discount_value || 0);
    if (offer.discount_type === 'percentage') {
      const pct = Math.max(0, Math.min(100, val));
      candidate = Math.max(0, Math.round((basePrice * (1 - pct / 100)) * 100) / 100);
    } else if (offer.discount_type === 'fixed_price') {
      candidate = Math.max(0, Math.min(basePrice, val));
    }

    if (candidate < bestPrice) {
      bestPrice = candidate;
      appliedOffer = offer;
    }
  }

  const compareAtPrice =
    rawCompareAt && rawCompareAt > bestPrice
      ? rawCompareAt
      : appliedOffer && basePrice > bestPrice
      ? basePrice
      : null;

  const discountAmount = compareAtPrice ? Math.max(0, compareAtPrice - bestPrice) : 0;
  const discountPercent =
    compareAtPrice && compareAtPrice > 0
      ? Math.round((discountAmount / compareAtPrice) * 100)
      : 0;

  return {
    basePrice,
    compareAtPrice,
    finalPrice: bestPrice,
    discountAmount,
    discountPercent,
    appliedOffer,
    variantLabel: formatVariantLabel(variant) || null,
    hasDiscount: discountAmount > 0,
  };
}

export function isStoreShippingStopped(settings: StoreSettings | null | undefined): boolean {
  if (!settings) return false;
  return Boolean(settings.free_shipping_enabled) && Number(settings.free_shipping_threshold ?? 0) <= 0;
}

export function computeShippingFee(
  subtotal: number,
  governorateFee: number,
  settings: StoreSettings | null | undefined
): { fee: number; isFree: boolean; isStopped: boolean; remainingForFree: number } {
  const isStopped = isStoreShippingStopped(settings);
  if (isStopped) {
    return { fee: 0, isFree: true, isStopped: true, remainingForFree: 0 };
  }
  const threshold = Number(settings?.free_shipping_threshold ?? 0);
  const freeEnabled = Boolean(settings?.free_shipping_enabled) && threshold > 0;
  if (freeEnabled && subtotal >= threshold) {
    return { fee: 0, isFree: true, isStopped: false, remainingForFree: 0 };
  }
  return {
    fee: Math.max(0, Number(governorateFee || 0)),
    isFree: false,
    isStopped: false,
    remainingForFree: freeEnabled ? Math.max(0, threshold - subtotal) : 0,
  };
}

export function parseInstallmentMinimum(value: unknown, fallback = 1000): number {
  const parsed = parseLocalizedNumber(value);
  if (parsed === null || parsed < 0) return fallback;
  return parsed;
}

export function getEffectiveInstallmentMinimum(
  settings: StoreSettings | null | undefined,
  optionId: string
): number {
  const cfg = getPaymentMethodConfig(settings, 'easycash');
  const globalMin = parseInstallmentMinimum(cfg.installment_min_amount, 1000);
  const perPlan = cfg.installment_min_amounts || {};
  const mappedKey = optionId === 'valu_direct' ? 'valu' : optionId;
  if (perPlan[optionId] !== undefined && perPlan[optionId] !== '') {
    return parseInstallmentMinimum(perPlan[optionId], globalMin);
  }
  if (perPlan[mappedKey] !== undefined && perPlan[mappedKey] !== '') {
    return parseInstallmentMinimum(perPlan[mappedKey], globalMin);
  }
  return globalMin;
}

export function formatCurrency(amount: number): string {
  const val = Number.isFinite(amount) ? amount : 0;
  return `${Math.round(val).toLocaleString('ar-EG')} ج.م`;
}

export function formatCountdown(endsAt: string | null | undefined, nowMs = Date.now()): string | null {
  if (!endsAt) return null;
  const endMs = Date.parse(endsAt);
  if (Number.isNaN(endMs)) return null;
  const diff = endMs - nowMs;
  if (diff <= 0) return 'انتهى العرض';
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diff % (1000 * 60)) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) {
    return `${days}ي ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}
