import type {
  Order,
  PromoCodeEntry,
  PromoCodesConfig,
  PromoDiscountTier,
  StaffCodeEntry,
  StoreSettings,
} from '../types';

export const PROMO_CODES_META_KEY = '__promo_codes__';
export const STAFF_DIRECTORY_META_KEY = '__staff_directory__';

export function normalizeLookupCode(raw: string | null | undefined): string {
  return String(raw || '').trim().toLowerCase();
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
      const percent = Math.round(Number(obj.percent) * 100) / 100;
      if (!Number.isFinite(percent) || percent <= 0 || percent > 100) return null;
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
        });
      }
      return {
        id: String(obj.id || `tier-${idx}-${percent}`),
        percent,
        is_active: obj.is_active !== false,
        codes,
      };
    })
    .filter((t): t is PromoDiscountTier => Boolean(t));

  return { tiers };
}

export interface MatchedPromoCode {
  code: string;
  percent: number;
  tierId: string;
}

export function findActivePromoCode(
  settings: StoreSettings | null | undefined,
  rawCode: string
): MatchedPromoCode | null {
  const needle = normalizeLookupCode(rawCode);
  if (!needle) return null;
  const config = extractPromoCodesConfig(settings);
  for (const tier of config.tiers) {
    if (!tier.is_active || !Number.isFinite(tier.percent) || tier.percent <= 0 || tier.percent > 100) {
      continue;
    }
    const found = tier.codes.find(
      (entry) => entry.is_active && normalizeLookupCode(entry.code) === needle
    );
    if (found) {
      return {
        code: found.code.trim(),
        percent: tier.percent,
        tierId: tier.id,
      };
    }
  }
  return null;
}

export function computePromoDiscountAmount(subtotal: number, percent: number): number {
  const safeSubtotal = Math.max(0, Number(subtotal || 0));
  const safePercent = Math.max(0, Math.min(100, Number(percent || 0)));
  if (safeSubtotal <= 0 || safePercent <= 0) return 0;
  return Math.round((safeSubtotal * safePercent) / 100 * 100) / 100;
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
    parts.push(
      `[كود الخصم: ${meta.promo.code} | نسبة الخصم: ${meta.promo.percent}% | قيمة الخصم: ${Math.round((meta.promoDiscountAmount || 0) * 100) / 100}]`
    );
  }
  return parts.length > 0 ? parts.join('\n') : null;
}

export function parseOrderAttributionMeta(order: Partial<Order>): OrderAttributionMeta {
  const notes = String(order.notes || '');
  const empMatch = notes.match(/\[كود الموظف:\s*([^|\]]+?)(?:\s*\|\s*الموظف:\s*([^|\]]+?))?(?:\s*\|\s*staff_id:\s*([^|\]]+?))?\]/);
  const promoMatch = notes.match(/\[كود الخصم:\s*([^|\]]+?)\s*\|\s*نسبة الخصم:\s*([\d.]+)%\s*\|\s*قيمة الخصم:\s*([\d.]+)\]/);

  const parsedPromoPercent = promoMatch ? Number(promoMatch[2]) : null;
  const parsedPromoAmount = promoMatch ? Number(promoMatch[3]) : null;

  return {
    employee_code: order.employee_code || (empMatch?.[1]?.trim() || null),
    staff_name: order.staff_name || (empMatch?.[2]?.trim() || null),
    staff_id: order.staff_id || (empMatch?.[3]?.trim() || null),
    promo_code: order.promo_code || (promoMatch?.[1]?.trim() || null),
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
