import type * as XLSX from 'xlsx';
import type { Branch, Category, Product, ProductVariant } from '../types';
import {
  getProductBeforeDiscountPrice,
  getProductVariants,
  getVisibleProductSpecs,
  parseLocalizedNumber,
  RESERVED_BEFORE_DISCOUNT_KEY,
  RESERVED_VARIANTS_KEY,
} from './pricing';
import { getProductImages, isSafeMediaUrl } from './productMedia';
import { STORE_CATEGORIES } from './brand';
import { normalizeProductCode, resolveDisplayProductCode } from './productCode';

export const PRODUCTS_SHEET_NAME = 'المنتجات';
export const CATEGORIES_SHEET_NAME = 'الأقسام';

export const PRODUCTS_COLUMNS_19 = [
  'كود المنتج',
  'اسم المنتج',
  'القسم',
  'الفرع',
  'السعر قبل',
  'السعر بعد',
  'تكلفة الشراء',
  'الكمية',
  'رابط الصورة',
  'صورة 2',
  'صورة 3',
  'صورة 4',
  'الضمان',
  'الوصف',
  'مواصفات إضافية',
  'الخيارات المتعددة',
  'ترتيب الظهور',
  'منتج مميز',
  'متاح للعرض',
] as const;

export const CATEGORIES_COLUMNS_11 = [
  'اسم القسم',
  'الفروع المتاحة',
  'الجملة التسويقية',
  'الشارة',
  'الأيقونة',
  'لون التمييز',
  'ترتيب الأولوية',
  'إظهار في الهيرو',
  'مفعّل بالمتجر',
  'صورة الكارت',
  'صورة الهيرو',
] as const;

export interface CategoryMetaEntry {
  tagline?: string;
  hero_image_url?: string;
  featured_product_id?: string;
  badge?: string;
}

export interface ParsedExcelProductRow {
  product_code?: string;
  name: string;
  category_name?: string;
  branch_name?: string;
  sale_price: number;
  before_discount_price?: number;
  cost_price?: number;
  stock_quantity: number;
  warranty?: string;
  description?: string;
  images?: string[];
  is_featured?: boolean;
  is_active?: boolean;
  sort_order?: number;
  specs?: Record<string, string>;
  variants?: ProductVariant[];
}

export interface ParsedExcelCategoryRow {
  name: string;
  branches: string[];
  tagline?: string;
  badge?: string;
  icon_name?: string;
  accent_color?: string;
  sort_order?: number;
  show_in_hero?: boolean;
  is_active?: boolean;
  card_image_url?: string;
  hero_image_url?: string;
  present: {
    branches: boolean;
    tagline: boolean;
    badge: boolean;
    icon_name: boolean;
    accent_color: boolean;
    sort_order: boolean;
    show_in_hero: boolean;
    is_active: boolean;
    card_image_url: boolean;
    hero_image_url: boolean;
  };
}

export interface ParsedSpreadsheetResult {
  rows: ParsedExcelProductRow[];
  categoryRows: ParsedExcelCategoryRow[];
  productsSheetUsed: string | null;
  categoriesSheetUsed: string | null;
  errors: string[];
  format: 'xlsx' | 'xls' | 'csv' | 'unknown';
}

export function isSupportedSpreadsheetFile(file: File): boolean {
  const name = (file.name || '').trim().toLowerCase();
  return name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv');
}

function normalizeHeader(h: string): string {
  return String(h || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function splitImageTokens(raw: string): string[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];
  // Split on pipe or newline first to preserve commas inside URL query parameters;
  // only fall back to comma splitting when no pipe/newline delimiter is present.
  const parts =
    trimmed.includes('|') || trimmed.includes('\n') || trimmed.includes('\r')
      ? trimmed.split(/[\r\n|]+/)
      : trimmed.split(',');
  return parts.map((s) => s.trim()).filter(Boolean);
}

function splitListCell(raw: string): string[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return [];
  const parts =
    trimmed.includes('|') || trimmed.includes('\n') || trimmed.includes('\r')
      ? trimmed.split(/[\r\n|]+/)
      : trimmed.split(/[,،]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const clean = p.trim();
    if (!clean) continue;
    const key = normalizeHeader(clean);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

function parseBooleanCell(raw: string, defaultValue: boolean): boolean {
  const val = normalizeHeader(raw);
  if (!val) return defaultValue;
  if (['0', 'false', 'no', 'لا', 'مخفي', 'غير نشط', 'معطل', 'غير مفعل', 'متوقف'].includes(val)) {
    return false;
  }
  if (['1', 'true', 'yes', 'نعم', 'مميز', 'نشط', 'مفعل', 'متاح', 'ظاهر'].includes(val)) {
    return true;
  }
  return defaultValue;
}

function parseSpecsCell(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!raw || !raw.trim()) return result;
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (k && v !== null && v !== undefined && !(k.startsWith('__') && k.endsWith('__'))) {
            result[k.trim()] = String(v).trim();
          }
        }
        return result;
      }
    } catch {
      // fall through to delimiter parsing
    }
  }
  trimmed
    .split(/[|\r\n]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .forEach((pair) => {
      const idx = pair.indexOf(':');
      if (idx > 0) {
        const k = pair.slice(0, idx).trim();
        const v = pair.slice(idx + 1).trim();
        if (k && v) result[k] = v;
      }
    });
  return result;
}

function normalizeVariantObject(v: Record<string, unknown>, idx: number): ProductVariant {
  const str = (key: string): string | undefined => {
    const val = v[key];
    if (val === null || val === undefined) return undefined;
    const cleaned = String(val).trim();
    return cleaned ? cleaned : undefined;
  };
  const salePrice = parseLocalizedNumber(v.sale_price);
  const beforePrice = parseLocalizedNumber(v.before_discount_price);

  return {
    id: str('id') || `v-${idx + 1}`,
    ...(str('label') ? { label: str('label') } : {}),
    ...(str('size_or_capacity') ? { size_or_capacity: str('size_or_capacity') } : {}),
    ...(str('dimensions') ? { dimensions: str('dimensions') } : {}),
    ...(str('color') ? { color: str('color') } : {}),
    ...(str('material') ? { material: str('material') } : {}),
    ...(salePrice !== null && salePrice >= 0 ? { sale_price: salePrice } : {}),
    ...(beforePrice !== null && beforePrice > 0 ? { before_discount_price: beforePrice } : {}),
  };
}

