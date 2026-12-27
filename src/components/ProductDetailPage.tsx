import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ShoppingBag,
  ShieldCheck,
  Star,
  Share2,
  Check,
  Package,
  Heart,
  MessageCircle,
  Plus,
  Minus,
  Truck,
  Award,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Maximize2,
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
  getVisibleProductSpecs,
  isStoreShippingStopped,
} from '../lib/pricing';
import { getProductImages } from '../lib/productMedia';
import { getDeterministicProductReviews } from '../lib/productReviews';
import { splitDescriptionToLines } from '../lib/descriptionLines';
import {
  BRAND_NAME,
  extractProductPromoMarquee,
  extractPromoMarqueeConfig,
  parsePromoMarqueeLines,
} from '../lib/brand';
import { PromoMarqueeStrip } from './PromoMarqueeStrip';
import { ProductImageLightbox } from './ProductImageLightbox';
import { buildWhatsAppUrl, resolveStoreWhatsAppNumber } from '../lib/whatsapp';

type ProductTabKey = 'description' | 'specs' | 'reviews' | 'brand' | 'shipping';

interface ProductDetailPageProps {
  product: Product;
  settings: StoreSettings;
  categories: Category[];
  branches: Branch[];
  offers: Offer[];
  isCompared: boolean;
  isWishlisted: boolean;
  onBack: () => void;
  onAddToCart: (product: Product, variant: ProductVariant | null, quantity?: number) => void;
  onBuyNow: (product: Product, variant: ProductVariant | null, quantity: number) => void;
  onToggleCompare: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
}

