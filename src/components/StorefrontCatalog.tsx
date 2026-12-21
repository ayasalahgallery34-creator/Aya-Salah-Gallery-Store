import React, { useState } from 'react';
import { ShoppingBag, Scale, Eye, Package, MessageCircle, Lock } from 'lucide-react';
import type { Branch, Category, Offer, Product, ProductVariant, StoreSettings } from '../types';
import {
  computeEffectivePrice,
  formatCurrency,
  getProductVariants,
} from '../lib/pricing';
import { getPrimaryProductImage } from '../lib/productMedia';
import type { ProductSortKey } from '../lib/storeFilters';
import { BRAND_WHATSAPP_INTL } from '../lib/brand';

interface StorefrontCatalogProps {
  settings: StoreSettings;
  products: Product[];
  allProductsCount: number;
  categories: Category[];
  branches: Branch[];
  offers: Offer[];
  selectedCategoryId: string | 'all';
  selectedBranchId: string | 'all';
  sortBy: ProductSortKey;
  discountedOnly: boolean;
  compareIds: string[];
  loading: boolean;
  onBranchChange: (id: string | 'all') => void;
  onSortChange: (sort: ProductSortKey) => void;
  onToggleDiscountedOnly: () => void;
  onClearFilters: () => void;
  onOpenProduct: (product: Product) => void;
  onAddToCart: (product: Product, variant: ProductVariant | null) => void;
  onToggleCompare: (product: Product) => void;
  onOpenAdmin: () => void;
}

