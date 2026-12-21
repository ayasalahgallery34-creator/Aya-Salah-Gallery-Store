import React, { useEffect, useMemo, useState } from 'react';
import { X, ShoppingBag, Scale, ShieldCheck, Star, Share2, Check, Package } from 'lucide-react';
import type { Branch, Category, Offer, Product, ProductVariant } from '../types';
import {
  computeEffectivePrice,
  formatCurrency,
  formatVariantLabel,
  getProductVariants,
  getVisibleProductSpecs,
} from '../lib/pricing';
import { getProductImages } from '../lib/productMedia';
import { getDeterministicProductReviews } from '../lib/productReviews';

interface ProductDetailModalProps {
  product: Product | null;
  categories: Category[];
  branches: Branch[];
  offers: Offer[];
  isCompared: boolean;
  onClose: () => void;
  onAddToCart: (product: Product, variant: ProductVariant | null) => void;
  onToggleCompare: (product: Product) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  categories,
  branches,
  offers,
  isCompared,
  onClose,
  onAddToCart,
  onToggleCompare,
}) => {
  const variants = useMemo(() => (product ? getProductVariants(product) : []), [product]);
  const [selectedVariantId, setSelectedVariantId] = useState<string>(variants[0]?.id || '');
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    setSelectedVariantId(variants[0]?.id || '');
    setActiveImgIdx(0);
  }, [product?.id, variants]);

  if (!product) return null;

  const images = getProductImages(product);
  const activeImg = images[activeImgIdx] || images[0] || null;
  const activeVariant =
    variants.find((v) => v.id === selectedVariantId) || variants[0] || null;
  const pricing = computeEffectivePrice(product, offers, activeVariant, categories, branches);
  const specs = getVisibleProductSpecs(product);
  const category = categories.find((c) => c.id === product.category_id);
  const branch = branches.find((b) => b.id === product.branch_id);
  const reviewsData = getDeterministicProductReviews(product.id, product.name);
  const outOfStock = Number(product.stock_quantity || 0) <= 0;

  const handleCopyDeepLink = async () => {
    const url = `${window.location.origin}/?product=${encodeURIComponent(product.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={product.name}
    >
      <div className="relative my-auto max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[#E7DED8] bg-[#FAF7F5] text-[#1F1216] shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق التفاصيل"
          className="absolute left-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-[#D6C7BE] bg-white text-[#1F1216] shadow-sm transition hover:border-[#D97706] cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="grid gap-6 p-4 sm:p-6 md:grid-cols-12">
          <div className="md:col-span-6">
            <div className="aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[#E7DED8] bg-white">
              {activeImg ? (
                <img
                  src={activeImg}
                  alt={product.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain p-2"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#FAF7F5] text-[#D6C7BE]">
                  <Package className="h-12 w-12" />
                  <span className="text-xs font-medium text-[#5C474E]">لا توجد صورة متاحة</span>
                </div>
              )}
            </div>

            {images.length > 1 && (
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                {images.map((img, i) => (
                  <button
                    key={`${product.id}-thumb-${i}`}
                    type="button"
                    onClick={() => setActiveImgIdx(i)}
                    className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border bg-white p-1 transition cursor-pointer ${
                      i === activeImgIdx ? 'border-[#4A1525] ring-1 ring-[#D97706]' : 'border-[#E7DED8]'
                    }`}
                  >
                    <img
                      src={img}
                      alt={`${product.name} ${i + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col md:col-span-6">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              {category && <span>{category.name}</span>}
              {branch && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{branch.name}</span>
                </>
              )}
              {product.product_code && (
                <>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr" className="font-mono">
                    {product.product_code}
                  </span>
                </>
              )}
            </div>

            <h2 className="mt-2 font-display text-xl font-extrabold text-[#1F1216] sm:text-2xl">
              {product.name}
            </h2>

            <div className="mt-2 flex items-center gap-2 text-xs text-[#5C474E]">
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    className={`h-3.5 w-3.5 ${
                      s <= Math.round(reviewsData.ratingAverage)
                        ? 'fill-[#D97706] text-[#D97706]'
                        : 'text-[#D6C7BE]'
                    }`}
                  />
                ))}
              </div>
              <span className="font-mono font-semibold tabular-nums">{reviewsData.ratingAverage}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{reviewsData.reviewCount} تقييم</span>
            </div>

            <div className="mt-4 flex flex-wrap items-baseline gap-3 border-y border-[#E7DED8] py-3">
              <span className="font-mono text-2xl font-extrabold text-[#4A1525] tabular-nums">
                {formatCurrency(pricing.finalPrice)}
              </span>
              {pricing.compareAtPrice && pricing.hasDiscount && (
                <>
                  <span className="font-mono text-sm text-[#7A6169] line-through tabular-nums">
                    {formatCurrency(pricing.compareAtPrice)}
                  </span>
                  <span className="rounded-md bg-gradient-to-l from-[#EA580C] to-[#F97316] px-2 py-0.5 font-mono text-xs font-bold text-white tabular-nums">
                    وفر {pricing.discountPercent}%
                  </span>
                </>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs font-medium">
              <span className={outOfStock ? 'font-bold text-[#E11D48]' : 'font-semibold text-[#B45309]'}>
                {outOfStock
                  ? 'غير متوفر حالياً'
                  : `متوفر بالمخزون (${product.stock_quantity} قطعة)`}
              </span>
              {product.warranty && (
                <>
                  <span aria-hidden="true" className="text-[#D6C7BE]">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-[#4A1525]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#D97706]" />
                    {product.warranty}
                  </span>
                </>
              )}
            </div>

            {variants.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-bold text-[#1F1216]">اختر المقاس / السعة / اللون / الخامة:</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {variants.map((v) => {
                    const isSelected = activeVariant?.id === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSelectedVariantId(v.id)}
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                          isSelected
                            ? 'border-[#4A1525] bg-[#4A1525] text-white'
                            : 'border-[#E7DED8] bg-white text-[#1F1216] hover:border-[#D97706]'
                        }`}
                      >
                        {formatVariantLabel(v) || 'اختيار'}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {product.description && (
              <p className="mt-4 text-sm leading-relaxed text-[#5C474E]">{product.description}</p>
            )}

            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={outOfStock}
                onClick={() => onAddToCart(product, activeVariant)}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-5 py-3 text-sm font-bold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <ShoppingBag className="h-4 w-4" />
                <span>{outOfStock ? 'نفذت الكمية' : 'أضف إلى السلة'}</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleCompare(product)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-4 py-3 text-xs font-semibold transition cursor-pointer ${
                  isCompared
                    ? 'border-[#D97706] bg-[#FEF3C7]/60 text-[#4A1525]'
                    : 'border-[#E7DED8] bg-white text-[#1F1216] hover:border-[#D97706]'
                }`}
                title="مقارنة المنتج"
              >
                <Scale className="h-4 w-4" />
                <span>{isCompared ? 'بالمقارنة' : 'قارن'}</span>
              </button>

              <button
                type="button"
                onClick={handleCopyDeepLink}
                className="inline-flex items-center justify-center rounded-xl border border-[#E7DED8] bg-white px-3.5 py-3 text-[#1F1216] transition hover:border-[#D97706] cursor-pointer"
                title="نسخ رابط المنتج"
              >
                {copiedLink ? <Check className="h-4 w-4 text-[#D97706]" /> : <Share2 className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="grid gap-6 border-t border-[#E7DED8] bg-white p-4 sm:p-6 md:grid-cols-2">
          <div>
            <h3 className="font-display text-sm font-bold text-[#4A1525]">المواصفات</h3>
            {specs.length > 0 ? (
              <dl className="mt-3 divide-y divide-[#F0E9E4] text-sm">
                {specs.map((spec) => (
                  <div key={spec.key} className="flex items-center justify-between gap-4 py-2">
                    <dt className="text-[#5C474E]">{spec.key}</dt>
                    <dd className="font-semibold text-[#1F1216] text-left">{spec.value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="mt-2 text-xs text-[#5C474E]">
                تواصل معنا عبر واتساب لأي استفسارات إضافية حول المواصفات الفنية.
              </p>
            )}
          </div>

          <div>
            <h3 className="font-display text-sm font-bold text-[#4A1525]">آراء العملاء</h3>
            <div className="mt-3 space-y-3">
              {reviewsData.reviews.map((rev) => (
                <div key={rev.id} className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#1F1216]">
                      {rev.author} <span className="font-normal text-[#5C474E]">· {rev.city}</span>
                    </span>
                    <span className="text-[#7A6169]">{rev.dateLabel}</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#5C474E]">{rev.comment}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