export function serializeVariantsCell(variants: ProductVariant[] | undefined): string {
  if (!variants || variants.length === 0) return '';
  const canonical = variants.map((v, idx) =>
    normalizeVariantObject(v as unknown as Record<string, unknown>, idx)
  );
  return JSON.stringify(canonical);
}

function parseTextVariantEntry(entry: string, idx: number): ProductVariant | null {
  const cleanEntry = entry.trim();
  if (!cleanEntry) return null;

  const mapKey = (rawKey: string): keyof ProductVariant | null => {
    const k = normalizeHeader(rawKey);
    if (k === 'id' || k === 'المعرف') return 'id';
    if (k === 'label' || k === 'الاسم' || k === 'الخيار' || k === 'الوصف' || k === 'العنوان') return 'label';
    if (
      k === 'size' ||
      k === 'size or capacity' ||
      k === 'capacity' ||
      k === 'المقاس' ||
      k === 'السعه' ||
      k === 'الحجم' ||
      k === 'السعه / المقاس'
    ) {
      return 'size_or_capacity';
    }
    if (k === 'dimensions' || k === 'dim' || k === 'الابعاد' || k === 'المقاسات' || k === 'الابعاد / الحجم') {
      return 'dimensions';
    }
    if (k === 'color' || k === 'اللون') return 'color';
    if (k === 'material' || k === 'الخامه' || k === 'الماده' || k === 'الخامه / الماده') return 'material';
    if (
      k === 'price' ||
      k === 'sale price' ||
      k === 'السعر' ||
      k === 'السعر بعد' ||
      k === 'سعر البيع' ||
      k === 'سعر الخيار'
    ) {
      return 'sale_price';
    }
    if (
      k === 'before' ||
      k === 'before discount' ||
      k === 'before discount price' ||
      k === 'compare at price' ||
      k === 'السعر قبل' ||
      k === 'قبل الخصم' ||
      k === 'السعر قبل الخصم' ||
      k === 'قبل الخصم للخيار'
    ) {
      return 'before_discount_price';
    }
    return null;
  };

  const parts = cleanEntry
    .split(/\s*\|\s*|\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const record: Record<string, unknown> = {};
  const looseParts: string[] = [];

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    const colonIdx = part.indexOf(':');
    const sepIdx =
      eqIdx > 0 && (colonIdx < 0 || eqIdx < colonIdx)
        ? eqIdx
        : colonIdx > 0
        ? colonIdx
        : -1;

    if (sepIdx > 0) {
      const rawKey = part.slice(0, sepIdx).trim();
      const rawVal = part.slice(sepIdx + 1).trim();
      const field = mapKey(rawKey);
      if (field && rawVal) {
        record[field] = rawVal;
        continue;
      }
    }
    looseParts.push(part);
  }

  if (Object.keys(record).length === 0) {
    // Plain Arabic or free-text variant description (preserve without crashing)
    return normalizeVariantObject({ id: `v-${idx + 1}`, label: cleanEntry }, idx);
  }

  if (looseParts.length > 0 && !record.label) {
    record.label = looseParts.join(' — ');
  }

  return normalizeVariantObject(record, idx);
}

function parseVariantsCell(raw: string): { variants: ProductVariant[]; error?: string } {
  if (!raw || !raw.trim()) return { variants: [] };
  const trimmed = raw.trim();

  // 1) Strict JSON array or single object when value looks like JSON
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const variants = parsed
          .filter((v): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v)))
          .map((v, idx) => normalizeVariantObject(v, idx));
        return { variants };
      }
      if (parsed && typeof parsed === 'object') {
        return { variants: [normalizeVariantObject(parsed as Record<string, unknown>, 0)] };
      }
    } catch {
      // Fall through to resilient text parsing below instead of failing the row
    }
  }

  // 2) Resilient structured text (`key=val | ... ;; ...`, `key:val | ...`, or plain Arabic text)
  const chunks = trimmed
    .split(/\s*;;\s*|\s*؛؛\s*|\s*;\s*(?=[^;]+=)|\r?\n+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const variants: ProductVariant[] = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const parsed = parseTextVariantEntry(chunks[i], variants.length);
    if (parsed) variants.push(parsed);
  }

  return { variants };
}

export function buildProductExtraSpecsPayload(
  specs: Record<string, string> | undefined,
  beforeDiscountPrice: number | undefined,
  variants: ProductVariant[] | undefined
): Record<string, string> {
  const obj: Record<string, string> = {};
  if (specs) {
    for (const [k, v] of Object.entries(specs)) {
      const ck = k.trim();
      const cv = String(v ?? '').trim();
      if (ck && cv && !(ck.startsWith('__') && ck.endsWith('__'))) {
        obj[ck] = cv;
      }
    }
  }
  if (beforeDiscountPrice && beforeDiscountPrice > 0) {
    obj[RESERVED_BEFORE_DISCOUNT_KEY] = String(beforeDiscountPrice);
  }
  if (variants && variants.length > 0) {
    obj[RESERVED_VARIANTS_KEY] = serializeVariantsCell(variants);
  }
  return obj;
}

function detectSpreadsheetFormat(fileName: string): 'xlsx' | 'xls' | 'csv' | 'unknown' {
  const lower = (fileName || '').trim().toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  if (lower.endsWith('.xls')) return 'xls';
  return 'unknown';
}

function decodeCsvBytesSafely(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le', { fatal: false })
      .decode(buffer)
      .replace(/^\uFEFF/, '');
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be', { fatal: false })
      .decode(buffer)
      .replace(/^\uFEFF/, '');
  }
  const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  const stripped = utf8Text.replace(/^\uFEFF/, '');
  if (!stripped.includes('\uFFFD')) return stripped;
  try {
    return new TextDecoder('windows-1256', { fatal: false })
      .decode(buffer)
      .replace(/^\uFEFF/, '');
  } catch {
    return stripped;
  }
}

