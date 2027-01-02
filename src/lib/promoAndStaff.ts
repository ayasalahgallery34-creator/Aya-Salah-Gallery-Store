import type {
  Order,
  PromoCodeEntry,
  PromoCodesConfig,
  PromoDiscountTier,
  StaffCodeEntry,
  StoreSettings,
} from '../types';

import { normalizeDigits } from './brand';

export const PROMO_CODES_META_KEY = '__promo_codes__';
export const STAFF_DIRECTORY_META_KEY = '__staff_directory__';

export function normalizeLookupCode(raw: string | null | undefined): string {
  return normalizeDigits(String(raw || '')).trim().toLowerCase();
}

export function getDefaultPromoCodesConfig(): PromoCodesConfig {
  return {
    tiers: [
      { id: 'tier-1', percent: 1, is_active: true, codes: [] },
      { id: 'tier-2', percent: 2, is_active: true, codes: [] },
      { id: 'tier-10', percent: 10, is_active: true, codes: [] },
    ],
  };
}

export function extractPromoCodesConfig(
  settings: StoreSettings | null | undefined
): PromoCodesConfig {
  const pm = (settings?.payment_methods ?? {}) as Record<string, unknown>;
  const raw = pm[PROMO_CODES_META_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return getDefaultPromoCodesConfig();
  }
  const rawTiers = (raw as { tiers?: unknown }).tiers;
  if (!Array.isArray(rawTiers)) {
    return getDefaultPromoCodesConfig();
  }

  const tiers: PromoDiscountTier[] = rawTiers
    .map((t, idx): PromoDiscountTier | null => {
      if (!t || typeof t !== 'object' || Array.isArray(t)) return null;
      const obj = t as Record<string, unknown>;
      const discountType: 'percent' | 'fixed' =
        obj.discount_type === 'fixed' || obj.type === 'fixed' || obj.type === 'fixed_amount'
          ? 'fixed'
          : 'percent';
      const rawAmount = Number(obj.amount ?? obj.discount_amount ?? obj.fixed_amount ?? 0);
      const amount = Number.isFinite(rawAmount) && rawAmount > 0 ? Math.round(rawAmount * 100) / 100 : 0;
      const percent = Math.round(Number(obj.percent || 0) * 100) / 100;
      if (discountType === 'percent' && (!Number.isFinite(percent) || percent <= 0 || percent > 100)) {
        return null;
      }
      if (discountType === 'fixed' && amount <= 0) {
        return null;
      }
      const rawMinOrder = Number(obj.min_order ?? 0);
      const minOrder = Number.isFinite(rawMinOrder) && rawMinOrder > 0 ? Math.round(rawMinOrder * 100) / 100 : null;
      const tierExpiresAt =
        typeof obj.expires_at === 'string' && obj.expires_at.trim() ? obj.expires_at.trim() : null;
      const rawCodes = Array.isArray(obj.codes) ? obj.codes : [];
      const seen = new Set<string>();
      const codes: PromoCodeEntry[] = [];
      for (let ci = 0; ci < rawCodes.length; ci += 1) {
        const c = rawCodes[ci];
        if (!c || typeof c !== 'object' || Array.isArray(c)) continue;
        const cObj = c as Record<string, unknown>;
        const codeStr = String(cObj.code || '').trim();
        const key = normalizeLookupCode(codeStr);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        codes.push({
          id: String(cObj.id || `code-${idx}-${ci}`),
          code: codeStr,
          is_active: cObj.is_active !== false,
          created_at: typeof cObj.created_at === 'string' ? cObj.created_at : undefined,
          expires_at:
            typeof cObj.expires_at === 'string' && cObj.expires_at.trim()
              ? cObj.expires_at.trim()
              : null,
        });
      }
      return {
        id: String(obj.id || `tier-${idx}-${discountType === 'fixed' ? amount : percent}`),
        percent: discountType === 'percent' ? percent : 0,
        discount_type: discountType,
        amount: discountType === 'fixed' ? amount : 0,
        min_order: minOrder,
        expires_at: tierExpiresAt,
        is_active: obj.is_active !== false,
        codes,
      };
    })
    .filter((t): t is PromoDiscountTier => Boolean(t));

  return { tiers };
}

