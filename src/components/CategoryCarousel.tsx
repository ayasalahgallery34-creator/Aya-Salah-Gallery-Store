import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  Sparkles,
  Home,
  Utensils,
  Coffee,
  Flame,
  Wind,
  Gift,
  Camera,
  Box,
} from 'lucide-react';
import type { Category, Product } from '../types';
import { getCategoryCardImageUrl } from '../lib/brand';

interface CategoryCarouselProps {
  categories: Category[];
  products: Product[];
  selectedCategoryId: string | 'all';
  discountedOnly?: boolean;
  categoryImageOverrides: Record<string, string>;
  isAdminLoggedIn: boolean;
  onSelectCategory: (id: string) => void;
  onEditCategoryImage?: (category: Category) => void;
}

const BADGE_PALETTE = [
  'bg-[#0284C7] text-white', // electric cobalt-cyan
  'bg-[#4F46E5] text-white', // violet-indigo
  'bg-[#EA580C] text-white', // coral-vermilion
  'bg-[#D97706] text-white', // amber-gold
  'bg-[#1E3A8A] text-white', // royal sapphire
  'bg-[#6366F1] text-white', // indigo-violet
];

function renderCategoryIcon(iconName: string | null | undefined, className = 'h-10 w-10') {
  const key = (iconName || '').toLowerCase();
  if (key.includes('kitchen') || key.includes('utensil') || key.includes('cook'))
    return <Utensils className={className} />;
  if (key.includes('coffee') || key.includes('tea')) return <Coffee className={className} />;
  if (key.includes('home') || key.includes('house')) return <Home className={className} />;
  if (key.includes('heat') || key.includes('flame') || key.includes('oven'))
    return <Flame className={className} />;
  if (key.includes('air') || key.includes('wind') || key.includes('fan'))
    return <Wind className={className} />;
  if (key.includes('gift') || key.includes('bride')) return <Gift className={className} />;
  if (key.includes('sparkle')) return <Sparkles className={className} />;
  return <Box className={className} />;
}

const DRAG_THRESHOLD_PX = 28;

