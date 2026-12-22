import * as XLSX from 'xlsx';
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
  specs?: Record<string, string>;
  variants?: ProductVariant[];
}

export interface ParsedSpreadsheetResult {
  rows: ParsedExcelProductRow[];
  errors: string[];
  format: 'xlsx' | 'xls' | 'csv' | 'unknown';
}

export function isSupportedSpreadsheetFile(file: File): boolean {
  const name = (file.name || '').trim().toLowerCase();
  return name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv');
}

function parseSpecsCell(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!raw || !raw.trim()) return result;
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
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
    .split(/[|\n]+/)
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

function parseVariantsCell(raw: string): ProductVariant[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();
  try {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v) => v && typeof v === 'object')
      .map((v, idx) => ({
        id: String((v as Record<string, unknown>).id || `v-${idx + 1}`),
        size_or_capacity: (v as Record<string, unknown>).size_or_capacity
          ? String((v as Record<string, unknown>).size_or_capacity).trim()
          : undefined,
        dimensions: (v as Record<string, unknown>).dimensions
          ? String((v as Record<string, unknown>).dimensions).trim()
          : undefined,
        color: (v as Record<string, unknown>).color
          ? String((v as Record<string, unknown>).color).trim()
          : undefined,
        material: (v as Record<string, unknown>).material
          ? String((v as Record<string, unknown>).material).trim()
          : undefined,
        label: (v as Record<string, unknown>).label
          ? String((v as Record<string, unknown>).label).trim()
          : undefined,
        sale_price:
          parseLocalizedNumber((v as Record<string, unknown>).sale_price) ?? undefined,
        before_discount_price:
          parseLocalizedNumber((v as Record<string, unknown>).before_discount_price) ?? undefined,
      }));
  } catch {
    return [];
  }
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
    obj[RESERVED_VARIANTS_KEY] = JSON.stringify(variants);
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
  // Handle UTF-16LE / UTF-16BE BOM from legacy Windows Excel Unicode exports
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
  // Fallback for legacy Arabic Windows-1256 CSV exports from older Excel versions
  try {
    return new TextDecoder('windows-1256', { fatal: false })
      .decode(buffer)
      .replace(/^\uFEFF/, '');
  } catch {
    return stripped;
  }
}

