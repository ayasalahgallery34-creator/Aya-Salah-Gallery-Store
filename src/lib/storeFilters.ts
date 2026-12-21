import type { Offer, Product } from '../types';
import { normalizeArabicText } from './brand';
import { computeEffectivePrice } from './pricing';

export type ProductSortKey = 'default' | 'price_asc' | 'price_desc' | 'newest' | 'discounted';

export interface StoreFilterState {
  categoryId: string | 'all';
  branchId: string | 'all';
  searchQuery: string;
  sortBy: ProductSortKey;
  featuredOnly?: boolean;
  discountedOnly?: boolean;
}

export function filterAndSortProducts(
  products: Product[],
  offers: Offer[],
  filters: StoreFilterState
): Product[] {
  const q = normalizeArabicText(filters.searchQuery);

  const filtered = products.filter((p) => {
    if (p.is_active === false) return false;
    if (filters.categoryId !== 'all' && p.category_id !== filters.categoryId) return false;
    if (filters.branchId !== 'all' && p.branch_id !== filters.branchId) return false;
    if (filters.featuredOnly && !p.is_featured) return false;
    if (filters.discountedOnly) {
      const price = computeEffectivePrice(p, offers);
      if (!price.hasDiscount) return false;
    }
    if (q) {
      const haystack = normalizeArabicText(
        `${p.name || ''} ${p.product_code || ''} ${p.description || ''} ${p.warranty || ''}`
      );
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  if (filters.sortBy === 'price_asc') {
    return [...filtered].sort(
      (a, b) => computeEffectivePrice(a, offers).finalPrice - computeEffectivePrice(b, offers).finalPrice
    );
  }
  if (filters.sortBy === 'price_desc') {
    return [...filtered].sort(
      (a, b) => computeEffectivePrice(b, offers).finalPrice - computeEffectivePrice(a, offers).finalPrice
    );
  }
  if (filters.sortBy === 'newest') {
    return [...filtered].sort(
      (a, b) => Date.parse(b.created_at || '0') - Date.parse(a.created_at || '0')
    );
  }
  if (filters.sortBy === 'discounted') {
    return [...filtered].sort(
      (a, b) =>
        computeEffectivePrice(b, offers).discountPercent -
        computeEffectivePrice(a, offers).discountPercent
    );
  }

  return filtered;
}