export const StorefrontCatalog: React.FC<StorefrontCatalogProps> = ({
  settings,
  products,
  allProductsCount,
  categories,
  branches,
  offers,
  selectedCategoryId,
  selectedBranchId,
  sortBy,
  discountedOnly,
  compareIds,
  loading,
  onBranchChange,
  onSortChange,
  onToggleDiscountedOnly,
  onClearFilters,
  onOpenProduct,
  onAddToCart,
  onToggleCompare,
  onOpenAdmin,
}) => {
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const visibleBranches =
    selectedCategoryId === 'all'
      ? branches
      : branches.filter((b) => b.category_id === selectedCategoryId);

  const intl = (settings.whatsapp_intl || BRAND_WHATSAPP_INTL).replace(/[^\d]/g, '') || BRAND_WHATSAPP_INTL;

  return (
    <section id="catalog" className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
        <div>
          <h2 className="font-display text-xl font-extrabold text-[#1E293B] sm:text-2xl">
            جميع المنتجات
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            عرض {products.length} منتج
            {selectedCategoryId !== 'all' || discountedOnly ? ' ضمن التصفية الحالية' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleDiscountedOnly}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
              discountedOnly
                ? 'border-[#F97316] bg-[#F97316] text-white'
                : 'border-[#E2E8F0] bg-white text-[#1E293B] hover:border-[#F97316] hover:text-[#F97316]'
            }`}
          >
            العروض والخصومات
          </button>

          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as ProductSortKey)}
            aria-label="ترتيب المنتجات"
            className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#1E293B] focus:border-[#2563EB] focus:outline-none cursor-pointer"
          >
            <option value="default">الترتيب الافتراضي</option>
            <option value="newest">الأحدث</option>
            <option value="price_asc">السعر: من الأقل للأعلى</option>
            <option value="price_desc">السعر: من الأعلى للأقل</option>
            <option value="discounted">الأعلى خصماً</option>
          </select>
        </div>
      </div>

      {/* Sub-category branches */}
      {visibleBranches.length > 0 && (
        <div className="mt-4 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => onBranchChange('all')}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
              selectedBranchId === 'all'
                ? 'bg-[#2563EB] text-white'
                : 'bg-[#F0F9FF] text-[#1D4ED8] hover:bg-[#DBEAFE]'
            }`}
          >
            كل الفروع
          </button>
          {visibleBranches.map((br) => (
            <button
              key={br.id}
              type="button"
              onClick={() => onBranchChange(br.id)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                selectedBranchId === br.id
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-[#F0F9FF] text-[#1D4ED8] hover:bg-[#DBEAFE]'
              }`}
            >
              {br.name}
            </button>
          ))}
        </div>
      )}

      {/* Loading skeleton */}
      {loading && products.length === 0 ? (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="animate-pulse rounded-2xl border border-[#E2E8F0] bg-white p-3">
              <div className="aspect-[4/3] rounded-xl bg-[#F0F9FF]" />
              <div className="mt-3 h-3 w-1/2 rounded bg-[#F0F9FF]" />
              <div className="mt-2 h-4 w-4/5 rounded bg-[#F0F9FF]" />
              <div className="mt-4 h-8 w-full rounded-xl bg-[#F0F9FF]" />
            </div>
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-[#DBEAFE] bg-white px-6 py-14 text-center shadow-xs">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F0F9FF] text-[#2563EB]">
            <Package className="h-7 w-7" />
          </div>
          <h3 className="mt-4 font-display text-lg font-bold text-[#1E293B]">
            {allProductsCount === 0
              ? 'جاري تجهيز تشكيلة المنتجات الجديدة'
              : 'لا توجد منتجات مطابقة للبحث'}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
            {allProductsCount === 0
              ? 'يتم حالياً تحديث كتالوج AYA SALAH GALLERY. يمكنك التواصل معنا مباشرة عبر واتساب لطلب أي منتج أو الدخول إلى لوحة الإدارة لإضافة المنتجات أو استيراد ملف Excel.'
              : 'جربي مسح كلمات البحث أو اختيار قسم آخر لعرض جميع المنتجات المتاحة.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {allProductsCount > 0 ? (
              <button
                type="button"
                onClick={onClearFilters}
                className="rounded-xl bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#1D4ED8] cursor-pointer"
              >
                عرض كل المنتجات
              </button>
            ) : (
              <>
                <a
                  href={`https://wa.me/${intl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#1D4ED8]"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>تواصل عبر واتساب</span>
                </a>
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#DBEAFE] bg-[#F0F9FF] px-5 py-2.5 text-sm font-bold text-[#1D4ED8] transition hover:bg-[#DBEAFE] cursor-pointer"
                >
                  <Lock className="h-4 w-4" />
                  <span>دخول لوحة الإدارة</span>
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {products.map((product) => {
            const img = getPrimaryProductImage(product);
            const variants = getProductVariants(product);
            const activeVariant =
              variants.find((v) => v.id === selectedVariants[product.id]) || variants[0] || null;
            const pricing = computeEffectivePrice(
              product,
              offers,
              activeVariant,
              categories,
              branches
            );
            const category = categories.find((c) => c.id === product.category_id);
            const isCompared = compareIds.includes(product.id);
            const outOfStock = Number(product.stock_quantity || 0) <= 0;

            return (
              <article
                key={product.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white transition duration-200 hover:-translate-y-0.5 hover:border-[#38BDF8] hover:shadow-lg"
              >
                {/* Product image */}
                <button
                  type="button"
                  onClick={() => onOpenProduct(product)}
                  className="relative block aspect-[4/3] w-full overflow-hidden bg-[#F8FAFC] text-right cursor-pointer"
                >
                  {img ? (
                    <img
                      src={img}
                      alt={product.name}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="h-full w-full object-contain p-3 transition duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-slate-300">
                      <Package className="h-10 w-10" />
                    </div>
                  )}

                  {pricing.hasDiscount && pricing.discountPercent > 0 && (
                    <span className="absolute right-3 top-3 rounded-lg bg-gradient-to-l from-[#F97316] to-[#EF4444] px-2 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums shadow-xs">
                      -{pricing.discountPercent}%
                    </span>
                  )}
                </button>

                {/* Info */}
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="truncate">{category?.name || 'منتج مميز'}</span>
                    {product.product_code && (
                      <span dir="ltr" className="font-mono shrink-0">
                        {product.product_code}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="mt-1.5 text-right font-display text-sm font-bold leading-snug text-[#1E293B] hover:text-[#2563EB] line-clamp-2 cursor-pointer"
                  >
                    {product.name}
                  </button>

                  {variants.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {variants.slice(0, 3).map((v) => {
                        const selected = activeVariant?.id === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() =>
                              setSelectedVariants((prev) => ({ ...prev, [product.id]: v.id }))
                            }
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition cursor-pointer ${
                              selected
                                ? 'border-[#2563EB] bg-[#2563EB] text-white'
                                : 'border-[#E2E8F0] text-slate-600 hover:border-[#2563EB]'
                            }`}
                          >
                            {v.label || v.size_or_capacity || v.color || 'خيار'}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="mt-auto pt-4">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-base font-extrabold text-[#1D4ED8] tabular-nums">
                        {formatCurrency(pricing.finalPrice)}
                      </span>
                      {pricing.compareAtPrice && pricing.hasDiscount && (
                        <span className="font-mono text-xs text-slate-400 line-through tabular-nums">
                          {formatCurrency(pricing.compareAtPrice)}
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span className={outOfStock ? 'font-bold text-[#E11D48]' : 'font-semibold text-[#0284C7]'}>
                        {outOfStock ? 'غير متوفر' : 'متوفر'}
                      </span>
                      {product.warranty && (
                        <span className="truncate font-medium text-[#4F46E5]">{product.warranty}</span>
                      )}
                    </div>

                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => onAddToCart(product, activeVariant)}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] py-2.5 text-xs font-bold text-white transition hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" />
                        <span>{outOfStock ? 'نفذت الكمية' : 'أضف للسلة'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleCompare(product)}
                        aria-label="إضافة للمقارنة"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition cursor-pointer ${
                          isCompared
                            ? 'border-[#06B6D4] bg-[#F0F9FF] text-[#06B6D4]'
                            : 'border-[#E2E8F0] text-slate-500 hover:border-[#2563EB] hover:text-[#2563EB]'
                        }`}
                      >
                        <Scale className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenProduct(product)}
                        aria-label="عرض التفاصيل"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] text-slate-500 transition hover:border-[#2563EB] hover:text-[#2563EB] cursor-pointer"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
