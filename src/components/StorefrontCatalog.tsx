import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShoppingBag,
  Eye,
  Package,
  MessageCircle,
  Lock,
  Star,
  ZoomIn,
  Zap,
  Heart,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type {
  Branch,
  Category,
  Offer,
  Product,
  ProductVariant,
  StoreSettings,
} from '../types';
import {
  computeEffectivePrice,
  formatCurrency,
  formatVariantLabel,
  getProductVariants,
} from '../lib/pricing';
import { getPrimaryProductImage, getProductImages } from '../lib/productMedia';
import { getDeterministicProductReviews } from '../lib/productReviews';
import type { ProductSortKey } from '../lib/storeFilters';
import { resolveStoreWhatsAppNumber } from '../lib/whatsapp';
import { ProductImageLightbox } from './ProductImageLightbox';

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
  wishlistIds: string[];
  loading: boolean;
  onBranchChange: (id: string | 'all') => void;
  onSortChange: (sort: ProductSortKey) => void;
  onToggleDiscountedOnly: () => void;
  onClearFilters: () => void;
  onOpenProduct: (product: Product) => void;
  onBuyNow: (product: Product, variant: ProductVariant | null) => void;
  onAddToCart: (product: Product, variant: ProductVariant | null) => void;
  onToggleCompare: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
  onOpenAdmin: () => void;
}

interface ProductCardImageFrameProps {
  product: Product;
  productImages: string[];
  fallbackImg: string | null;
  isWishlisted: boolean;
  hasDiscount: boolean;
  discountPercent: number;
  lightboxOpen: boolean;
  onOpenProduct: (product: Product) => void;
  onOpenLightbox: (product: Product, images: string[], index: number) => void;
  onToggleWishlist: (productId: string) => void;
}