export const CategoryCarousel: React.FC<CategoryCarouselProps> = ({
  categories,
  products,
  selectedCategoryId,
  discountedOnly = false,
  categoryImageOverrides,
  isAdminLoggedIn,
  onSelectCategory,
  onEditCategoryImage,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, string>>({});
  const dragStartRef = useRef<{ active: boolean; x: number; moved: boolean }>({
    active: false,
    x: 0,
    moved: false,
  });
  const suppressClickRef = useRef(false);

  const countByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    for (const cat of categories) {
      map[cat.id] = products.filter(
        (p) => p.category_id === cat.id || p.category_id === cat.slug
      ).length;
    }
    return map;
  }, [categories, products]);

  // Sync centered stage card when category is picked from the top bar
  useEffect(() => {
    if (selectedCategoryId === 'all' || discountedOnly) return;
    const idx = categories.findIndex((c) => c.id === selectedCategoryId);
    if (idx >= 0) setActiveIndex(idx);
  }, [selectedCategoryId, discountedOnly, categories]);

  if (categories.length === 0) return null;

  const total = categories.length;
  const goPrev = () => setActiveIndex((prev) => (prev - 1 + total) % total);
  const goNext = () => setActiveIndex((prev) => (prev + 1) % total);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button[data-no-drag="true"]')) return;
    dragStartRef.current = { active: true, x: e.clientX, moved: false };
    suppressClickRef.current = false;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current.active) return;
    const dx = e.clientX - dragStartRef.current.x;
    if (Math.abs(dx) > 10) {
      dragStartRef.current.moved = true;
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current.active) return;
    const dx = e.clientX - dragStartRef.current.x;
    const wasMoved = dragStartRef.current.moved;
    dragStartRef.current.active = false;
    dragStartRef.current.moved = false;

    if (Math.abs(dx) >= DRAG_THRESHOLD_PX) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 150);
      // In RTL, dragging right advances toward previous/right card
      if (dx > 0) goPrev();
      else goNext();
    } else if (wasMoved) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 120);
    }
  };

  // Compute shortest circular signed distance from activeIndex
  const getOffset = (idx: number) => {
    let diff = idx - activeIndex;
    if (diff > total / 2) diff -= total;
    if (diff < -total / 2) diff += total;
    return diff;
  };

  return (
    <section
      className="mx-auto max-w-7xl px-4 pt-8 pb-4 sm:px-6 overflow-hidden"
      aria-label="رف الجهاز التفاعلي"
    >
      {/* Header matching reference composition */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="font-display text-sm font-extrabold text-[#0F172A] sm:text-base">
          رف الجهاز التفاعلي{' '}
          <span className="font-sans text-xs font-medium text-slate-600">
            · اسحب أو حرّك بالأسهم واختر القسم لتصفح منتجاته
          </span>
        </p>
        <span
          dir="ltr"
          className="shrink-0 rounded-full border border-[#0284C7] bg-[#0284C7] px-3 py-1 font-mono text-xs font-extrabold text-white shadow-xs tabular-nums"
        >
          {activeIndex + 1}/{total}
        </span>
      </div>

      {/* Overlapping / Staged Depth Shelf */}
      <div
        className="relative flex h-[340px] w-full items-center justify-center sm:h-[365px] select-none touch-pan-y"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragStartRef.current.active = false;
          dragStartRef.current.moved = false;
        }}
      >
        {/* Outer circular arrow buttons */}
        <button
          type="button"
          data-no-drag="true"
          onClick={goPrev}
          aria-label="القسم السابق"
          className="absolute right-0 sm:right-2 top-1/2 z-40 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#CBD5E1] bg-white text-[#1E3A8A] shadow-md transition hover:border-[#0284C7] hover:bg-[#1E3A8A] hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
        >
          <ChevronRight className="h-5 w-5" />
        </button>

        <button
          type="button"
          data-no-drag="true"
          onClick={goNext}
          aria-label="القسم التالي"
          className="absolute left-0 sm:left-2 top-1/2 z-40 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#CBD5E1] bg-white text-[#1E3A8A] shadow-md transition hover:border-[#0284C7] hover:bg-[#1E3A8A] hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8]"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        {/* Staged cards */}
        <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
          {categories.map((cat, idx) => {
            const offset = getOffset(idx);
            const absOffset = Math.abs(offset);
            const isCenter = offset === 0;
            const isFiltered = selectedCategoryId === cat.id && !discountedOnly;
            const imgUrl = getCategoryCardImageUrl(cat, categoryImageOverrides);
            const showImage = Boolean(imgUrl && failedImages[cat.id] !== imgUrl);
            const count = countByCategory[cat.id] ?? 0;
            const badgeTone = BADGE_PALETTE[idx % BADGE_PALETTE.length];

            // Symmetric staged positioning (RTL visual harmony)
            let translateX = 0;
            let scale = 1;
            let opacity = 1;
            let zIndex = 30;
            let pointerEvents: React.CSSProperties['pointerEvents'] = 'auto';

            if (absOffset === 0) {
              translateX = 0;
              scale = 1;
              opacity = 1;
              zIndex = 30;
            } else if (absOffset === 1) {
              translateX = offset > 0 ? -165 : 165;
              scale = 0.87;
              opacity = 0.82;
              zIndex = 20;
            } else if (absOffset === 2) {
              translateX = offset > 0 ? -300 : 300;
              scale = 0.74;
              opacity = 0.48;
              zIndex = 10;
            } else {
              translateX = offset > 0 ? -360 : 360;
              scale = 0.65;
              opacity = 0;
              zIndex = 0;
              pointerEvents = 'none';
            }

            return (
              <div
                key={cat.id}
                style={{
                  transform: `translateX(${translateX}px) scale(${scale})`,
                  opacity,
                  zIndex,
                  pointerEvents,
                }}
                className={`absolute flex h-[300px] w-[240px] flex-col justify-between overflow-hidden rounded-3xl bg-white p-4 text-center transition-all duration-500 ease-out sm:h-[325px] sm:w-[270px] ${
                  isCenter
                    ? `border-2 ${isFiltered ? 'border-[#0284C7] ring-4 ring-[#38BDF8]/35' : 'border-[#0284C7] ring-2 ring-[#38BDF8]/25'} shadow-2xl`
                    : 'border border-[#CBD5E1] shadow-md hover:border-[#94A3B8]'
                }`}
              >
                {/* Top corner type badge (non-green) */}
                <span
                  aria-hidden="true"
                  className={`absolute right-3.5 top-3.5 z-10 flex h-8 w-8 items-center justify-center rounded-xl shadow-xs ${badgeTone}`}
                >
                  {renderCategoryIcon(cat.icon_name, 'h-4 w-4')}
                </span>

                {/* Admin quick image upload button */}
                {isAdminLoggedIn && onEditCategoryImage && isCenter && (
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditCategoryImage(cat);
                    }}
                    title="تعديل صورة القسم"
                    className="absolute left-3.5 top-3.5 z-10 inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white/95 px-2 py-1 text-[10px] font-bold text-[#1E3A8A] shadow-sm transition hover:bg-[#1E3A8A] hover:text-white cursor-pointer"
                  >
                    <Camera className="h-3 w-3" />
                    <span>صورة</span>
                  </button>
                )}

                {/* Card interactive clickable body */}
                <div
                  role="button"
                  tabIndex={isCenter ? 0 : -1}
                  aria-pressed={isFiltered}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (isCenter) onSelectCategory(cat.id);
                      else setActiveIndex(idx);
                    }
                  }}
                  onClick={() => {
                    if (suppressClickRef.current) return;
                    if (!isCenter) {
                      setActiveIndex(idx);
                    } else {
                      onSelectCategory(cat.id);
                    }
                  }}
                  className="flex flex-1 flex-col items-center justify-between pt-3 cursor-pointer"
                >
                  {/* Image or clean fallback icon */}
                  <div className="flex h-36 w-full items-center justify-center overflow-hidden rounded-2xl bg-[#F4F6FA] border border-[#E2E8F0] p-3">
                    {showImage ? (
                      <img
                        src={imgUrl}
                        alt={cat.name}
                        draggable={false}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({
                            ...prev,
                            [cat.id]: imgUrl,
                          }))
                        }
                        className="h-full w-full object-contain transition duration-300"
                      />
                    ) : (
                      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white border border-[#CBD5E1] text-[#0284C7] shadow-xs">
                        {renderCategoryIcon(cat.icon_name, 'h-8 w-8')}
                      </div>
                    )}
                  </div>

                  {/* Title & product count */}
                  <div className="my-2 px-1">
                    <h3
                      className={`font-display text-base font-extrabold leading-snug line-clamp-2 ${
                        isCenter ? 'text-[#1E3A8A]' : 'text-[#0F172A]'
                      }`}
                    >
                      {cat.name}
                    </h3>
                    <p className="mt-1 text-xs font-semibold text-slate-600 tabular-nums">
                      {count} منتج
                    </p>
                  </div>
                </div>

                {/* Full-width bottom CTA button */}
                <button
                  type="button"
                  data-no-drag="true"
                  onClick={() => {
                    if (!isCenter) {
                      setActiveIndex(idx);
                    } else {
                      onSelectCategory(cat.id);
                    }
                  }}
                  className={`mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-extrabold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] ${
                    isCenter
                      ? 'bg-gradient-to-l from-[#1E3A8A] to-[#1D4ED8] text-white shadow-sm hover:brightness-110'
                      : 'bg-[#F4F6FA] border border-[#CBD5E1] text-[#1E3A8A] hover:border-[#0284C7] hover:text-[#0284C7]'
                  }`}
                >
                  <span>تصفح القسم</span>
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Pagination dots (electric cobalt-cyan) */}
      <div
        className="mt-3 flex items-center justify-center gap-2"
        aria-label="مؤشر صفحات رف الجهاز التفاعلي"
      >
        {categories.map((cat, idx) => {
          const current = idx === activeIndex;
          return (
            <button
              key={`shelf-dot-${cat.id}`}
              type="button"
              onClick={() => setActiveIndex(idx)}
              aria-label={`الانتقال إلى ${cat.name}`}
              aria-current={current ? 'true' : undefined}
              className={`h-2 rounded-full transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] ${
                current ? 'w-7 bg-[#0284C7]' : 'w-2 bg-[#CBD5E1] hover:bg-[#38BDF8]'
              }`}
            />
          );
        })}
      </div>
    </section>
  );
};