export interface MatchedPromoCode {
  code: string;
  discountType: 'percent' | 'fixed';
  percent: number;
  amount: number;
  minOrder: number | null;
  tierId: string;
}

export type PromoLookupFailureReason = 'not_found' | 'expired' | 'min_order';

export function resolvePromoCode(
  settings: StoreSettings | null | undefined,
  rawCode: string,
  subtotal?: number
):
  | { ok: true; promo: MatchedPromoCode }
  | { ok: false; reason: PromoLookupFailureReason; minOrder?: number } {
  const needle = normalizeLookupCode(rawCode);
  if (!needle) return { ok: false, reason: 'not_found' };
  const config = extractPromoCodesConfig(settings);
  const nowMs = Date.now();
  for (const tier of config.tiers) {
    if (!tier.is_active) continue;
    const discountType: 'percent' | 'fixed' = tier.discount_type === 'fixed' ? 'fixed' : 'percent';
    if (discountType === 'percent' && (!Number.isFinite(tier.percent) || tier.percent <= 0 || tier.percent > 100)) {
      continue;
    }
    if (discountType === 'fixed' && (!Number.isFinite(tier.amount ?? 0) || (tier.amount ?? 0) <= 0)) {
      continue;
    }
    const found = tier.codes.find(
      (entry) => entry.is_active && normalizeLookupCode(entry.code) === needle
    );
    if (!found) continue;

    const expiryRaw = found.expires_at || tier.expires_at || null;
    if (expiryRaw) {
      const endMs = Date.parse(expiryRaw);
      if (!Number.isNaN(endMs) && nowMs > endMs) {
        return { ok: false, reason: 'expired' };
      }
    }

    const minOrder = tier.min_order && tier.min_order > 0 ? tier.min_order : null;
    if (minOrder !== null && subtotal !== undefined && Number.isFinite(subtotal) && subtotal < minOrder) {
      return { ok: false, reason: 'min_order', minOrder };
    }

    return {
      ok: true,
      promo: {
        code: found.code.trim(),
        discountType,
        percent: discountType === 'percent' ? tier.percent : 0,
        amount: discountType === 'fixed' ? Number(tier.amount || 0) : 0,
        minOrder,
        tierId: tier.id,
      },
    };
  }
  return { ok: false, reason: 'not_found' };
}

export function findActivePromoCode(
  settings: StoreSettings | null | undefined,
  rawCode: string,
  subtotal?: number
): MatchedPromoCode | null {
  const res = resolvePromoCode(settings, rawCode, subtotal);
  return res.ok ? res.promo : null;
}

export function computePromoDiscountAmount(
  subtotal: number,
  promoOrPercent: number | Pick<MatchedPromoCode, 'discountType' | 'percent' | 'amount'>
): number {
  const safeSubtotal = Math.max(0, Number(subtotal || 0));
  if (safeSubtotal <= 0) return 0;
  if (typeof promoOrPercent === 'number') {
    const safePercent = Math.max(0, Math.min(100, Number(promoOrPercent || 0)));
    if (safePercent <= 0) return 0;
    return Math.round(((safeSubtotal * safePercent) / 100) * 100) / 100;
  }
  if (promoOrPercent.discountType === 'fixed') {
    const safeAmount = Math.max(0, Number(promoOrPercent.amount || 0));
    return Math.round(Math.min(safeSubtotal, safeAmount) * 100) / 100;
  }
  const safePercent = Math.max(0, Math.min(100, Number(promoOrPercent.percent || 0)));
  if (safePercent <= 0) return 0;
  return Math.round(((safeSubtotal * safePercent) / 100) * 100) / 100;
}

export function extractStaffDirectory(
  settings: StoreSettings | null | undefined
): StaffCodeEntry[] {
  const pm = (settings?.payment_methods ?? {}) as Record<string, unknown>;
  const raw = pm[STAFF_DIRECTORY_META_KEY];
  if (!Array.isArray(raw)) return [];
  const entries: StaffCodeEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const employeeCode = String(obj.employee_code || '').trim();
    const staffId = String(obj.staff_id || '').trim();
    if (!employeeCode) continue;
    entries.push({
      staff_id: staffId,
      full_name: String(obj.full_name || '').trim(),
      employee_code: employeeCode,
      is_active: obj.is_active !== false,
    });
  }
  return entries;
}

