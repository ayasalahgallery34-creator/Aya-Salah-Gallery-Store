import * as XLSX from 'xlsx';
import type { Product } from '../types';
import {
  getProductBeforeDiscountPrice,
  getProductVariants,
  getVisibleProductSpecs,
  parseLocalizedNumber,
} from './pricing';
import { getProductImages } from './productMedia';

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
          .filter((s) => s.startsWith('https://') || s.startsWith('http://') || s.startsWith('/'))
      : [];

    const featuredStr = pick(row, ['is_featured', 'مميز', 'featured']).toLowerCase();
    rows.push({
      product_code: pick(row, ['product_code', 'code', 'الكود', 'كود المنتج']) || undefined,
      name,
      category_name: pick(row, ['category', 'category_name', 'القسم', 'التصنيف']) || undefined,
      branch_name: pick(row, ['branch', 'branch_name', 'الفرع', 'النوع']) || undefined,
      sale_price: salePrice ?? 0,
      before_discount_price: beforePrice && beforePrice > 0 ? beforePrice : undefined,
      cost_price: costPrice && costPrice >= 0 ? costPrice : undefined,
      stock_quantity: Math.max(0, Math.round(stockQty ?? 0)),
      warranty: pick(row, ['warranty', 'الضمان']) || undefined,
      description: pick(row, ['description', 'الوصف']) || undefined,
      images: images.length > 0 ? images : undefined,
      is_featured: ['1', 'true', 'yes', 'نعم', 'مميز'].includes(featuredStr),
    });
  }

  return rows;
}

export function downloadProductsExcelTemplate(products: Product[] = []): void {
  const rows =
    products.length > 0
      ? products.map((p) => {
          const specs = getVisibleProductSpecs(p)
            .map((s) => `${s.key}: ${s.value}`)
            .join(' | ');
          const variants = getProductVariants(p);
          return {
            product_code: p.product_code || '',
            name: p.name,
            sale_price: p.sale_price,
            before_discount_price: getProductBeforeDiscountPrice(p) || '',
            stock_quantity: p.stock_quantity,
            warranty: p.warranty || '',
            description: p.description || '',
            images: getProductImages(p).join(' | '),
            is_featured: p.is_featured ? 'نعم' : 'لا',
            specs,
            variants_count: variants.length,
          };
        })
      : [
          {
            product_code: 'ASG-1001',
            name: 'عجانة مطبخ فاخرة 1500 وات',
            sale_price: 4999,
            before_discount_price: 5800,
            stock_quantity: 10,
            warranty: 'ضمان عامين',
            description: 'عجانة ستانلس ستيل سعة كبيرة بتصميم عصري فاخر',
            images: '',
            is_featured: 'نعم',
            specs: 'القدرة: 1500 وات | السعة: 6.5 لتر',
            variants_count: 0,
          },
        ];

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Products');
  XLSX.writeFile(wb, 'aya-salah-gallery-products-template.xlsx');
}