export const ProductDetailPage: React.FC<ProductDetailPageProps> = ({
  product,
  settings,
  categories,
  branches,
  offers,
  isCompared,
  isWishlisted,
  onBack,
  onAddToCart,
  onBuyNow,
  onToggleCompare,
  onToggleWishlist,
}) => {
  const variants = useMemo(() => getProductVariants(product), [product]);
  const [selectedVariantId, setSelectedVariantId] = useState<string>(variants[0]?.id || '');
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState<ProductTabKey>('description');
  const [shareState, setShareState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [shareFeedback, setShareFeedback] = useState<string>('');
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const thumbsStripRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    swiped: boolean;
  }>({ active: false, pointerId: null, startX: 0, startY: 0, swiped: false });

  useEffect(() => {
    setSelectedVariantId(variants[0]?.id || '');
    setActiveImgIdx(0);
    setLightboxOpen(false);
    setDragOffsetPx(0);
    setIsDragging(false);
    setQuantity(1);
    setActiveTab('description');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [product.id, variants]);

  const images = useMemo(() => getProductImages(product), [product]);
  const count = images.length;
  const safeActiveIdx = count > 0 ? ((activeImgIdx % count) + count) % count : 0;
  const activeImg = images[safeActiveIdx] || images[0] || null;
  // Physical right-to-left strip inside a dir="ltr" flex track:
  // DOM order [img(N-1), ..., img(1), img(0)] -> img(0) starts rightmost; img(1) sits to its LEFT.
  const reversedImages = useMemo(() => [...images].reverse(), [images]);
  const displayIndex = count > 0 ? count - 1 - safeActiveIdx : 0;

  useEffect(() => {
    const strip = thumbsStripRef.current;
    const thumbEl = thumbRefs.current[safeActiveIdx];
    if (strip && thumbEl) {
      const targetLeft =
        thumbEl.offsetLeft - strip.clientWidth / 2 + thumbEl.offsetWidth / 2;
      strip.scrollTo({ left: targetLeft, behavior: 'smooth' });
    }
  }, [safeActiveIdx]);

  const showImageToLeft = () => {
    if (count <= 1) return;
    setDragOffsetPx(0);
    setActiveImgIdx((prev) => (prev + 1) % count);
  };

  const showImageToRight = () => {
    if (count <= 1) return;
    setDragOffsetPx(0);
    setActiveImgIdx((prev) => (prev - 1 + count) % count);
  };

  const handleGalleryPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      swiped: false,
    };
    if (count > 1) {
      setIsDragging(true);
    }
  };

  const handleGalleryPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state.active || state.pointerId !== e.pointerId || count <= 1) return;
    const deltaX = e.clientX - state.startX;
    const deltaY = e.clientY - state.startY;
    if (!state.swiped && Math.abs(deltaX) > 8 && Math.abs(deltaX) > Math.abs(deltaY)) {
      state.swiped = true;
    }
    if (state.swiped) {
      setDragOffsetPx(Math.max(-180, Math.min(180, deltaX)));
    }
  };

  const finishGalleryPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const state = dragStateRef.current;
    if (!state.active || (state.pointerId !== null && e.pointerId !== state.pointerId)) return;
    const deltaX = e.clientX - state.startX;
    const deltaY = e.clientY - state.startY;
    dragStateRef.current.active = false;
    dragStateRef.current.pointerId = null;
    setIsDragging(false);
    setDragOffsetPx(0);

    if (!cancelled && count > 1 && Math.abs(deltaX) >= 40 && Math.abs(deltaX) > Math.abs(deltaY)) {
      dragStateRef.current.swiped = true;
      // Exact required directional mapping:
      // Swipe/drag RIGHT (deltaX > 0) -> show image to the LEFT
      // Swipe/drag LEFT (deltaX < 0) -> show image to the RIGHT
      if (deltaX > 0) {
        showImageToLeft();
      } else {
        showImageToRight();
      }
      return;
    }
    dragStateRef.current.swiped = false;
  };

  const handleGalleryClick = () => {
    if (dragStateRef.current.swiped) {
      dragStateRef.current.swiped = false;
      return;
    }
    if (!activeImg) return;
    setLightboxOpen(true);
  };
  const activeVariant =
    variants.find((v) => v.id === selectedVariantId) || variants[0] || null;
  const pricing = computeEffectivePrice(product, offers, activeVariant, categories, branches);
  const specs = getVisibleProductSpecs(product);
  const category = categories.find((c) => c.id === product.category_id);
  const branch = branches.find((b) => b.id === product.branch_id);
  const reviewsData = useMemo(
    () => getDeterministicProductReviews(product.id, product.name),
    [product.id, product.name]
  );

  const stockQty = Math.max(0, Number(product.stock_quantity || 0));
  const outOfStock = stockQty <= 0;
  const maxQty = outOfStock ? 1 : Math.min(99, stockQty);
  const shippingStopped = isStoreShippingStopped(settings);

  const productShareUrl = useMemo(() => {
    const codeOrId = product.product_code || product.id;
    return `${window.location.origin}/?product=${encodeURIComponent(codeOrId)}`;
  }, [product.id, product.product_code]);

  const whatsappInquiryUrl = useMemo(() => {
    const msg = [
      `مرحباً، أستفسر عن المنتج التالي من ${settings.store_name || BRAND_NAME}:`,
      `المنتج: ${product.name}`,
      product.product_code ? `الكود: ${product.product_code}` : '',
      activeVariant ? `الخيار: ${formatVariantLabel(activeVariant)}` : '',
      `السعر: ${formatCurrency(pricing.finalPrice)}`,
      `الكمية: ${quantity}`,
      `الرابط: ${productShareUrl}`,
    ]
      .filter(Boolean)
      .join('\n');
    return buildWhatsAppUrl(resolveStoreWhatsAppNumber(settings), msg);
  }, [
    settings.store_name,
    settings.whatsapp_intl,
    settings.whatsapp_number,
    product.name,
    product.product_code,
    activeVariant,
    pricing.finalPrice,
    quantity,
    productShareUrl,
  ]);

  const handleShare = async () => {
    const shareTitle = `${product.name} — ${settings.store_name || BRAND_NAME}`;
    const shareText = `${product.name} بسعر ${formatCurrency(pricing.finalPrice)}`;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: shareTitle, text: shareText, url: productShareUrl });
        return;
      }
    } catch {
      // User cancelled or share unsupported — fall through to clipboard copy
    }
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      setShareState('error');
      setShareFeedback('تعذر نسخ الرابط تلقائياً، يمكنك نسخه من شريط العنوان.');
      window.setTimeout(() => {
        setShareState('idle');
        setShareFeedback('');
      }, 3200);
      return;
    }
    try {
      await navigator.clipboard.writeText(productShareUrl);
      setShareState('copied');
      setShareFeedback('تم نسخ رابط المنتج.');
      window.setTimeout(() => {
        setShareState('idle');
        setShareFeedback('');
      }, 2200);
    } catch {
      setShareState('error');
      setShareFeedback('تعذر نسخ الرابط تلقائياً، يرجى المحاولة مجدداً.');
      window.setTimeout(() => {
        setShareState('idle');
        setShareFeedback('');
      }, 3200);
    }
  };

  const handleBuyNowClick = () => {
    if (outOfStock) return;
    onBuyNow(product, activeVariant, quantity);
  };

  const jumpToReviews = () => {
    setActiveTab('reviews');
    window.setTimeout(() => {
      tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  const decrementQty = () => setQuantity((q) => Math.max(1, q - 1));
  const incrementQty = () => setQuantity((q) => Math.min(maxQty, q + 1));

  const tabs: { key: ProductTabKey; label: string }[] = [
    { key: 'description', label: 'الوصف' },
    { key: 'specs', label: 'مواصفات المنتج' },
    { key: 'reviews', label: `مراجعات (${reviewsData.reviews.length})` },
    { key: 'brand', label: 'حول العلامة التجارية' },
    { key: 'shipping', label: 'الشحن والتوصيل' },
  ];

  const productMarquee = useMemo(() => {
    const customCfg = extractProductPromoMarquee(product);
    if (customCfg.mode === 'hidden') {
      return {
        phrases: [] as string[],
        speed: 28,
        visibilityMode: 'permanent' as const,
        durationSeconds: 0,
        variant: 'product' as const,
      };
    }
    if (customCfg.mode === 'custom') {
      const customLines = parsePromoMarqueeLines(customCfg.text);
      if (customLines.length > 0) {
        return {
          phrases: customLines,
          speed: 28,
          visibilityMode: 'permanent' as const,
          durationSeconds: 0,
          variant: 'product' as const,
        };
      }
    }
    const globalCfg = extractPromoMarqueeConfig(settings);
    if (globalCfg.enabled && globalCfg.phrases.length > 0) {
      return {
        phrases: globalCfg.phrases,
        speed: globalCfg.speed_seconds || 28,
        visibilityMode: globalCfg.visibility_mode || 'permanent',
        durationSeconds: globalCfg.duration_seconds || 0,
        variant: 'global' as const,
      };
    }
    return {
      phrases: [] as string[],
      speed: 28,
      visibilityMode: 'permanent' as const,
      durationSeconds: 0,
      variant: 'global' as const,
    };
  }, [product, settings]);

  return (
    <div className="bg-[#FAF7F5] text-[#1F1216] pb-24">
      {productMarquee.phrases.length > 0 && (
        <PromoMarqueeStrip
          phrases={productMarquee.phrases}
          speedSeconds={productMarquee.speed}
          visibilityMode={productMarquee.visibilityMode}
          durationSeconds={productMarquee.durationSeconds}
          variant={productMarquee.variant}
          label="عروض ومميزات المنتج"
        />
      )}
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-7">
        {/* Back / Breadcrumb */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-xl border border-[#D6C7BE] bg-white px-3.5 py-2 text-xs font-bold text-[#4A1525] shadow-xs transition hover:border-[#D97706] cursor-pointer"
          >
            <ArrowRight className="h-4 w-4" />
            <span>العودة للمتجر</span>
          </button>

          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#5C474E]">
            <button type="button" onClick={onBack} className="hover:text-[#4A1525] cursor-pointer">
              الرئيسية
            </button>
            {category && (
              <>
                <span aria-hidden="true">/</span>
                <span>{category.name}</span>
              </>
            )}
            {branch && (
              <>
                <span aria-hidden="true">/</span>
                <span>{branch.name}</span>
              </>
            )}
          </div>
        </div>

        {/* Main Product Card (per 6677.png & 66778.png in burgundy/amber palette) */}
        <section className="rounded-2xl border border-[#E7DED8] bg-white p-4 shadow-sm sm:p-6 lg:p-8">
          <div className="grid gap-6 lg:grid-cols-12 lg:gap-10">
            {/* RIGHT COLUMN (RTL start): Product Image Gallery matching Image 2 */}
            <div className="lg:col-span-6">
              <div
                onPointerDown={handleGalleryPointerDown}
                onPointerMove={handleGalleryPointerMove}
                onPointerUp={(e) => finishGalleryPointer(e, false)}
                onPointerCancel={(e) => finishGalleryPointer(e, true)}
                onPointerLeave={(e) => finishGalleryPointer(e, true)}
                onClick={handleGalleryClick}
                className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-[#E7DED8] bg-white select-none cursor-zoom-in touch-pan-y lg:aspect-square"
              >
                {pricing.hasDiscount && pricing.discountPercent > 0 && (
                  <span
                    dir="ltr"
                    className="pointer-events-none absolute right-3.5 top-3.5 z-10 rounded-lg bg-[#E11D48] px-3 py-1 font-mono text-xs font-extrabold text-white shadow-sm tabular-nums"
                  >
                    -{pricing.discountPercent}%
                  </span>
                )}
                {product.is_featured && (
                  <span className="pointer-events-none absolute left-3.5 top-3.5 z-10 rounded-lg bg-[#D97706] px-2.5 py-1 text-[11px] font-bold text-white shadow-xs">
                    مميز
                  </span>
                )}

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
                    {reversedImages.map((imgUrl, revIdx) => {
                      const origIdx = count - 1 - revIdx;
                      return (
                        <div
                          key={`${product.id}-slide-${origIdx}`}
                          className="flex h-full w-full shrink-0 items-center justify-center p-4"
                        >
                          <img
                            src={imgUrl}
                            alt={`${product.name} ${origIdx + 1}`}
                            draggable={false}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-contain"
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center text-[#A89298]">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#EFE8E3]">
                      <Package className="h-8 w-8 text-[#7A6169]" />
                    </div>
                    <span className="max-w-xs text-xs font-bold text-[#5C474E]">
                      {product.name}
                    </span>
                  </div>
                )}

                {/* Navigation arrows:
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
                      className="absolute right-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[#E7DED8] bg-white/95 text-[#1F1216] shadow-sm transition hover:border-[#D97706] hover:text-[#4A1525] cursor-pointer"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        showImageToRight();
                      }}
                      onPointerDown={(e) => e.stopPropagation()}
                      aria-label="عرض الصورة على اليمين"
                      className="absolute left-3 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[#E7DED8] bg-white/95 text-[#1F1216] shadow-sm transition hover:border-[#D97706] hover:text-[#4A1525] cursor-pointer"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                  </>
                )}

                {/* Bottom-right counter badge (1/N) */}
                {count > 0 && (
                  <span
                    dir="ltr"
                    className="pointer-events-none absolute bottom-3 right-3 z-10 rounded-full bg-[#1F1216]/85 px-2.5 py-1 font-mono text-[11px] font-bold text-white tabular-nums shadow-xs"
                  >
                    {safeActiveIdx + 1}/{count}
                  </span>
                )}

                {/* Bottom-left full-screen lightbox trigger */}
                {activeImg && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxOpen(true);
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="absolute bottom-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-[#E7DED8] bg-white/95 px-3 py-1 text-[11px] font-bold text-[#4A1525] shadow-xs transition hover:border-[#D97706] cursor-pointer"
                  >
                    <Maximize2 className="h-3.5 w-3.5 text-[#D97706]" />
                    <span>عرض بملء الشاشة</span>
                  </button>
                )}
              </div>

              {/* Synced dots + Horizontal thumbnail strip below main image */}
              {count > 1 && (
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-center gap-1.5" dir="rtl">
                    {images.map((_, i) => (
                      <button
                        key={`${product.id}-dot-${i}`}
                        type="button"
                        onClick={() => setActiveImgIdx(i)}
                        aria-label={`عرض الصورة ${i + 1}`}
                        aria-current={i === safeActiveIdx ? 'true' : undefined}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          i === safeActiveIdx ? 'w-5 bg-[#4A1525]' : 'w-1.5 bg-[#D6C7BE] hover:bg-[#D97706]'
                        }`}
                      />
                    ))}
                  </div>
                  <div
                    ref={thumbsStripRef}
                    dir="rtl"
                    className="flex gap-2.5 overflow-x-auto pb-2 scroll-smooth no-scrollbar"
                  >
                    {images.map((img, i) => (
                      <button
                        key={`${product.id}-thumb-${i}`}
                        ref={(el) => {
                          thumbRefs.current[i] = el;
                        }}
                        type="button"
                        onClick={() => setActiveImgIdx(i)}
                        aria-label={`عرض صورة ${i + 1}`}
                        aria-current={i === safeActiveIdx ? 'true' : undefined}
                        className={`h-20 w-20 shrink-0 overflow-hidden rounded-xl border-2 bg-white p-1 transition sm:h-[84px] sm:w-[84px] cursor-pointer ${
                          i === safeActiveIdx
                            ? 'border-[#1F1216] ring-2 ring-[#D97706]/35'
                            : 'border-[#E7DED8] hover:border-[#D97706]'
                        }`}
                      >
                        <img
                          src={img}
                          alt={`${product.name} ${i + 1}`}
                          draggable={false}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* LEFT COLUMN (RTL end): Details, Price, Warranty, Description, Qty, Actions */}
            <div className="flex flex-col lg:col-span-6">
              {/* Category & SKU */}
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#5C474E]">
                {category && <span>{category.name}</span>}
                {product.product_code && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      رمز المنتج:{' '}
                      <span dir="ltr" className="font-mono font-bold text-[#4A1525]">
                        {product.product_code}
                      </span>
                    </span>
                  </>
                )}
              </div>

              {/* Title */}
              <h1 className="mt-2 font-display text-2xl font-extrabold leading-snug text-[#1F1216] sm:text-3xl">
                {product.name}
              </h1>

              {/* Star Rating & Count */}
              <button
                type="button"
                onClick={jumpToReviews}
                className="mt-2.5 inline-flex w-fit items-center gap-2 text-xs text-[#5C474E] transition hover:text-[#4A1525] cursor-pointer"
              >
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      className={`h-4 w-4 ${
                        s <= Math.round(reviewsData.ratingAverage)
                          ? 'fill-[#F59E0B] text-[#F59E0B]'
                          : 'text-[#D6C7BE]'
                      }`}
                    />
                  ))}
                </div>
                <span className="font-mono font-extrabold text-[#1F1216] tabular-nums">
                  {reviewsData.ratingAverage.toFixed(1)}
                </span>
                <span className="underline underline-offset-2 tabular-nums">
                  ({reviewsData.reviews.length} تقييم من عملاء المتجر)
                </span>
              </button>

              {/* Price Row */}
              <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 border-y border-[#E7DED8] py-4">
                <span className="text-xs font-bold text-[#4A1525]">السعر بعد الخصم:</span>
                <span className="font-mono text-3xl font-extrabold text-[#1F1216] tabular-nums">
                  {formatCurrency(pricing.finalPrice)}
                </span>
                {pricing.compareAtPrice && pricing.hasDiscount && (
                  <>
                    <span className="text-xs text-[#7A6169]">
                      السعر قبل الخصم:{' '}
                      <span className="font-mono font-bold text-[#5C474E] line-through decoration-[#E11D48] decoration-2 tabular-nums">
                        {formatCurrency(pricing.compareAtPrice)}
                      </span>
                    </span>
                    <span className="rounded-lg border border-[#FDBA74] bg-[#FFF7ED] px-2.5 py-1 font-mono text-xs font-extrabold text-[#EA580C] tabular-nums">
                      وفّر {formatCurrency(pricing.discountAmount)}
                    </span>
                  </>
                )}
              </div>

              {/* Variants */}
              {variants.length > 0 && (
                <div className="mt-4">
                  <p className="text-xs font-extrabold text-[#1F1216]">
                    اختر المقاس / السعة / اللون / الخامة:
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {variants.map((v) => {
                      const isSelected = activeVariant?.id === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setSelectedVariantId(v.id)}
                          className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                            isSelected
                              ? 'border-[#4A1525] bg-[#4A1525] text-white shadow-xs'
                              : 'border-[#D6C7BE] bg-white text-[#1F1216] hover:border-[#D97706]'
                          }`}
                        >
                          {formatVariantLabel(v) || 'اختيار'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Warranty Box */}
              {product.warranty && (
                <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-[#D97706]/35 bg-[#FEF3C7]/35 px-4 py-3 text-sm font-extrabold text-[#4A1525]">
                  <ShieldCheck className="h-5 w-5 shrink-0 text-[#D97706]" />
                  <span>{product.warranty}</span>
                </div>
              )}

              {/* Quantity & Stock */}
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <span className="text-xs font-extrabold text-[#1F1216]">الكمية:</span>
                <div className="inline-flex items-center overflow-hidden rounded-xl bg-[#4A1525] text-white shadow-xs">
                  <button
                    type="button"
                    disabled={outOfStock || quantity <= 1}
                    onClick={decrementQty}
                    aria-label="تقليل الكمية"
                    className="flex h-10 w-10 items-center justify-center transition hover:bg-[#350D19] disabled:opacity-45 cursor-pointer"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="min-w-[40px] text-center font-mono text-sm font-extrabold tabular-nums">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    disabled={outOfStock || quantity >= maxQty}
                    onClick={incrementQty}
                    aria-label="زيادة الكمية"
                    className="flex h-10 w-10 items-center justify-center transition hover:bg-[#350D19] disabled:opacity-45 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <span
                  className={`text-xs font-extrabold ${
                    outOfStock ? 'text-[#E11D48]' : 'text-[#B45309]'
                  }`}
                >
                  {outOfStock ? 'غير متوفر حالياً' : `متوفر (${stockQty} قطعة)`}
                </span>
              </div>

              {/* Primary CTAs: Buy Now & Add to Cart */}
              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={outOfStock}
                  onClick={handleBuyNowClick}
                  className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#FBBF24] px-5 py-3 text-sm font-extrabold text-[#1F1216] shadow-xs transition hover:bg-[#F59E0B] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  <span>اشترِ الآن</span>
                </button>
                <button
                  type="button"
                  disabled={outOfStock}
                  onClick={() => onAddToCart(product, activeVariant, quantity)}
                  className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-5 py-3 text-sm font-extrabold text-white shadow-xs transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  <ShoppingBag className="h-4 w-4" />
                  <span>{outOfStock ? 'نفذت الكمية' : 'إضافة إلى السلة'}</span>
                </button>
              </div>

              {/* Secondary Actions: Wishlist, Share (product page ONLY), WhatsApp, Compare */}
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
                <button
                  type="button"
                  onClick={() => onToggleWishlist(product.id)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-bold transition cursor-pointer ${
                    isWishlisted
                      ? 'border-[#4A1525] bg-[#FAF7F5] text-[#4A1525]'
                      : 'border-[#D6C7BE] bg-white text-[#1F1216] hover:border-[#D97706]'
                  }`}
                >
                  <Heart
                    className={`h-4 w-4 ${isWishlisted ? 'fill-[#4A1525] text-[#4A1525]' : ''}`}
                  />
                  <span>{isWishlisted ? 'في المفضلة' : 'المفضلة'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border bg-white px-4 py-2 text-xs font-bold transition cursor-pointer ${
                    shareState === 'error'
                      ? 'border-[#D97706] text-[#B45309]'
                      : 'border-[#D6C7BE] text-[#1F1216] hover:border-[#D97706]'
                  }`}
                >
                  {shareState === 'copied' ? (
                    <>
                      <Check className="h-4 w-4 text-[#D97706]" />
                      <span className="text-[#B45309]">تم نسخ الرابط</span>
                    </>
                  ) : shareState === 'error' ? (
                    <>
                      <Share2 className="h-4 w-4 text-[#B45309]" />
                      <span>تعذر نسخ الرابط</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="h-4 w-4 text-[#4A1525]" />
                      <span>مشاركة المنتج</span>
                    </>
                  )}
                </button>

                <a
                  href={whatsappInquiryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#25D366] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:brightness-95"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>استفسار واتساب</span>
                </a>
              </div>
              {shareFeedback && (
                <p
                  role="status"
                  aria-live="polite"
                  className={`mt-2 text-xs font-semibold ${
                    shareState === 'error' ? 'text-[#B45309]' : 'text-[#5C474E]'
                  }`}
                >
                  {shareFeedback}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Bottom Tabbed Details Card (per 66778.png) */}
        <section
          ref={tabsRef}
          className="mt-6 overflow-hidden rounded-2xl border border-[#E7DED8] bg-white shadow-sm scroll-mt-24"
        >
          <div className="flex overflow-x-auto border-b border-[#E7DED8] bg-[#FAF7F5] no-scrollbar">
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`shrink-0 whitespace-nowrap border-b-2 px-5 py-3.5 text-xs font-extrabold transition sm:text-sm cursor-pointer ${
                    active
                      ? 'border-[#4A1525] bg-white text-[#4A1525]'
                      : 'border-transparent text-[#5C474E] hover:text-[#4A1525]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="p-5 sm:p-7">
            {activeTab === 'description' && (
              <div className="space-y-3">
                <h2 className="font-display text-lg font-extrabold text-[#1F1216]">
                  {product.name}
                </h2>
                {(() => {
                  const descLines = splitDescriptionToLines(
                    product.description ||
                      'منتج أصلي مختار بعناية من AYA SALAH GALLERY\nجودة عالية وتغليف آمن\nشحن سريع لجميع محافظات مصر'
                  );
                  return (
                    <ul className="space-y-2 pr-1 text-sm leading-relaxed text-[#3B242B]">
                      {descLines.map((line, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <span
                            aria-hidden="true"
                            className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#4A1525]"
                          />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  );
                })()}
              </div>
            )}

            {activeTab === 'specs' && (
              <div>
                <h2 className="mb-3 font-display text-base font-extrabold text-[#4A1525]">
                  مواصفات المنتج
                </h2>
                <dl className="divide-y divide-[#F0E9E4] rounded-xl border border-[#E7DED8] text-sm">
                  {product.product_code && (
                    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                      <dt className="text-[#5C474E]">رمز المنتج (SKU)</dt>
                      <dd dir="ltr" className="font-mono font-bold text-[#1F1216]">
                        {product.product_code}
                      </dd>
                    </div>
                  )}
                  {category && (
                    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                      <dt className="text-[#5C474E]">القسم</dt>
                      <dd className="font-bold text-[#1F1216]">{category.name}</dd>
                    </div>
                  )}
                  {branch && (
                    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                      <dt className="text-[#5C474E]">النوع / الفرع</dt>
                      <dd className="font-bold text-[#1F1216]">{branch.name}</dd>
                    </div>
                  )}
                  {product.warranty && (
                    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
                      <dt className="text-[#5C474E]">الضمان</dt>
                      <dd className="font-bold text-[#4A1525]">{product.warranty}</dd>
                    </div>
                  )}
                  {specs.map((spec) => (
                    <div key={spec.key} className="flex items-center justify-between gap-4 px-4 py-2.5">
                      <dt className="text-[#5C474E]">{spec.key}</dt>
                      <dd className="font-semibold text-[#1F1216] text-left">{spec.value}</dd>
                    </div>
                  ))}
                  {specs.length === 0 && !product.warranty && !category && !product.product_code && (
                    <p className="p-4 text-xs text-[#5C474E]">
                      تواصلي معنا عبر واتساب لأي استفسار إضافي حول المواصفات الفنية.
                    </p>
                  )}
                </dl>
              </div>
            )}

            {activeTab === 'reviews' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-4">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-3xl font-extrabold text-[#4A1525] tabular-nums">
                      {reviewsData.ratingAverage.toFixed(1)}
                    </span>
                    <div>
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`h-4 w-4 ${
                              s <= Math.round(reviewsData.ratingAverage)
                                ? 'fill-[#F59E0B] text-[#F59E0B]'
                                : 'text-[#D6C7BE]'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="mt-0.5 text-xs text-[#5C474E] tabular-nums">
                        بناءً على {reviewsData.reviewCount} تقييم من عملاء المتجر
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  {reviewsData.reviews.map((rev) => (
                    <div
                      key={rev.id}
                      className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-4"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-extrabold text-[#1F1216]">{rev.author}</span>
                          <span className="text-[#5C474E]"> · {rev.city}</span>
                        </div>
                        <span className="text-[#7A6169]">{rev.dateLabel}</span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={`h-3.5 w-3.5 ${
                              s <= rev.rating
                                ? 'fill-[#F59E0B] text-[#F59E0B]'
                                : 'text-[#D6C7BE]'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-[#3B242B]">{rev.comment}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'brand' && (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#4A1525] text-[#FBBF24]">
                  <Award className="h-6 w-6" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="font-display text-base font-extrabold text-[#4A1525]">
                    {settings.store_name || BRAND_NAME}
                  </h2>
                  <p className="text-sm leading-relaxed text-[#3B242B]">
                    {settings.hero_welcome_text ||
                      'متجر متخصص في الأجهزة المنزلية والمنتجات السعودية الأصلية بجودة مضمونة، وتغليف احترافي، ودعم مستمر عبر واتساب قبل وبعد البيع.'}
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'shipping' && (
              <div className="space-y-3 text-sm text-[#3B242B]">
                <div className="flex items-start gap-3 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-4">
                  <Truck className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" />
                  <div>
                    <p className="font-extrabold text-[#4A1525]">التوصيل لجميع محافظات مصر</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#5C474E]">
                      {shippingStopped
                        ? 'حساب مصاريف الشحن متوقف حالياً على المتجر بالكامل (الشحن = 0 ج.م في السلة والفاتورة).'
                        : settings.free_shipping_enabled && settings.free_shipping_threshold > 0
                        ? `شحن مجاني تلقائي للطلبات فوق ${formatCurrency(
                            settings.free_shipping_threshold
                          )}، ومصاريف شحن مناسبة تُحسب تلقائياً حسب المحافظة.`
                        : 'يتم احتساب مصاريف الشحن بدقة عند اختيار المحافظة داخل السلة قبل تأكيد الطلب.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-4">
                  <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" />
                  <p className="text-xs leading-relaxed text-[#5C474E]">
                    معاينة المنتج متاحة عند الاستلام مع الدفع نقداً للمندوب أو الدفع الآمن عبر إنستا باي وفودافون كاش.
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Sticky Bottom Purchase Bar (per 66778.png) */}
      <div className="fixed inset-x-0 bottom-0 z-40 max-w-full overflow-x-clip border-t border-[#E7DED8] bg-white/95 px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] shadow-[0_-4px_16px_rgba(74,21,37,0.08)] backdrop-blur-sm sm:px-4">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E7DED8] bg-[#FAF7F5] sm:h-11 sm:w-11">
              {activeImg ? (
                <img
                  src={activeImg}
                  alt={product.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain p-0.5"
                />
              ) : (
                <Package className="h-5 w-5 text-[#7A6169]" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-extrabold text-[#1F1216] sm:max-w-xs">
                {product.name}
              </p>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="font-mono text-sm font-extrabold text-[#4A1525] tabular-nums">
                  {formatCurrency(pricing.finalPrice)}
                </span>
                {pricing.compareAtPrice && pricing.hasDiscount && (
                  <span className="font-mono text-[11px] text-[#7A6169] line-through decoration-[#E11D48] tabular-nums">
                    {formatCurrency(pricing.compareAtPrice)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto sm:shrink-0">
            <div className="hidden items-center overflow-hidden rounded-lg border border-[#D6C7BE] bg-[#FAF7F5] sm:inline-flex">
              <button
                type="button"
                disabled={outOfStock || quantity <= 1}
                onClick={decrementQty}
                aria-label="تقليل الكمية"
                className="flex h-9 w-8 items-center justify-center text-[#4A1525] disabled:opacity-40 cursor-pointer"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-7 text-center font-mono text-xs font-bold tabular-nums">
                {quantity}
              </span>
              <button
                type="button"
                disabled={outOfStock || quantity >= maxQty}
                onClick={incrementQty}
                aria-label="زيادة الكمية"
                className="flex h-9 w-8 items-center justify-center text-[#4A1525] disabled:opacity-40 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              disabled={outOfStock}
              onClick={handleBuyNowClick}
              className="min-h-[42px] min-w-0 rounded-xl bg-[#FBBF24] px-3 py-2 text-center text-xs font-extrabold leading-tight text-[#1F1216] transition hover:bg-[#F59E0B] disabled:opacity-50 cursor-pointer sm:px-4 sm:whitespace-nowrap"
            >
              اشترِ الآن
            </button>
            <button
              type="button"
              disabled={outOfStock}
              onClick={() => onAddToCart(product, activeVariant, quantity)}
              className="min-h-[42px] min-w-0 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-3 py-2 text-center text-xs font-bold leading-tight text-white transition hover:brightness-110 disabled:opacity-50 cursor-pointer sm:px-4 sm:whitespace-nowrap"
            >
              إضافة للسلة
            </button>
          </div>
        </div>
      </div>
      <ProductImageLightbox
        open={lightboxOpen}
        images={images}
        activeIndex={safeActiveIdx}
        productName={product.name}
        onClose={() => setLightboxOpen(false)}
        onIndexChange={setActiveImgIdx}
      />
    </div>
  );
};