function detectCsvDelimiter(csvText: string): string {
  // Scan the first logical line while ignoring delimiters inside double quotes
  let inQuotes = false;
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    if (ch === '"') {
      if (inQuotes && csvText[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && (ch === '\n' || ch === '\r')) break;
    if (!inQuotes && ch in counts) counts[ch] += 1;
  }
  const ranked: [string, number][] = [
    [',', counts[',']],
    [';', counts[';']],
    ['\t', counts['\t']],
  ];
  ranked.sort((a, b) => b[1] - a[1]);
  return ranked[0][1] > 0 ? ranked[0][0] : ',';
}

function parseCsvToObjects(csvText: string, delimiter: string): Record<string, unknown>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (csvText[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Strip completely empty leading/trailing rows
  const nonEmptyRows = rows.filter((r) => r.some((cell) => cell.trim() !== ''));
  if (nonEmptyRows.length <= 1) return [];

  const headers = nonEmptyRows[0].map((h, idx) =>
    h.replace(/^\uFEFF/, '').trim() || `col_${idx + 1}`
  );
  const objects: Record<string, unknown>[] = [];
  for (let r = 1; r < nonEmptyRows.length; r += 1) {
    const cells = nonEmptyRows[r];
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c += 1) {
      obj[headers[c]] = cells[c] ?? '';
    }
    objects.push(obj);
  }
  return objects;
}

function findSheetName(wb: XLSX.WorkBook, candidates: string[]): string | null {
  const exactMatch = candidates.find((c) => wb.SheetNames.includes(c));
  if (exactMatch) return exactMatch;
  const normalizedCandidates = candidates.map(normalizeHeader);
  for (const nc of normalizedCandidates) {
    const found = wb.SheetNames.find((name) => normalizeHeader(name) === nc);
    if (found) return found;
  }
  return null;
}

function pickCell(
  row: Record<string, unknown>,
  keys: string[]
): { value: string; found: boolean } {
  const normalizedKeys = keys.map(normalizeHeader);
  for (const nk of normalizedKeys) {
    for (const rk of Object.keys(row)) {
      if (normalizeHeader(rk) === nk) {
        return { value: String(row[rk] ?? '').trim(), found: true };
      }
    }
  }
  return { value: '', found: false };
}

function pick(row: Record<string, unknown>, keys: string[]): string {
  return pickCell(row, keys).value;
}

function splitImagesAcrossFourSlots(images: string[]): [string, string, string, string] {
  const slot1 = images[0] || '';
  const slot2 = images[1] || '';
  const slot3 = images[2] || '';
  // Preserve overflow images (5+) inside the 4th column joined with ` | ` so zero URLs are dropped.
  const slot4 = images.length > 4 ? images.slice(3).join(' | ') : images[3] || '';
  return [slot1, slot2, slot3, slot4];
}

function parseCategoryRows(
  rawRows: Record<string, unknown>[],
  errors: string[]
): ParsedExcelCategoryRow[] {
  const result: ParsedExcelCategoryRow[] = [];

  for (let i = 0; i < rawRows.length; i += 1) {
    const row = rawRows[i];
    const excelRowNum = i + 2;
    const hasAnyValue = Object.values(row).some((val) => String(val ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const name = pick(row, ['اسم القسم', 'القسم', 'category_name', 'name']);
    if (!name) {
      errors.push(`ورقة "${CATEGORIES_SHEET_NAME}" - الصف ${excelRowNum}: عمود "اسم القسم" مطلوب.`);
      continue;
    }

    const branchesCell = pickCell(row, ['الفروع المتاحة', 'الفروع', 'branches', 'available_branches']);
    const taglineCell = pickCell(row, ['الجملة التسويقية', 'الوصف المختصر', 'tagline']);
    const badgeCell = pickCell(row, ['الشارة', 'badge']);
    const iconCell = pickCell(row, ['الأيقونة', 'الايقونة', 'icon_name', 'icon']);
    const accentCell = pickCell(row, ['لون التمييز', 'اللون', 'accent_color']);
    const sortCell = pickCell(row, ['ترتيب الأولوية', 'الترتيب', 'sort_order']);
    const heroCell = pickCell(row, ['إظهار في الهيرو', 'اظهار في الهيرو', 'show_in_hero']);
    const activeCell = pickCell(row, ['مفعّل بالمتجر', 'مفعل بالمتجر', 'نشط', 'is_active']);
    const cardImgCell = pickCell(row, ['صورة الكارت', 'image_url', 'card_image_url']);
    const heroImgCell = pickCell(row, ['صورة الهيرو', 'hero_image_url']);

    let cardImageUrl: string | undefined;
    if (cardImgCell.value) {
      if (isSafeMediaUrl(cardImgCell.value)) cardImageUrl = cardImgCell.value;
      else {
        errors.push(
          `ورقة "${CATEGORIES_SHEET_NAME}" - الصف ${excelRowNum} (${name}): تم تجاهل رابط "صورة الكارت" غير الآمن.`
        );
      }
    }

    let heroImageUrl: string | undefined;
    if (heroImgCell.value) {
      if (isSafeMediaUrl(heroImgCell.value)) heroImageUrl = heroImgCell.value;
      else {
        errors.push(
          `ورقة "${CATEGORIES_SHEET_NAME}" - الصف ${excelRowNum} (${name}): تم تجاهل رابط "صورة الهيرو" غير الآمن.`
        );
      }
    }

    const sortParsed = sortCell.value ? parseLocalizedNumber(sortCell.value) : null;

    result.push({
      name,
      branches: splitListCell(branchesCell.value),
      tagline: taglineCell.value || undefined,
      badge: badgeCell.value || undefined,
      icon_name: iconCell.value || undefined,
      accent_color: accentCell.value || undefined,
      sort_order: sortParsed !== null ? Math.round(sortParsed) : undefined,
      show_in_hero: heroCell.found ? parseBooleanCell(heroCell.value, true) : undefined,
      is_active: activeCell.found ? parseBooleanCell(activeCell.value, true) : undefined,
      card_image_url: cardImageUrl,
      hero_image_url: heroImageUrl,
      present: {
        branches: branchesCell.found,
        tagline: taglineCell.found,
        badge: badgeCell.found,
        icon_name: iconCell.found,
        accent_color: accentCell.found,
        sort_order: sortCell.found && sortParsed !== null,
        show_in_hero: heroCell.found && heroCell.value !== '',
        is_active: activeCell.found && activeCell.value !== '',
        card_image_url: cardImgCell.found && (!cardImgCell.value || Boolean(cardImageUrl)),
        hero_image_url: heroImgCell.found && (!heroImgCell.value || Boolean(heroImageUrl)),
      },
    });
  }

  return result;
}

export async function parseProductsSpreadsheetFile(file: File): Promise<ParsedSpreadsheetResult> {
  const format = detectSpreadsheetFormat(file.name);
  if (format === 'unknown') {
    return {
      rows: [],
      categoryRows: [],
      productsSheetUsed: null,
      categoriesSheetUsed: null,
      errors: ['صيغة الملف غير مدعومة. يرجى رفع ملف Excel (.xlsx أو .xls) أو CSV (.csv).'],
      format,
    };
  }

  const buf = await file.arrayBuffer();
  const errors: string[] = [];
  let categoryRows: ParsedExcelCategoryRow[] = [];
  let categoriesSheetUsed: string | null = null;
  let productsSheetUsed: string | null = null;
  let rawRows: Record<string, unknown>[] = [];

  if (format === 'csv') {
    try {
      const csvText = decodeCsvBytesSafely(buf);
      const sep = detectCsvDelimiter(csvText);
      rawRows = parseCsvToObjects(csvText, sep);
      productsSheetUsed = PRODUCTS_SHEET_NAME;
    } catch (err) {
      return {
        rows: [],
        categoryRows: [],
        productsSheetUsed: null,
        categoriesSheetUsed: null,
        errors: [`تعذر قراءة ملف CSV (${file.name}): ${(err as Error).message || 'ملف تالف أو غير صالح'}`],
        format,
      };
    }
    if (rawRows.length === 0) {
      return {
        rows: [],
        categoryRows: [],
        productsSheetUsed: PRODUCTS_SHEET_NAME,
        categoriesSheetUsed: null,
        errors: ['ملف CSV فارغ أو لا يحتوي على صفوف منتجات بعد صف العناوين.'],
        format,
      };
    }
  } else {
    const XLSX = await import('xlsx');
    let wb: XLSX.WorkBook;
    try {
      wb = XLSX.read(buf, { type: 'array', codepage: 65001, raw: false });
    } catch (err) {
      return {
        rows: [],
        categoryRows: [],
        productsSheetUsed: null,
        categoriesSheetUsed: null,
        errors: [`تعذر قراءة الملف (${file.name}): ${(err as Error).message || 'ملف تالف أو غير صالح'}`],
        format,
      };
    }

    if (!wb.SheetNames || wb.SheetNames.length === 0) {
      return {
        rows: [],
        categoryRows: [],
        productsSheetUsed: null,
        categoriesSheetUsed: null,
        errors: ['ملف البيانات فارغ ولا يحتوي على أوراق عمل.'],
        format,
      };
    }

    // Read `الأقسام` sheet when present
    categoriesSheetUsed = findSheetName(wb, [CATEGORIES_SHEET_NAME, 'الاقسام', 'Categories']);
    if (categoriesSheetUsed && wb.Sheets[categoriesSheetUsed]) {
      const rawCatRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
        wb.Sheets[categoriesSheetUsed],
        { defval: '' }
      );
      categoryRows = parseCategoryRows(rawCatRows, errors);
    }

    // Read `المنتجات` first; keep legacy `Products` / `Sample_6_Categories` read-only fallback
    productsSheetUsed =
      findSheetName(wb, [PRODUCTS_SHEET_NAME, 'Products', 'Sample_6_Categories']) ||
      wb.SheetNames.find((s) => s !== categoriesSheetUsed) ||
      null;

    if (!productsSheetUsed || !wb.Sheets[productsSheetUsed]) {
      if (categoryRows.length === 0) {
        errors.push(`لم يتم العثور على ورقة "${PRODUCTS_SHEET_NAME}" أو بيانات صالحة داخل الملف.`);
      }
      return { rows: [], categoryRows, productsSheetUsed: null, categoriesSheetUsed, errors, format };
    }

    rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets[productsSheetUsed],
      { defval: '' }
    );
  }

  const rows: ParsedExcelProductRow[] = [];

  for (let i = 0; i < rawRows.length; i += 1) {
    const row = rawRows[i];
    const excelRowNum = i + 2;

    const hasAnyValue = Object.values(row).some((val) => String(val ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const name = pick(row, [
      'اسم المنتج',
      'المنتج',
      'الاسم',
      'name',
      'product_name',
      'product',
    ]);
    const categoryName = pick(row, [
      'القسم',
      'التصنيف',
      'category_name',
      'category',
    ]);

    if (!name) {
      errors.push(`ورقة "${productsSheetUsed}" - الصف ${excelRowNum}: عمود "اسم المنتج" مطلوب.`);
      continue;
    }
    if (!categoryName) {
      errors.push(`ورقة "${productsSheetUsed}" - الصف ${excelRowNum} (${name}): عمود "القسم" مطلوب.`);
      continue;
    }

    const rawPriceStr = pick(row, ['السعر بعد', 'سعر البيع', 'السعر', 'sale_price', 'price']);
    const salePrice = parseLocalizedNumber(rawPriceStr);
    if (rawPriceStr && (salePrice === null || salePrice < 0)) {
      errors.push(
        `ورقة "${productsSheetUsed}" - الصف ${excelRowNum} (${name}): قيمة "السعر بعد" (${rawPriceStr}) غير صالحة.`
      );
      continue;
    }

    const beforePrice = parseLocalizedNumber(
      pick(row, ['السعر قبل', 'السعر قبل الخصم', 'سعر قبل الخصم', 'before_discount_price', 'compare_at_price'])
    );
    const costPrice = parseLocalizedNumber(
      pick(row, ['تكلفة الشراء', 'سعر التكلفة', 'التكلفة', 'cost_price'])
    );
    const stockQty = parseLocalizedNumber(
      pick(row, ['الكمية', 'المخزون', 'stock_quantity', 'stock'])
    );
    const sortOrderParsed = parseLocalizedNumber(
      pick(row, ['ترتيب الظهور', 'الترتيب', 'sort_order'])
    );

    // Collect image URLs across `رابط الصورة`, `صورة 2`, `صورة 3`, `صورة 4` (splitting `|` inside any slot)
    const imageCells = [
      pick(row, ['رابط الصورة', 'صورة 01', 'صوره 01', 'صورة 1', 'image_01', 'image_1', 'img1', 'image_url']),
      pick(row, ['صورة 2', 'صورة 02', 'صوره 02', 'image_02', 'image_2', 'img2']),
      pick(row, ['صورة 3', 'صورة 03', 'صوره 03', 'image_03', 'image_3', 'img3']),
      pick(row, ['صورة 4', 'صورة 04', 'صوره 04', 'image_04', 'image_4', 'img4']),
      pick(row, ['روابط الصور', 'الصور', 'images']),
    ];

    const allCandidates: string[] = [];
    for (const cell of imageCells) {
      if (cell) allCandidates.push(...splitImageTokens(cell));
    }

    const invalidImages = allCandidates.filter((u) => !isSafeMediaUrl(u));
    if (invalidImages.length > 0) {
      errors.push(
        `ورقة "${productsSheetUsed}" - الصف ${excelRowNum} (${name}): تم تجاهل ${invalidImages.length} رابط صورة غير آمن أو غير صالح.`
      );
    }
    const dedupedSafeImages: string[] = [];
    for (const u of allCandidates) {
      if (isSafeMediaUrl(u) && !dedupedSafeImages.includes(u)) {
        dedupedSafeImages.push(u);
      }
    }

    const specsRaw = pick(row, ['مواصفات إضافية', 'المواصفات', 'specs', 'extra_specs']);
    const specs = parseSpecsCell(specsRaw);

    const variantsRaw = pick(row, ['الخيارات المتعددة', 'الخيارات', 'المتغيرات', 'variants_json', 'variants']);
    const parsedVariants = parseVariantsCell(variantsRaw);
    let variants = parsedVariants.variants;

    // Legacy single-variant column fallback when `الخيارات المتعددة` is absent
    const vSize = pick(row, ['السعة / المقاس', 'المقاس', 'السعة', 'variant_size', 'size_or_capacity']);
    const vDim = pick(row, ['الأبعاد / الحجم', 'الأبعاد', 'الحجم', 'variant_dimensions', 'dimensions']);
    const vColor = pick(row, ['اللون', 'variant_color', 'color']);
    const vMaterial = pick(row, ['الخامة / المادة', 'الخامة', 'المادة', 'material', 'variant_material']);
    const vPrice = parseLocalizedNumber(pick(row, ['سعر الخيار', 'السعر للخيار', 'variant_price']));
    const vBefore = parseLocalizedNumber(pick(row, ['قبل الخصم للخيار', 'variant_before_discount']));

    if (variants.length === 0 && (vSize || vDim || vColor || vMaterial || vPrice)) {
      variants = [
        normalizeVariantObject(
          {
            id: 'v-1',
            size_or_capacity: vSize || undefined,
            dimensions: vDim || undefined,
            color: vColor || undefined,
            material: vMaterial || undefined,
            sale_price: vPrice && vPrice > 0 ? vPrice : salePrice ?? undefined,
            before_discount_price: vBefore && vBefore > 0 ? vBefore : undefined,
          },
          0
        ),
      ];
    }

    if (vMaterial && !specs['الخامة']) {
      specs['الخامة'] = vMaterial;
    }

    const featuredStr = pick(row, ['منتج مميز', 'مميز', 'is_featured', 'featured']);
    const activeStr = pick(row, ['متاح للعرض', 'نشط', 'is_active', 'active']);

    const rawCode = pick(row, [
      'كود المنتج',
      'الكود',
      'كود الصنف',
      'رمز الصنف',
      'الرمز',
      'product_code',
      'code',
      'sku',
      'item_code',
    ]);
    const normalizedCode = normalizeProductCode(rawCode);

    const branchName = pick(row, ['الفرع', 'النوع', 'branch_name', 'branch']);

    rows.push({
      product_code: normalizedCode || undefined,
      name,
      category_name: categoryName,
      branch_name: branchName || undefined,
      sale_price: salePrice ?? 0,
      before_discount_price: beforePrice && beforePrice > 0 ? beforePrice : undefined,
      cost_price: costPrice !== null && costPrice >= 0 ? costPrice : undefined,
      stock_quantity: Math.max(0, Math.round(stockQty ?? 0)),
      warranty: pick(row, ['الضمان', 'warranty']) || undefined,
      description:
        pick(row, ['الوصف', 'ملاحظات / الوصف', 'ملاحظات', 'notes', 'description']) || undefined,
      images: dedupedSafeImages.length > 0 ? dedupedSafeImages : undefined,
      is_featured: parseBooleanCell(featuredStr, false),
      is_active: parseBooleanCell(activeStr, true),
      sort_order: sortOrderParsed !== null ? Math.round(sortOrderParsed) : undefined,
      specs: Object.keys(specs).length > 0 ? specs : undefined,
      variants: variants.length > 0 ? variants : undefined,
    });
  }

  return { rows, categoryRows, productsSheetUsed, categoriesSheetUsed, errors, format };
}

export async function parseProductsExcelFile(file: File): Promise<ParsedExcelProductRow[]> {
  const result = await parseProductsSpreadsheetFile(file);
  if (result.rows.length === 0 && result.errors.length > 0) {
    throw new Error(result.errors.slice(0, 5).join(' | '));
  }
  return result.rows;
}

export interface ProductExportMeta {
  categories?: Category[];
  branches?: Branch[];
  costsByProductId?: Record<string, number>;
  categoryImages?: Record<string, string>;
  categoryMeta?: Record<string, CategoryMetaEntry>;
}

export function buildProductsExportRows(
  products: Product[],
  meta: ProductExportMeta = {}
): Record<string, unknown>[] {
  const catMap = new Map((meta.categories || []).map((c) => [c.id, c.name]));
  const brMap = new Map((meta.branches || []).map((b) => [b.id, b.name]));
  const costs = meta.costsByProductId || {};

  return products.map((p, idx) => {
    const imgs = getProductImages(p);
    const [img1, img2, img3, img4] = splitImagesAcrossFourSlots(imgs);
    const specs = getVisibleProductSpecs(p)
      .map((s) => `${s.key}: ${s.value}`)
      .join(' | ');
    const variants = getProductVariants(p);
    return {
      'كود المنتج': p.product_code || resolveDisplayProductCode(p) || '',
      'اسم المنتج': p.name,
      القسم: (p.category_id && catMap.get(p.category_id)) || '',
      الفرع: (p.branch_id && brMap.get(p.branch_id)) || '',
      'السعر قبل': getProductBeforeDiscountPrice(p) ?? '',
      'السعر بعد': p.sale_price,
      'تكلفة الشراء': costs[p.id] ?? '',
      الكمية: p.stock_quantity,
      'رابط الصورة': img1,
      'صورة 2': img2,
      'صورة 3': img3,
      'صورة 4': img4,
      الضمان: p.warranty || '',
      الوصف: p.description || '',
      'مواصفات إضافية': specs,
      'الخيارات المتعددة': serializeVariantsCell(variants),
      'ترتيب الظهور': p.sort_order ?? idx + 1,
      'منتج مميز': p.is_featured ? 'نعم' : 'لا',
      'متاح للعرض': p.is_active === false ? 'لا' : 'نعم',
    };
  });
}

export function buildCategoriesExportRows(
  categories: Category[] = STORE_CATEGORIES,
  meta: ProductExportMeta = {}
): Record<string, unknown>[] {
  const branches = meta.branches || [];
  const catImages = meta.categoryImages || {};
  const catMetaMap = meta.categoryMeta || {};
  const list = categories.length > 0 ? categories : STORE_CATEGORIES;

  return list.map((cat, idx) => {
    const catBranches = branches
      .filter((b) => b.category_id === cat.id && b.is_active !== false)
      .map((b) => b.name.trim())
      .filter(Boolean);
    const metaEntry = catMetaMap[cat.id] || catMetaMap[cat.slug] || {};
    const cardImage = catImages[cat.id] || catImages[cat.slug] || cat.image_url || '';
    const heroImage = metaEntry.hero_image_url || '';

    return {
      'اسم القسم': cat.name,
      'الفروع المتاحة': catBranches.join(' | '),
      'الجملة التسويقية': metaEntry.tagline || cat.tagline || '',
      الشارة: metaEntry.badge || '',
      الأيقونة: cat.icon_name || 'box',
      'لون التمييز': cat.accent_color || '#4A1525',
      'ترتيب الأولوية': cat.sort_order ?? idx + 1,
      'إظهار في الهيرو': cat.show_in_hero === false ? 'لا' : 'نعم',
      'مفعّل بالمتجر': cat.is_active === false ? 'لا' : 'نعم',
      'صورة الكارت': cardImage,
      'صورة الهيرو': heroImage,
    };
  });
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCatalogCsvWithBom(
  products: Product[],
  meta: ProductExportMeta = {}
): string {
  const rows = buildProductsExportRows(products, meta);
  const headers = [...PRODUCTS_COLUMNS_19];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export interface CatalogBackupManifestEntry {
  sku: string;
  product_id: string;
  name: string;
  category: string;
  image_slots: {
    '01': string | null;
    '02': string | null;
    '03': string | null;
    '04': string | null;
  };
  imgbb_urls: string[];
  all_images: string[];
}

export interface CatalogBackupManifest {
  generated_at: string;
  store: string;
  total_products: number;
  items: CatalogBackupManifestEntry[];
}

export function buildCatalogManifestJson(
  products: Product[],
  meta: ProductExportMeta = {}
): CatalogBackupManifest {
  const catMap = new Map((meta.categories || []).map((c) => [c.id, c.name]));
  const items: CatalogBackupManifestEntry[] = products.map((p) => {
    const imgs = getProductImages(p);
    const imgbbUrls = imgs.filter((u) => {
      try {
        const host = new URL(u).hostname.toLowerCase();
        return host === 'ibb.co' || host.endsWith('.ibb.co');
      } catch {
        return false;
      }
    });
    return {
      sku: p.product_code || resolveDisplayProductCode(p) || p.id,
      product_id: p.id,
      name: p.name,
      category: (p.category_id && catMap.get(p.category_id)) || '',
      image_slots: {
        '01': imgs[0] || null,
        '02': imgs[1] || null,
        '03': imgs[2] || null,
        '04': imgs[3] || null,
      },
      imgbb_urls: imgbbUrls,
      all_images: imgs,
    };
  });

  return {
    generated_at: new Date().toISOString(),
    store: 'AYA SALAH GALLERY',
    total_products: items.length,
    items,
  };
}

async function createTwoSheetWorkbook(
  XLSXModule: typeof XLSX,
  productRows: Record<string, unknown>[],
  categoryRows: Record<string, unknown>[]
): Promise<XLSX.WorkBook> {
  const wb = XLSXModule.utils.book_new();
  const productsWs = XLSXModule.utils.json_to_sheet(productRows, {
    header: [...PRODUCTS_COLUMNS_19],
  });
  const categoriesWs = XLSXModule.utils.json_to_sheet(categoryRows, {
    header: [...CATEGORIES_COLUMNS_11],
  });
  XLSXModule.utils.book_append_sheet(wb, productsWs, PRODUCTS_SHEET_NAME);
  XLSXModule.utils.book_append_sheet(wb, categoriesWs, CATEGORIES_SHEET_NAME);
  return wb;
}

export async function downloadProductsExcelTemplate(
  products: Product[] = [],
  meta: ProductExportMeta = {},
  filename = 'products-master.xlsx'
): Promise<void> {
  const XLSXModule = await import('xlsx');
  const targetCategories =
    meta.categories && meta.categories.length > 0 ? meta.categories : STORE_CATEGORIES;
  const productRows =
    products.length > 0
      ? buildProductsExportRows(products, meta)
      : buildSamplePerCategoryRows(targetCategories, meta.categoryImages || {});
  const categoryRows = buildCategoriesExportRows(targetCategories, meta);
  const wb = await createTwoSheetWorkbook(XLSXModule, productRows, categoryRows);
  XLSXModule.writeFile(wb, filename, { bookType: 'xlsx' });
}

export function downloadCatalogCsvFile(
  products: Product[],
  meta: ProductExportMeta = {},
  filename = 'aya-salah-catalog.csv'
): void {
  const csvWithBom = buildCatalogCsvWithBom(products, meta);
  const blob = new Blob([csvWithBom], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface SampleSeedProductItem {
  product_code: string;
  name: string;
  category: Category;
  sale_price: number;
  before_discount_price: number;
  cost_price: number;
  stock_quantity: number;
  warranty: string;
  description: string;
  images: string[];
  is_featured: boolean;
  is_active: boolean;
  material: string;
  specs: Record<string, string>;
  specs_text: string;
  variants: ProductVariant[];
}

export function buildSampleProductPayloads(
  categories: Category[] = STORE_CATEGORIES,
  categoryImageOverrides: Record<string, string> = {}
): SampleSeedProductItem[] {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '';
  const fallbackImgUrl = origin ? `${origin}/header-1.jpeg` : '/header-1.jpeg';
  const fallbackLogoUrl = origin ? `${origin}/logo.jpeg` : '/logo.jpeg';

  const sampleSpecsBySlug: Record<
    string,
    {
      codeSuffix: string;
      name: string;
      price: number;
      before: number;
      cost: number;
      warranty: string;
      desc: string;
      material: string;
      specsObj: Record<string, string>;
      variants: ProductVariant[];
    }
  > = {
    vacuums: {
      codeSuffix: '01',
      name: 'مكنسة كهربائية لاسلكية قوية 450 وات (نموذج تجريبي)',
      price: 4950,
      before: 5750,
      cost: 3900,
      warranty: 'ضمان عامين',
      desc: 'منتج تجريبي قابل للتعديل أو الحذف — مكنسة كهربائية بقوة شفط عالية وفلتر HEPA متعدد المراحل مناسبة للسجاد والأرضيات الصلبة.',
      material: 'ألمنيوم وبلاستيك ABS مقاوم للصدمات',
      specsObj: {
        القدرة: '450 وات',
        البطارية: 'حتى 50 دقيقة',
        السعة: '0.8 لتر',
        'نوع السجل': 'منتج تجريبي (نموذج)',
      },
      variants: [
        {
          id: 'v-1',
          size_or_capacity: '0.8 لتر',
          dimensions: '118×25×22 سم',
          color: 'رمادي ميتاليك',
          material: 'ألمنيوم + ABS',
          sale_price: 4950,
          before_discount_price: 5750,
        },
        {
          id: 'v-2',
          size_or_capacity: '1.2 لتر برو',
          dimensions: '122×26×24 سم',
          color: 'أسود مطفي',
          material: 'ألمنيوم + ABS',
          sale_price: 5650,
          before_discount_price: 6400,
        },
      ],
    },
    'coffee-makers': {
      codeSuffix: '02',
      name: 'ماكينة قهوة وإسبريسو أوتوماتيك 15 بار (نموذج تجريبي)',
      price: 6800,
      before: 7900,
      cost: 5350,
      warranty: 'ضمان عامين',
      desc: 'منتج تجريبي قابل للتعديل أو الحذف — ماكينة قهوة احترافية بخزان مياه قابل للإزالة وفوهة تبخير للحليب.',
      material: 'ستانلس ستيل 304',
      specsObj: {
        الضغط: '15 بار',
        القدرة: '1350 وات',
        الخزان: '1.5 لتر',
        'نوع السجل': 'منتج تجريبي (نموذج)',
      },
      variants: [
        {
          id: 'v-1',
          size_or_capacity: '1.5 لتر',
          dimensions: '31×22×29 سم',
          color: 'فضي ستانلس',
          material: 'ستانلس ستيل 304',
          sale_price: 6800,
          before_discount_price: 7900,
        },
        {
          id: 'v-2',
          size_or_capacity: '1.8 لتر بمطحنة',
          dimensions: '35×26×32 سم',
          color: 'أسود وذهبي',
          material: 'ستانلس ستيل 304',
          sale_price: 8950,
          before_discount_price: 10200,
        },
      ],
    },
    steamers: {
      codeSuffix: '03',
      name: 'مكواة بخار عمودية سريعة التسخين 2000 وات (نموذج تجريبي)',
      price: 3250,
      before: 3800,
      cost: 2500,
      warranty: 'ضمان عام',
      desc: 'منتج تجريبي قابل للتعديل أو الحذف — مكواة بخار عمودية للملابس والستائر بتدفق بخار مستمر وتسخين خلال 35 ثانية.',
      material: 'رأس سيراميك مقاوم للالتصاق',
      specsObj: {
        القدرة: '2000 وات',
        الخزان: '2 لتر',
        'زمن التسخين': '35 ثانية',
        'نوع السجل': 'منتج تجريبي (نموذج)',
      },
      variants: [
        {
          id: 'v-1',
          size_or_capacity: '2 لتر',
          dimensions: '165×34×26 سم',
          color: 'أبيض لؤلؤي',
          material: 'رأس سيراميك + هيكل ABS',
          sale_price: 3250,
          before_discount_price: 3800,
        },
        {
          id: 'v-2',
          size_or_capacity: '2.5 لتر ستاند مزدوج',
          dimensions: '170×36×28 سم',
          color: 'عنابي داكن',
          material: 'رأس ستانلس + هيكل مقوى',
          sale_price: 3890,
          before_discount_price: 4450,
        },
      ],
    },
    'air-fryers': {
      codeSuffix: '04',
      name: 'قلاية هوائية ديجيتال صحية 8 لتر (نموذج تجريبي)',
      price: 4390,
      before: 5200,
      cost: 3450,
      warranty: 'ضمان عامين',
      desc: 'منتج تجريبي قابل للتعديل أو الحذف — قلاية هوائية بشاشة لمس و8 برامج طهي مسبقة لطهي صحي بأقل نسبة زيت.',
      material: 'تيفال جرانيت غير لاصق آمن غذائياً',
      specsObj: {
        القدرة: '1800 وات',
        السعة: '8 لتر',
        'عدد البرامج': '8 برامج',
        'نوع السجل': 'منتج تجريبي (نموذج)',
      },
      variants: [
        {
          id: 'v-1',
          size_or_capacity: '6 لتر',
          dimensions: '33×28×30 سم',
          color: 'أسود لامع',
          material: 'جرانيت غير لاصق',
          sale_price: 3790,
          before_discount_price: 4450,
        },
        {
          id: 'v-2',
          size_or_capacity: '8 لتر نافذة رؤية',
          dimensions: '36×31×33 سم',
          color: 'أسود ميتاليك',
          material: 'جرانيت غير لاصق + زجاج حراري',
          sale_price: 4390,
          before_discount_price: 5200,
        },
      ],
    },
    'pressure-cookers': {
      codeSuffix: '05',
      name: 'حلة ضغط كهربائية متعددة الوظائف 6 لتر (نموذج تجريبي)',
      price: 3950,
      before: 4600,
      cost: 3100,
      warranty: 'ضمان عامين',
      desc: 'منتج تجريبي قابل للتعديل أو الحذف — حلة ضغط كهربائية بـ12 برنامج طهي وأنظمة أمان متعددة وسهلة التنظيف.',
      material: 'ستانلس ستيل 304 غير قابل للصدأ',
      specsObj: {
        القدرة: '1000 وات',
        السعة: '6 لتر',
        الأمان: '9 مستويات حماية',
        'نوع السجل': 'منتج تجريبي (نموذج)',
      },
      variants: [
        {
          id: 'v-1',
          size_or_capacity: '6 لتر',
          dimensions: '33×32×31 سم',
          color: 'فضي ستانلس',
          material: 'ستانلس ستيل 304',
          sale_price: 3950,
          before_discount_price: 4600,
        },
        {
          id: 'v-2',
          size_or_capacity: '8 لتر عائلي',
          dimensions: '36×35×34 سم',
          color: 'أسود وستانلس',
          material: 'ستانلس ستيل 304',
          sale_price: 4750,
          before_discount_price: 5450,
        },
      ],
    },
    'food-processors': {
      codeSuffix: '06',
      name: 'عجان وخلاط وكبة محضر طعام متكامل 1500 وات (نموذج تجريبي)',
      price: 6250,
      before: 7400,
      cost: 4950,
      warranty: 'ضمان عامين',
      desc: 'منتج تجريبي قابل للتعديل أو الحذف — محضر طعام متكامل يجمع العجان والخلاط والكبة ومفرمة اللحم في جهاز واحد عملي.',
      material: 'وعاء ستانلس ستيل 304 وشفرات تيتانيوم',
      specsObj: {
        القدرة: '1500 وات',
        السعة: '6.5 لتر',
        السرعات: '6 سرعات + نبض',
        'نوع السجل': 'منتج تجريبي (نموذج)',
      },
      variants: [
        {
          id: 'v-1',
          size_or_capacity: '5.5 لتر',
          dimensions: '38×23×31 سم',
          color: 'فضي',
          material: 'ستانلس ستيل 304',
          sale_price: 5490,
          before_discount_price: 6400,
        },
        {
          id: 'v-2',
          size_or_capacity: '6.5 لتر متكامل',
          dimensions: '42×25×34 سم',
          color: 'أسود وذهبي',
          material: 'ستانلس ستيل 304 + تيتانيوم',
          sale_price: 6250,
          before_discount_price: 7400,
        },
      ],
    },
  };

  const targetCategories = categories.length > 0 ? categories : STORE_CATEGORIES;

  return targetCategories.map((cat, idx) => {
    const slugKey = (cat.slug || '').trim().toLowerCase();
    const preset = sampleSpecsBySlug[slugKey] || {
      codeSuffix: String(idx + 1).padStart(2, '0'),
      name: `منتج تجريبي - ${cat.name} (نموذج تجريبي)`,
      price: 2500,
      before: 2950,
      cost: 1950,
      warranty: 'ضمان عام',
      desc: `منتج تجريبي قابل للتعديل أو الحذف لقسم ${cat.name}.`,
      material: 'خامات أصلية عالية الجودة',
      specsObj: {
        الحالة: 'جديد',
        'بلد المنشأ': 'أصلي مضمون',
        'نوع السجل': 'منتج تجريبي (نموذج)',
      },
      variants: [
        {
          id: 'v-1',
          size_or_capacity: 'مقاس قياسي',
          dimensions: '30×25×20 سم',
          color: 'أسود',
          material: 'خامات عالية الجودة',
          sale_price: 2500,
          before_discount_price: 2950,
        },
      ],
    };

    const overrideUrl = (
      categoryImageOverrides[cat.id] ||
      categoryImageOverrides[cat.slug] ||
      ''
    ).trim();
    const primarySafeImg = isSafeMediaUrl(overrideUrl) ? overrideUrl : fallbackImgUrl;
    const images = [primarySafeImg, fallbackLogoUrl].filter(
      (url, i, arr) => isSafeMediaUrl(url) && arr.indexOf(url) === i
    );

    const specs_text = Object.entries(preset.specsObj)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' | ');

    return {
      product_code: `ASG-DEMO-${preset.codeSuffix}`,
      name: preset.name,
      category: cat,
      sale_price: preset.price,
      before_discount_price: preset.before,
      cost_price: preset.cost,
      stock_quantity: 12,
      warranty: preset.warranty,
      description: preset.desc,
      images,
      is_featured: idx < 2,
      is_active: true,
      material: preset.material,
      specs: preset.specsObj,
      specs_text,
      variants: preset.variants,
    };
  });
}

export function buildSamplePerCategoryRows(
  categories: Category[] = STORE_CATEGORIES,
  categoryImageOverrides: Record<string, string> = {}
): Record<string, unknown>[] {
  return buildSampleProductPayloads(categories, categoryImageOverrides).map((item, idx) => {
    const [img1, img2, img3, img4] = splitImagesAcrossFourSlots(item.images);
    return {
      'كود المنتج': item.product_code,
      'اسم المنتج': item.name,
      القسم: item.category.name,
      الفرع: '',
      'السعر قبل': item.before_discount_price,
      'السعر بعد': item.sale_price,
      'تكلفة الشراء': item.cost_price,
      الكمية: item.stock_quantity,
      'رابط الصورة': img1,
      'صورة 2': img2,
      'صورة 3': img3,
      'صورة 4': img4,
      الضمان: item.warranty,
      الوصف: item.description,
      'مواصفات إضافية': item.specs_text,
      'الخيارات المتعددة': serializeVariantsCell(item.variants),
      'ترتيب الظهور': idx + 1,
      'منتج مميز': item.is_featured ? 'نعم' : 'لا',
      'متاح للعرض': item.is_active ? 'نعم' : 'لا',
    };
  });
}

export async function downloadSamplePerCategoryExcel(
  categories: Category[] = STORE_CATEGORIES,
  categoryImageOverrides: Record<string, string> = {},
  meta: Omit<ProductExportMeta, 'categories' | 'categoryImages'> = {}
): Promise<void> {
  const XLSXModule = await import('xlsx');
  const targetCategories = categories.length > 0 ? categories : STORE_CATEGORIES;
  const productRows = buildSamplePerCategoryRows(targetCategories, categoryImageOverrides);
  const categoryRows = buildCategoriesExportRows(targetCategories, {
    ...meta,
    categories: targetCategories,
    categoryImages: categoryImageOverrides,
  });
  const wb = await createTwoSheetWorkbook(XLSXModule, productRows, categoryRows);
  XLSXModule.writeFile(wb, 'aya-salah-gallery-sample-6-categories.xlsx', { bookType: 'xlsx' });
}