export function findActiveStaffByCode(
  settings: StoreSettings | null | undefined,
  rawCode: string
): StaffCodeEntry | null {
  const needle = normalizeLookupCode(rawCode);
  if (!needle) return null;
  const list = extractStaffDirectory(settings);
  return (
    list.find(
      (entry) => entry.is_active && normalizeLookupCode(entry.employee_code) === needle
    ) || null
  );
}

export interface OrderAttributionMeta {
  employee_code: string | null;
  staff_id: string | null;
  staff_name: string | null;
  promo_code: string | null;
  promo_percent: number | null;
  promo_discount_amount: number | null;
}

export function formatOrderAttributionNotes(
  baseNotes: string | null | undefined,
  meta: {
    employee?: StaffCodeEntry | null;
    promo?: MatchedPromoCode | null;
    promoDiscountAmount?: number;
  }
): string | null {
  const parts: string[] = [];
  const trimmedBase = String(baseNotes || '').trim();
  if (trimmedBase) parts.push(trimmedBase);
  if (meta.employee) {
    const empParts = [`كود الموظف: ${meta.employee.employee_code}`];
    if (meta.employee.full_name) empParts.push(`الموظف: ${meta.employee.full_name}`);
    if (meta.employee.staff_id) empParts.push(`staff_id: ${meta.employee.staff_id}`);
    parts.push(`[${empParts.join(' | ')}]`);
  }
  if (meta.promo && (meta.promoDiscountAmount ?? 0) > 0) {
    const roundedDiscount = Math.round((meta.promoDiscountAmount || 0) * 100) / 100;
    if (meta.promo.discountType === 'fixed') {
      parts.push(
        `[كود الخصم: ${meta.promo.code} | نوع الخصم: مبلغ ثابت | قيمة الخصم: ${roundedDiscount}]`
      );
    } else {
      parts.push(
        `[كود الخصم: ${meta.promo.code} | نسبة الخصم: ${meta.promo.percent}% | قيمة الخصم: ${roundedDiscount}]`
      );
    }
  }
  return parts.length > 0 ? parts.join('\n') : null;
}

export function parseOrderAttributionMeta(order: Partial<Order>): OrderAttributionMeta {
  const notes = String(order.notes || '');
  const empMatch = notes.match(/\[كود الموظف:\s*([^|\]]+?)(?:\s*\|\s*الموظف:\s*([^|\]]+?))?(?:\s*\|\s*staff_id:\s*([^|\]]+?))?\]/);
  const promoPctMatch = notes.match(/\[كود الخصم:\s*([^|\]]+?)\s*\|\s*نسبة الخصم:\s*([\d.]+)%\s*\|\s*قيمة الخصم:\s*([\d.]+)\]/);
  const promoFixedMatch = notes.match(/\[كود الخصم:\s*([^|\]]+?)\s*\|\s*نوع الخصم:\s*مبلغ ثابت\s*\|\s*قيمة الخصم:\s*([\d.]+)\]/);

  const parsedPromoPercent = promoPctMatch ? Number(promoPctMatch[2]) : null;
  const parsedPromoAmount = promoPctMatch
    ? Number(promoPctMatch[3])
    : promoFixedMatch
    ? Number(promoFixedMatch[2])
    : null;
  const parsedPromoCode = promoPctMatch?.[1]?.trim() || promoFixedMatch?.[1]?.trim() || null;

  return {
    employee_code: order.employee_code || (empMatch?.[1]?.trim() || null),
    staff_name: order.staff_name || (empMatch?.[2]?.trim() || null),
    staff_id: order.staff_id || (empMatch?.[3]?.trim() || null),
    promo_code: order.promo_code || parsedPromoCode,
    promo_percent:
      order.promo_percent !== undefined && order.promo_percent !== null
        ? Number(order.promo_percent)
        : Number.isFinite(parsedPromoPercent)
        ? parsedPromoPercent
        : null,
    promo_discount_amount:
      order.promo_discount_amount !== undefined && order.promo_discount_amount !== null
        ? Number(order.promo_discount_amount)
        : Number.isFinite(parsedPromoAmount)
        ? parsedPromoAmount
        : null,
  };
}