const ProductCardImageFrame: React.FC<ProductCardImageFrameProps> = ({
  product,
  productImages,
  fallbackImg,
  isWishlisted,
  hasDiscount,
  discountPercent,
  lightboxOpen,
  onOpenProduct,
  onOpenLightbox,
  onToggleWishlist,
}) => {
  const [imgIdx, setImgIdx] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const pointerStartRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const swipedRef = useRef(false);

  const slides = useMemo(
    () => (productImages.length > 0 ? productImages : fallbackImg ? [fallbackImg] : []),
    [productImages, fallbackImg]
  );
  const count = slides.length;
  const safeImgIdx = count > 0 ? ((imgIdx % count) + count) % count : 0;
  // Physical right-to-left strip inside a dir="ltr" flex track:
  // DOM order [img(N-1), ..., img(1), img(0)]
  // -> img(0) starts rightmost; img(1) sits to its LEFT.
  // Swipe/drag right or Right Arrow slides track RIGHT to reveal the LEFT image (index + 1).
  const reversedSlides = useMemo(() => [...slides].reverse(), [slides]);
  const displayIndex = count > 0 ? count - 1 - safeImgIdx : 0;

  const dotCount = Math.min(5, Math.max(1, count));
  const activeDotIdx =
    count <= 1
      ? 0
      : count <= dotCount
      ? safeImgIdx
      : Math.round((safeImgIdx / (count - 1)) * (dotCount - 1));

  // Reset index when product changes
  useEffect(() => {
    setImgIdx(0);
    setDragOffsetPx(0);
    setIsDragging(false);
  }, [product.id, count]);

  // Gentle auto-cycle for products with 2+ images (paused on hover/touch/drag/focus/lightbox)
  useEffect(() => {
    if (count < 2 || isPaused || isDragging || lightboxOpen) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setImgIdx((prev) => (prev + 1) % count);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [count, isPaused, isDragging, lightboxOpen]);

  const showImageToLeft = () => {
    if (count <= 1) return;
    setImgIdx((prev) => (prev + 1) % count);
  };

  const showImageToRight = () => {
    if (count <= 1) return;
    setImgIdx((prev) => (prev - 1 + count) % count);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    swipedRef.current = false;
    setIsPaused(true);
    pointerStartRef.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      moved: false,
    };
    if (count > 1) {
      setIsDragging(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = pointerStartRef.current;
    if (!start || start.pointerId !== e.pointerId || count <= 1) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
      start.moved = true;
    }
    if (start.moved) {
      setDragOffsetPx(Math.max(-120, Math.min(120, dx)));
    }
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const start = pointerStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    pointerStartRef.current = null;
    setIsDragging(false);
    setDragOffsetPx(0);

    if (!cancelled && count > 1) {
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.abs(dx) >= 32 && Math.abs(dx) > Math.abs(dy)) {
        swipedRef.current = true;
        // Exact required directional mapping:
        // Swipe/drag RIGHT (dx > 0) -> show image to the LEFT
        // Swipe/drag LEFT (dx < 0) -> show image to the RIGHT
        if (dx > 0) {
          showImageToLeft();
        } else {
          showImageToRight();
        }
      }
    }
    window.setTimeout(() => setIsPaused(false), 1200);
  };

  const handleImageClick = () => {
    if (swipedRef.current) {
      swipedRef.current = false;
      return;
    }
    if (count > 0) {
      onOpenLightbox(product, slides, safeImgIdx);
    } else {
      onOpenProduct(product);
    }
  };

  return (
    <div
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => {
        setIsPaused(false);
        setIsDragging(false);
        setDragOffsetPx(0);
        pointerStartRef.current = null;
      }}
      onFocusCapture={() => setIsPaused(true)}
      onBlurCapture={() => setIsPaused(false)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointerDrag(e, false)}
      onPointerCancel={(e) => finishPointerDrag(e, true)}
      className="relative aspect-[4/3] w-full overflow-hidden border-b border-[#E7DED8]/70 bg-white touch-pan-y select-none"
    >
      <button
        type="button"
        onClick={handleImageClick}
        aria-label={count > 0 ? `عرض صور ${product.name} بملء الشاشة` : `عرض تفاصيل ${product.name}`}
        className="relative block h-full w-full overflow-hidden text-right cursor-zoom-in"
      >
        {count > 0 ? (
          <div
            dir="ltr"
            style={{
              transform: `translate3d(calc(-${displayIndex * 100}% + ${dragOffsetPx}px), 0, 0)`,
            }}
            className={`flex h-full w-full ${
              isDragging ? 'transition-none' : 'transition-transform duration-300 ease-out'
            }`}
          >
            {reversedSlides.map((slideUrl, revIdx) => {
              const origIdx = count - 1 - revIdx;
              return (
                <div
                  key={`${product.id}-card-slide-${origIdx}`}
                  className="flex h-full w-full shrink-0 items-center justify-center p-3 sm:p-3.5"
                >
                  <img
                    src={slideUrl}
                    alt={`${product.name} ${origIdx + 1}`}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    draggable={false}
                    className="h-full w-full object-contain transition duration-300 group-hover:scale-[1.03]"
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-4 text-center text-[#B8A59E]">
            <Package className="h-9 w-9" />
            <span className="line-clamp-2 text-[11px] font-bold text-[#7A6169]">
              {product.name}
            </span>
          </div>
        )}
      </button>

      {/* Single Wishlist heart icon — top-right */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleWishlist(product.id);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={isWishlisted ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
        aria-pressed={isWishlisted}
        title={isWishlisted ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
        className={`absolute right-2.5 top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-full border shadow-xs transition cursor-pointer ${
          isWishlisted
            ? 'border-[#4A1525] bg-[#FAF7F5] text-[#4A1525]'
            : 'border-[#E7DED8] bg-white/95 text-[#5C474E] hover:border-[#4A1525] hover:text-[#4A1525]'
        }`}
      >
        <Heart
          className={`h-4 w-4 ${isWishlisted ? 'fill-[#4A1525] text-[#4A1525]' : ''}`}
        />
      </button>

      {/* Discount badge — top-left */}
      {hasDiscount && discountPercent > 0 && (
        <span
          dir="ltr"
          className="pointer-events-none absolute left-2.5 top-2.5 z-10 max-w-[calc(100%-3.75rem)] truncate rounded-full bg-[#DC2626] px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-white tabular-nums shadow-xs"
        >
          -{discountPercent}%
        </span>
      )}

      {/* Featured badge — clear offset below discount badge */}
      {product.is_featured && (
        <span
          className={`pointer-events-none absolute left-2.5 z-10 rounded-md bg-[#D97706] px-2 py-0.5 text-[10px] font-bold text-white shadow-xs ${
            hasDiscount && discountPercent > 0 ? 'top-10' : 'top-2.5'
          }`}
        >
          مميز
        </span>
      )}

      {/* Inverted RTL Arrow buttons:
          Right arrow -> shows image to the LEFT
          Left arrow  -> shows image to the RIGHT */}
      {count > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              showImageToLeft();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label="عرض الصورة على اليسار"
            className="absolute right-2 top-1/2 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-[#E7DED8] bg-white/90 text-[#1F1216] shadow-xs transition hover:border-[#D97706] hover:bg-white cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              showImageToRight();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label="عرض الصورة على اليمين"
            className="absolute left-2 top-1/2 z-10 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border border-[#E7DED8] bg-white/90 text-[#1F1216] shadow-xs transition hover:border-[#D97706] hover:bg-white cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        </>
      )}

      {/* Zoom/lightbox icon — bottom-right */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (count > 0) {
            onOpenLightbox(product, slides, safeImgIdx);
          } else {
            onOpenProduct(product);
          }
        }}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={`تكبير صور ${product.name}`}
        className="absolute bottom-2.5 right-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-[#E7DED8] bg-white/95 text-[#4A1525] shadow-xs transition hover:border-[#D97706] hover:text-[#D97706] cursor-pointer"
      >
        <ZoomIn className="h-4 w-4" />
      </button>

      {/* Image indicator dots — centered along bottom edge (RTL order matching gallery strip) */}
      <div
        dir="rtl"
        role={count > 1 ? 'tablist' : undefined}
        aria-label={count > 1 ? `صور ${product.name}` : undefined}
        className="absolute bottom-2.5 left-1/2 z-10 flex max-w-[calc(100%-5.5rem)] -translate-x-1/2 items-center gap-1.5 rounded-full bg-[#1F1216]/45 px-2 py-1 backdrop-blur-[2px]"
      >
        {Array.from({ length: dotCount }).map((_, idx) => {
          const isActiveDot = idx === activeDotIdx;
          const targetIdx =
            count <= dotCount
              ? idx
              : Math.round((idx / Math.max(1, dotCount - 1)) * (count - 1));
          return (
            <button
              key={`${product.id}-dot-${idx}`}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (count > 1) {
                  setImgIdx(targetIdx);
                }
              }}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label={`عرض الصورة ${targetIdx + 1}`}
              aria-current={isActiveDot ? 'true' : undefined}
              className={`h-1.5 rounded-full transition-all ${
                count > 1 ? 'cursor-pointer' : 'pointer-events-none'
              } ${isActiveDot ? 'w-3 bg-[#FBBF24]' : 'w-1.5 bg-white/70 hover:bg-white'}`}
            />
          );
        })}
      </div>
    </div>
  );
};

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
  wishlistIds,
  loading,
  onBranchChange,
  onSortChange,
  onToggleDiscountedOnly,
  onClearFilters,
  onOpenProduct,
  onBuyNow,
  onAddToCart,
  onToggleCompare,
  onToggleWishlist,
  onOpenAdmin,
}) => {
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [lightboxState, setLightboxState] = useState<{
    productName: string;
    images: string[];
    index: number;
  } | null>(null);

  const visibleBranches =
    selectedCategoryId === 'all'
      ? branches
      : branches.filter((b) => b.category_id === selectedCategoryId);

  const activeCategory =
    selectedCategoryId === 'all'
      ? null
      : categories.find((c) => c.id === selectedCategoryId) || null;
  const intl = resolveStoreWhatsAppNumber(settings);

  return (
    <section id="catalog" className="mx-auto max-w-7xl px-4 py-8 sm:px-6 scroll-mt-20">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E7DED8] pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-xl font-extrabold text-[#1F1216] sm:text-2xl">
              {discountedOnly
                ? 'العروض والخصومات'
                : activeCategory
                ? activeCategory.name
                : 'جميع المنتجات'}
            </h2>
            {(activeCategory || discountedOnly) && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white ${
                  discountedOnly
                    ? 'bg-gradient-to-l from-[#EA580C] to-[#F97316]'
                    : 'bg-[#D97706]'
                }`}
              >
                {discountedOnly ? 'خصومات نشطة' : 'قسم مفعّل'}
              </span>
            )}
            {(activeCategory || discountedOnly || selectedBranchId !== 'all') && (
              <button
                type="button"
                onClick={onClearFilters}
                className="text-xs font-bold text-[#4A1525] underline-offset-2 hover:underline cursor-pointer"
              >
                عرض الكل
              </button>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#5C474E] tabular-nums">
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
                ? 'border-[#EA580C] bg-gradient-to-l from-[#EA580C] to-[#F97316] text-white shadow-xs'
                : 'border-[#D6C7BE] bg-white text-[#1F1216] hover:border-[#EA580C] hover:text-[#EA580C]'
            }`}
          >
            العروض والخصومات
          </button>

          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as ProductSortKey)}
            aria-label="ترتيب المنتجات"
            className="rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs font-semibold text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#D97706]/30 cursor-pointer"
          >
            <option value="default">الترتيب الافتراضي</option>
            <option value="newest">الأحدث</option>
            <option value="price_asc">السعر: من الأقل للأعلى</option>
            <option value="price_desc">السعر: من الأعلى للأقل</option>
            <option value="discounted">الأعلى خصماً</option>
          </select>
        </div>
      </div>

      {/* Sub-category branches — render-hidden */}
      {visibleBranches.length > 0 && (
        <div aria-hidden="true" className="hidden">
          <button
            type="button"
            onClick={() => onBranchChange('all')}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              selectedBranchId === 'all'
                ? 'border-[#4A1525] bg-[#4A1525] text-white shadow-xs'
                : 'border-[#D6C7BE] bg-white text-[#4A1525] hover:border-[#D97706]'
            }`}
          >
            كل الفروع
          </button>
          {visibleBranches.map((br) => (
            <button
              key={br.id}
              type="button"
              onClick={() => onBranchChange(br.id)}
              className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                selectedBranchId === br.id
                  ? 'border-[#4A1525] bg-[#4A1525] text-white shadow-xs'
                  : 'border-[#D6C7BE] bg-white text-[#4A1525] hover:border-[#D97706]'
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
            <div key={i} className="animate-pulse rounded-2xl border border-[#E7DED8] bg-white p-3">
              <div className="aspect-[4/3] rounded-xl bg-[#F0E9E4]" />
              <div className="mt-3 h-3 w-1/2 rounded bg-[#F0E9E4]" />
              <div className="mt-2 h-4 w-4/5 rounded bg-[#F0E9E4]" />
              <div className="mt-4 h-8 w-full rounded-xl bg-[#F0E9E4]" />
            </div>
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-[#E7DED8] bg-white px-6 py-14 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E7DED8] bg-[#FAF7F5] text-[#4A1525]">
            <Package className="h-7 w-7" />
          </div>
          <h3 className="mt-4 font-display text-lg font-extrabold text-[#1F1216]">
            {allProductsCount === 0
              ? 'جاري تجهيز تشكيلة المنتجات الجديدة'
              : 'لا توجد منتجات مطابقة للبحث'}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#5C474E]">
            {allProductsCount === 0
              ? 'يتم حالياً تحديث كتالوج AYA SALAH GALLERY. يمكنك التواصل معنا مباشرة عبر واتساب لطلب أي منتج أو الدخول إلى لوحة الإدارة لإضافة المنتجات أو استيراد ملف Excel.'
              : 'جربي مسح كلمات البحث أو اختيار قسم آخر لعرض جميع المنتجات المتاحة.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {allProductsCount > 0 ? (
              <button
                type="button"
                onClick={onClearFilters}
                className="rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-110 cursor-pointer"
              >
                عرض كل المنتجات
              </button>
            ) : (
              <>
                <a
                  href={`https://wa.me/${intl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-110"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>تواصل عبر واتساب</span>
                </a>
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-5 py-2.5 text-sm font-bold text-[#4A1525] transition hover:border-[#D97706] cursor-pointer"
                >
                  <Lock className="h-4 w-4" />
                  <span>دخول لوحة الإدارة</span>
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 lg:gap-5 xl:grid-cols-4">
          {products.map((product) => {
            const productImages = getProductImages(product);
            const fallbackImg = getPrimaryProductImage(product);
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
            const isWishlisted = wishlistIds.includes(product.id);
            const outOfStock = Number(product.stock_quantity || 0) <= 0;
            const reviewsData = getDeterministicProductReviews(product.id, product.name);

            return (
              <article
                key={product.id}
                className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E7DED8] bg-white shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-[#D97706] hover:shadow-lg"
              >
                {/* Product image */}
                <ProductCardImageFrame
                  product={product}
                  productImages={productImages}
                  fallbackImg={fallbackImg}
                  isWishlisted={isWishlisted}
                  hasDiscount={pricing.hasDiscount}
                  discountPercent={pricing.discountPercent}
                  lightboxOpen={Boolean(lightboxState)}
                  onOpenProduct={onOpenProduct}
                  onOpenLightbox={(prod, imgs, idx) =>
                    setLightboxState({ productName: prod.name, images: imgs, index: idx })
                  }
                  onToggleWishlist={onToggleWishlist}
                />

                {/* Info */}
                <div className="flex min-w-0 flex-1 flex-col p-2.5 sm:p-4">
                  {/* Savings pill matching 9999.png (non-green coral/amber tone) */}
                  {pricing.hasDiscount && pricing.discountAmount > 0 && (
                    <div className="mb-2 flex items-center justify-start">
                      <span className="inline-flex items-center rounded-md border border-[#FDBA74] bg-[#FFF7ED] px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-[#EA580C] tabular-nums">
                        وفّر {formatCurrency(pricing.discountAmount)}
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="text-right font-display text-sm font-extrabold leading-snug text-[#1F1216] hover:text-[#4A1525] line-clamp-2 cursor-pointer"
                  >
                    {product.name}
                  </button>

                  <p className="mt-1 truncate text-[11px] font-semibold text-[#7A6169]">
                    {category?.name || 'منتج مميز'}
                  </p>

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
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                              selected
                                ? 'border-[#4A1525] bg-[#4A1525] text-white'
                                : 'border-[#D6C7BE] text-[#3B242B] hover:border-[#D97706]'
                            }`}
                          >
                            {formatVariantLabel(v) || 'خيار'}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="mt-auto pt-3.5">
                    {/* Prominent current price + strike-through "قبل الخصم" price matching 9999.png */}
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <span className="font-mono text-lg font-extrabold text-[#4A1525] tabular-nums">
                        {formatCurrency(pricing.finalPrice)}
                      </span>
                      {pricing.compareAtPrice && pricing.hasDiscount && (
                        <span className="inline-flex items-baseline gap-1 text-[11px] text-[#7A6169]">
                          <span>قبل الخصم:</span>
                          <span className="font-mono text-xs font-bold text-[#5C474E] line-through decoration-[#E11D48] decoration-2 tabular-nums">
                            {formatCurrency(pricing.compareAtPrice)}
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className={outOfStock ? 'font-bold text-[#E11D48]' : 'font-bold text-[#B45309]'}>
                          {outOfStock ? 'غير متوفر' : 'متوفر'}
                        </span>
                        {product.warranty && (
                          <span className="truncate rounded bg-[#D97706]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#B45309]">
                            {product.warranty}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenProduct(product)}
                          aria-label="عرض التفاصيل"
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#D6C7BE] text-[#5C474E] transition hover:border-[#4A1525] hover:text-[#4A1525] cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2 sm:gap-2">
                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => onBuyNow(product, activeVariant)}
                        className="flex min-h-[38px] min-w-0 items-center justify-center gap-1 rounded-xl bg-gradient-to-l from-[#D97706] to-[#FBBF24] px-2 py-2 text-center text-[11px] font-extrabold leading-tight text-[#1F1216] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer sm:min-h-[42px] sm:text-xs"
                      >
                        <Zap className="h-3.5 w-3.5 shrink-0" />
                        <span className="leading-tight">اشترِ الآن</span>
                      </button>

                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => onAddToCart(product, activeVariant)}
                        className="flex min-h-[38px] min-w-0 items-center justify-center gap-1 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-2 py-2 text-center text-[11px] font-bold leading-tight text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer sm:min-h-[42px] sm:text-xs"
                      >
                        <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                        <span className="leading-tight">إضافة إلى السلة</span>
                      </button>
                    </div>

                    {/* Bottom SKU & Rating row matching 9999.png */}
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#F0E9E4] pt-2.5 text-[11px] text-[#7A6169]">
                      <div className="flex items-center gap-1 shrink-0">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`h-3 w-3 ${
                                s <= Math.round(reviewsData.ratingAverage)
                                  ? 'fill-[#F59E0B] text-[#F59E0B]'
                                  : 'text-[#D6C7BE]'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="font-mono font-bold text-[#1F1216] tabular-nums">
                          {reviewsData.ratingAverage}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums">
                          ({reviewsData.reviewCount})
                        </span>
                      </div>

                      <span dir="ltr" className="truncate font-mono text-[10px] text-[#7A6169]">
                        SKU: {product.product_code || '—'}
                      </span>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ProductImageLightbox
        open={Boolean(lightboxState)}
        images={lightboxState?.images || []}
        activeIndex={lightboxState?.index || 0}
        productName={lightboxState?.productName || ''}
        onClose={() => setLightboxState(null)}
        onIndexChange={(nextIndex) =>
          setLightboxState((prev) => (prev ? { ...prev, index: nextIndex } : prev))
        }
      />
    </section>
  );
};
