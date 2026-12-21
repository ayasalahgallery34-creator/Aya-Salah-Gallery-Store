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
import { normalizeProductCode } from './productCode';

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

export async function parseProductsExcelFile(file: File): Promise<ParsedExcelProductRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) throw new Error('ملف الإكسل فارغ');
  const ws = wb.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });

  const pick = (row: Record<string, unknown>, keys: string[]): string => {
    for (const k of keys) {
      for (const rk of Object.keys(row)) {
        if (rk.trim().toLowerCase() === k.toLowerCase()) {
          return String(row[rk] ?? '').trim();
        }
      }
    }
    return '';
  };

  const rows: ParsedExcelProductRow[] = [];
  for (const row of rawRows) {
    const name = pick(row, ['name', 'اسم المنتج', 'الاسم', 'product_name']);
    if (!name) continue;
    const salePrice = parseLocalizedNumber(
      pick(row, ['sale_price', 'السعر', 'سعر البيع', 'price'])
    );
    const beforePrice = parseLocalizedNumber(
      pick(row, ['before_discount_price', 'compare_at_price', 'السعر قبل الخصم', 'سعر قبل الخصم'])
    );
    const costPrice = parseLocalizedNumber(
      pick(row, ['cost_price', 'سعر التكلفة', 'التكلفة'])
    );
    const stockQty = parseLocalizedNumber(
      pick(row, ['stock_quantity', 'الكمية', 'المخزون', 'stock'])
    );
    const imgRaw = pick(row, ['images', 'الصور', 'روابط الصور', 'image_url']);
    const images = imgRaw
      ? imgRaw
          .split(/[\n,|]+/)
          .map((s) => s.trim())
          .filter(isSafeMediaUrl)
      : [];

    const specsRaw = pick(row, ['specs', 'extra_specs', 'المواصفات', 'مواصفات إضافية']);
    const specs = parseSpecsCell(specsRaw);

    const variantsRaw = pick(row, ['variants_json', 'variants', 'الخيارات', 'المتغيرات']);
    let variants = parseVariantsCell(variantsRaw);

    // Optional single-variant fallback columns for simple spreadsheets
    const vSize = pick(row, ['variant_size', 'size_or_capacity', 'السعة / المقاس', 'المقاس', 'السعة']);
    const vDim = pick(row, ['variant_dimensions', 'dimensions', 'الأبعاد / الحجم', 'الأبعاد', 'الحجم']);
    const vColor = pick(row, ['variant_color', 'color', 'اللون']);
    const vMaterial = pick(row, ['material', 'variant_material', 'الخامة / المادة', 'الخامة', 'المادة']);
    const vPrice = parseLocalizedNumber(
      pick(row, ['variant_price', 'السعر للخيار', 'سعر الخيار'])
    );
    const vBefore = parseLocalizedNumber(
      pick(row, ['variant_before_discount', 'قبل الخصم للخيار'])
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

    const featuredStr = pick(row, ['is_featured', 'مميز', 'featured']).toLowerCase();
    const activeStr = pick(row, ['is_active', 'نشط', 'active']).toLowerCase();
    const isActive =
      activeStr === ''
        ? true
        : !['0', 'false', 'no', 'لا', 'مخفي', 'غير نشط'].includes(activeStr);

    const rawCode = pick(row, [
      'product_code',
      'code',
      'sku',
      'item_code',
      'الكود',
      'كود المنتج',
      'كود الصنف',
      'رمز الصنف',
      'الرمز',
    ]);
    const normalizedCode = normalizeProductCode(rawCode);

    rows.push({
      product_code: normalizedCode || undefined,
      name,
      category_name: pick(row, ['category_name', 'category', 'القسم', 'التصنيف']) || undefined,
      branch_name: pick(row, ['branch_name', 'branch', 'الفرع', 'النوع']) || undefined,
      sale_price: salePrice ?? 0,
      before_discount_price: beforePrice && beforePrice > 0 ? beforePrice : undefined,
      cost_price: costPrice && costPrice >= 0 ? costPrice : undefined,
      stock_quantity: Math.max(0, Math.round(stockQty ?? 0)),
      warranty: pick(row, ['warranty', 'الضمان']) || undefined,
      description: pick(row, ['description', 'الوصف']) || undefined,
      images: images.length > 0 ? images : undefined,
      is_featured: ['1', 'true', 'yes', 'نعم', 'مميز'].includes(featuredStr),
      is_active: isActive,
      specs: Object.keys(specs).length > 0 ? specs : undefined,
      variants: variants.length > 0 ? variants : undefined,
    });
  }

  return rows;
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
    const specs = getVisibleProductSpecs(p)
      .map((s) => `${s.key}: ${s.value}`)
      .join(' | ');
    const variants = getProductVariants(p);
    const firstVar = variants[0];
    return {
      product_code: p.product_code || '',
      name: p.name,
      category_name: (p.category_id && catMap.get(p.category_id)) || '',
      branch_name: (p.branch_id && brMap.get(p.branch_id)) || '',
      sale_price: p.sale_price,
      before_discount_price: getProductBeforeDiscountPrice(p) || '',
      cost_price: costs[p.id] ?? '',
      stock_quantity: p.stock_quantity,
      warranty: p.warranty || '',
      description: p.description || '',
      images: getProductImages(p).join(' | '),
      is_featured: p.is_featured ? 'نعم' : 'لا',
      is_active: p.is_active === false ? 'لا' : 'نعم',
      material: firstVar?.material || '',
      variant_size: firstVar?.size_or_capacity || '',
      variant_dimensions: firstVar?.dimensions || '',
      variant_color: firstVar?.color || '',
      variant_price: firstVar?.sale_price ?? '',
      variant_before_discount: firstVar?.before_discount_price ?? '',
      specs,
      variants_json: variants.length > 0 ? JSON.stringify(variants) : '',
      variants_count: variants.length,
    };
  });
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
  XLSX.writeFile(wb, filename);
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
      product_code: item.product_code,
      name: item.name,
      category_name: item.category.name,
      branch_name: '',
      sale_price: item.sale_price,
      before_discount_price: item.before_discount_price,
      cost_price: item.cost_price,
      stock_quantity: item.stock_quantity,
      warranty: item.warranty,
      description: item.description,
      images: item.images.join(' | '),
      is_featured: item.is_featured ? 'نعم' : 'لا',
      is_active: item.is_active ? 'نعم' : 'لا',
      material: item.material,
      variant_size: first?.size_or_capacity || '',
      variant_dimensions: first?.dimensions || '',
      variant_color: first?.color || '',
      variant_price: first?.sale_price ?? item.sale_price,
      variant_before_discount: first?.before_discount_price ?? item.before_discount_price,
      specs: item.specs_text,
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
