import type { Product } from '../types';

export function isSafeMediaUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('data:') || lower.startsWith('blob:') || lower.startsWith('javascript:')) {
    return false;
  }
  return (
    trimmed.startsWith('/') ||
    lower.startsWith('https://') ||
    lower.startsWith('http://')
  );
}

export function getProductImages(product: Product): string[] {
  const raw = product.images;
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = raw.map((x) => String(x || '').trim());
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        list = parsed.map((x) => String(x || '').trim());
      } else {
        list = raw.split(/[\n,]+/).map((x) => x.trim());
      }
    } catch {
      list = raw.split(/[\n,]+/).map((x) => x.trim());
    }
  }
  return list.filter(isSafeMediaUrl);
}

export function getPrimaryProductImage(product: Product): string | null {
  const imgs = getProductImages(product);
  return imgs.length > 0 ? imgs[0] : null;
}