function detectCsvDelimiter(csvText: string): string {
  const firstLine = csvText.split(/\r?\n/, 1)[0] || '';
  const counts: [string, number][] = [
    [',', (firstLine.match(/,/g) || []).length],
    [';', (firstLine.match(/;/g) || []).length],
    ['\t', (firstLine.match(/\t/g) || []).length],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

export async function parseProductsSpreadsheetFile(file: File): Promise<ParsedSpreadsheetResult> {
  const format = detectSpreadsheetFormat(file.name);
  if (format === 'unknown') {
    return {
      rows: [],
      errors: ['صيغة الملف غير مدعومة. يرجى رفع ملف Excel (.xlsx أو .xls) أو CSV (.csv).'],
      format,
    };
  }

  const buf = await file.arrayBuffer();
  let wb: XLSX.WorkBook;
  try {
    if (format === 'csv') {
      const csvText = decodeCsvBytesSafely(buf);
      const sep = detectCsvDelimiter(csvText);
      wb = XLSX.read(csvText, { type: 'string', FS: sep, raw: false });
    } else {
      wb = XLSX.read(buf, { type: 'array', codepage: 65001, raw: false });
    }
  } catch (err) {
    return {
      rows: [],
      errors: [`تعذر قراءة الملف (${file.name}): ${(err as Error).message || 'ملف تالف أو غير صالح'}`],
      format,
    };
  }

  const sheetName = wb.SheetNames[0];
  if (!sheetName) {
    return { rows: [], errors: ['ملف البيانات فارغ ولا يحتوي على أوراق عمل.'], format };
  }
  const ws = wb.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  if (rawRows.length === 0) {
    return { rows: [], errors: ['لا توجد صفوف منتجات داخل الورقة الأولى.'], format };
  }

  const normalizeHeader = (h: string): string =>
    h
      .replace(/^\uFEFF/, '')
      .trim()
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ');

  const pick = (row: Record<string, unknown>, keys: string[]): string => {
    const normalizedKeys = keys.map(normalizeHeader);
    for (const nk of normalizedKeys) {
      for (const rk of Object.keys(row)) {
        if (normalizeHeader(rk) === nk) {
          return String(row[rk] ?? '').trim();
        }
      }
    }
    return '';
  };

  const rows: ParsedExcelProductRow[] = [];
  const errors: string[] = [];

  for (let i = 0; i < rawRows.length; i += 1) {
    const row = rawRows[i];
    const excelRowNum = i + 2; // Row 1 is headers

    // Skip completely empty trailing rows
    const hasAnyValue = Object.values(row).some((val) => String(val ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const name = pick(row, [
      'المنتج',
      'اسم المنتج',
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
      errors.push(`الصف ${excelRowNum}: عمود "المنتج" مطلوب ولا يمكن تركه فارغاً.`);
      continue;
    }
    if (!categoryName) {
      errors.push(`الصف ${excelRowNum} (${name}): عمود "القسم" مطلوب ولا يمكن تركه فارغاً.`);
      continue;
    }

    const rawPriceStr = pick(row, ['سعر البيع', 'السعر', 'sale_price', 'price']);
    const salePrice = parseLocalizedNumber(rawPriceStr);
    if (rawPriceStr && (salePrice === null || salePrice < 0)) {
      errors.push(`الصف ${excelRowNum} (${name}): سعر البيع "${rawPriceStr}" غير صالح.`);
      continue;
    }

    const beforePrice = parseLocalizedNumber(
      pick(row, ['السعر قبل الخصم', 'سعر قبل الخصم', 'before_discount_price', 'compare_at_price'])
    );
    const costPrice = parseLocalizedNumber(
      pick(row, ['سعر التكلفة', 'التكلفة', 'cost_price'])
    );
    const stockQty = parseLocalizedNumber(
      pick(row, ['الكمية', 'المخزون', 'stock_quantity', 'stock'])
    );

    // Collect ordered image slots 01..04 plus combined images column
    const slotImages = [
      pick(row, ['صورة 01', 'صوره 01', 'صورة 1', 'image_01', 'image_1', 'img1']),
      pick(row, ['صورة 02', 'صوره 02', 'صورة 2', 'image_02', 'image_2', 'img2']),
      pick(row, ['صورة 03', 'صوره 03', 'صورة 3', 'image_03', 'image_3', 'img3']),
      pick(row, ['صورة 04', 'صوره 04', 'صورة 4', 'image_04', 'image_4', 'img4']),
    ].filter(Boolean);

    const imgRaw = pick(row, ['روابط الصور', 'الصور', 'images', 'image_url']);
    const combinedRawImages = imgRaw
      ? imgRaw
          .split(/[\n,|]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const allCandidates = [...slotImages, ...combinedRawImages];
    const invalidImages = allCandidates.filter((u) => !isSafeMediaUrl(u));
    if (invalidImages.length > 0) {
      errors.push(
        `الصف ${excelRowNum} (${name}): تم تجاهل ${invalidImages.length} رابط صورة غير آمن أو غير صالح.`
      );
    }
    const dedupedSafeImages: string[] = [];
    for (const u of allCandidates) {
      if (isSafeMediaUrl(u) && !dedupedSafeImages.includes(u)) {
        dedupedSafeImages.push(u);
      }
    }

    const specsRaw = pick(row, ['المواصفات', 'مواصفات إضافية', 'specs', 'extra_specs']);
    const specs = parseSpecsCell(specsRaw);

    const variantsRaw = pick(row, ['الخيارات', 'المتغيرات', 'variants_json', 'variants']);
    let variants = parseVariantsCell(variantsRaw);

    const vSize = pick(row, ['السعة / المقاس', 'المقاس', 'السعة', 'variant_size', 'size_or_capacity']);
    const vDim = pick(row, ['الأبعاد / الحجم', 'الأبعاد', 'الحجم', 'variant_dimensions', 'dimensions']);
    const vColor = pick(row, ['اللون', 'variant_color', 'color']);
    const vMaterial = pick(row, ['الخامة / المادة', 'الخامة', 'المادة', 'material', 'variant_material']);
    const vPrice = parseLocalizedNumber(
      pick(row, ['سعر الخيار', 'السعر للخيار', 'variant_price'])
    );
    const vBefore = parseLocalizedNumber(
      pick(row, ['قبل الخصم للخيار', 'variant_before_discount'])
    );

    if (variants.length === 0 && (vSize || vDim || vColor || vMaterial || vPrice)) {
      variants = [
        {
          id: 'v-1',
          size_or_capacity: vSize || undefined,
          dimensions: vDim || undefined,
          color: vColor || undefined,
          material: vMaterial || undefined,
          sale_price: vPrice && vPrice > 0 ? vPrice : salePrice ?? undefined,
          before_discount_price: vBefore && vBefore > 0 ? vBefore : undefined,
        },
      ];
    }

    if (vMaterial && !specs['الخامة']) {
      specs['الخامة'] = vMaterial;
    }

    const featuredStr = pick(row, ['مميز', 'is_featured', 'featured']).toLowerCase();
    const activeStr = pick(row, ['نشط', 'is_active', 'active']).toLowerCase();
    const isActive =
      activeStr === ''
        ? true
        : !['0', 'false', 'no', 'لا', 'مخفي', 'غير نشط'].includes(activeStr);

    const rawCode = pick(row, [
      'الكود',
      'كود المنتج',
      'كود الصنف',
      'رمز الصنف',
      'الرمز',
      'product_code',
      'code',
      'sku',
      'item_code',
    ]);
    const normalizedCode = normalizeProductCode(rawCode);

    rows.push({
      product_code: normalizedCode || undefined,
      name,
      category_name: categoryName,
      branch_name: pick(row, ['الفرع', 'النوع', 'branch_name', 'branch']) || undefined,
      sale_price: salePrice ?? 0,
      before_discount_price: beforePrice && beforePrice > 0 ? beforePrice : undefined,
      cost_price: costPrice && costPrice >= 0 ? costPrice : undefined,
      stock_quantity: Math.max(0, Math.round(stockQty ?? 0)),
      warranty: pick(row, ['الضمان', 'warranty']) || undefined,
      description:
        pick(row, ['ملاحظات / الوصف', 'ملاحظات', 'الوصف', 'notes', 'description']) || undefined,
      images: dedupedSafeImages.length > 0 ? dedupedSafeImages : undefined,
      is_featured: ['1', 'true', 'yes', 'نعم', 'مميز'].includes(featuredStr),
      is_active: isActive,
      specs: Object.keys(specs).length > 0 ? specs : undefined,
      variants: variants.length > 0 ? variants : undefined,
    });
  }

  return { rows, errors, format };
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
}

export function buildProductsExportRows(
  products: Product[],
  meta: ProductExportMeta = {}
): Record<string, unknown>[] {
  const catMap = new Map((meta.categories || []).map((c) => [c.id, c.name]));
  const brMap = new Map((meta.branches || []).map((b) => [b.id, b.name]));
  const costs = meta.costsByProductId || {};

  return products.map((p) => {
    const imgs = getProductImages(p);
    const specs = getVisibleProductSpecs(p)
      .map((s) => `${s.key}: ${s.value}`)
      .join(' | ');
    const variants = getProductVariants(p);
    const firstVar = variants[0];
    return {
      الكود: p.product_code || resolveDisplayProductCode(p) || '',
      القسم: (p.category_id && catMap.get(p.category_id)) || '',
      المنتج: p.name,
      الفرع: (p.branch_id && brMap.get(p.branch_id)) || '',
      'سعر البيع': p.sale_price,
      'السعر قبل الخصم': getProductBeforeDiscountPrice(p) || '',
      'سعر التكلفة': costs[p.id] ?? '',
      الكمية: p.stock_quantity,
      الضمان: p.warranty || '',
      'ملاحظات / الوصف': p.description || '',
      'صورة 01': imgs[0] || '',
      'صورة 02': imgs[1] || '',
      'صورة 03': imgs[2] || '',
      'صورة 04': imgs[3] || '',
      'روابط الصور': imgs.join(' | '),
      مميز: p.is_featured ? 'نعم' : 'لا',
      نشط: p.is_active === false ? 'لا' : 'نعم',
      الخامة: firstVar?.material || '',
      'السعة / المقاس': firstVar?.size_or_capacity || '',
      الأبعاد: firstVar?.dimensions || '',
      اللون: firstVar?.color || '',
      'سعر الخيار': firstVar?.sale_price ?? '',
      'قبل الخصم للخيار': firstVar?.before_discount_price ?? '',
      المواصفات: specs,
      variants_json: variants.length > 0 ? JSON.stringify(variants) : '',
      variants_count: variants.length,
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
  const headers =
    rows.length > 0
      ? Object.keys(rows[0])
      : [
          'الكود',
          'القسم',
          'المنتج',
          'الفرع',
          'سعر البيع',
          'السعر قبل الخصم',
          'سعر التكلفة',
          'الكمية',
          'الضمان',
          'ملاحظات / الوصف',
          'صورة 01',
          'صورة 02',
          'صورة 03',
          'صورة 04',
          'روابط الصور',
        ];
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

export function downloadProductsExcelTemplate(
  products: Product[] = [],
  meta: ProductExportMeta = {},
  filename = 'products-master.xlsx'
): void {
  const rows =
    products.length > 0
      ? buildProductsExportRows(products, meta)
      : buildSamplePerCategoryRows(meta.categories || STORE_CATEGORIES);

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Products');
  XLSX.writeFile(wb, filename, { bookType: 'xlsx' });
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
  return buildSampleProductPayloads(categories, categoryImageOverrides).map((item) => {
    const first = item.variants[0];
    return {
      الكود: item.product_code,
      القسم: item.category.name,
      المنتج: item.name,
      الفرع: '',
      'سعر البيع': item.sale_price,
      'السعر قبل الخصم': item.before_discount_price,
      'سعر التكلفة': item.cost_price,
      الكمية: item.stock_quantity,
      الضمان: item.warranty,
      'ملاحظات / الوصف': item.description,
      'صورة 01': item.images[0] || '',
      'صورة 02': item.images[1] || '',
      'صورة 03': item.images[2] || '',
      'صورة 04': item.images[3] || '',
      'روابط الصور': item.images.join(' | '),
      مميز: item.is_featured ? 'نعم' : 'لا',
      نشط: item.is_active ? 'نعم' : 'لا',
      الخامة: item.material,
      'السعة / المقاس': first?.size_or_capacity || '',
      الأبعاد: first?.dimensions || '',
      اللون: first?.color || '',
      'سعر الخيار': first?.sale_price ?? item.sale_price,
      'قبل الخصم للخيار': first?.before_discount_price ?? item.before_discount_price,
      المواصفات: item.specs_text,
      variants_json: JSON.stringify(item.variants),
      variants_count: item.variants.length,
    };
  });
}

export function downloadSamplePerCategoryExcel(
  categories: Category[] = STORE_CATEGORIES,
  categoryImageOverrides: Record<string, string> = {}
): void {
  const rows = buildSamplePerCategoryRows(categories, categoryImageOverrides);
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sample_6_Categories');
  XLSX.writeFile(wb, 'aya-salah-gallery-sample-6-categories.xlsx');
}
