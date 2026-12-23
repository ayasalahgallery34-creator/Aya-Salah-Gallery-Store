import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react';

interface ProductImageLightboxProps {
  open: boolean;
  images: string[];
  activeIndex: number;
  productName: string;
  onClose: () => void;
  onIndexChange: (nextIndex: number) => void;
}

export const ProductImageLightbox: React.FC<ProductImageLightboxProps> = ({
  open,
  images,
  activeIndex,
  productName,
  onClose,
  onIndexChange,
}) => {
  const [isZoomed, setIsZoomed] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState<{ x: number; y: number }>({ x: 50, y: 50 });
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    moved: boolean;
  }>({ active: false, pointerId: null, startX: 0, startY: 0, moved: false });
  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const thumbsContainerRef = useRef<HTMLDivElement | null>(null);

  const count = images.length;
  const safeIndex = count > 0 ? ((activeIndex % count) + count) % count : 0;
  // Physical right-to-left strip inside a dir="ltr" flex track:
  // DOM order [img(N-1), ..., img(1), img(0)]
  // -> img(0) starts rightmost, img(1) sits to its LEFT, img(2) further LEFT.
  // So moving right (deltaX > 0) or clicking Right Arrow slides the track RIGHT,
  // bringing the LEFT image (index + 1) smoothly into view.
  const reversedImages = useMemo(() => [...images].reverse(), [images]);
  const displayIndex = count > 0 ? count - 1 - safeIndex : 0;

  const showImageToLeft = () => {
    if (count <= 1) return;
    setIsZoomed(false);
    setDragOffsetPx(0);
    onIndexChange((safeIndex + 1) % count);
  };

  const showImageToRight = () => {
    if (count <= 1) return;
    setIsZoomed(false);
    setDragOffsetPx(0);
    onIndexChange((safeIndex - 1 + count) % count);
  };

  useEffect(() => {
    if (!open) return;
    setIsZoomed(false);
    setZoomOrigin({ x: 50, y: 50 });
    setDragOffsetPx(0);
    setIsDragging(false);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' && count > 1) {
        setIsZoomed(false);
        setDragOffsetPx(0);
        onIndexChange((safeIndex + 1) % count);
      } else if (e.key === 'ArrowLeft' && count > 1) {
        setIsZoomed(false);
        setDragOffsetPx(0);
        onIndexChange((safeIndex - 1 + count) % count);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, safeIndex, count, onClose, onIndexChange]);

  useEffect(() => {
    if (!open) return;
    const container = thumbsContainerRef.current;
    const thumb = thumbRefs.current[safeIndex];
    if (container && thumb) {
      const targetLeft =
        thumb.offsetLeft - container.clientWidth / 2 + thumb.offsetWidth / 2;
      container.scrollTo({ left: targetLeft, behavior: 'smooth' });
    }
  }, [open, safeIndex]);

  if (!open || count === 0) return null;

  const updateZoomOrigin = (clientX: number, clientY: number, rect: DOMRect) => {
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    setZoomOrigin({ x, y });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    if (!isZoomed && count > 1) {
      setIsDragging(true);
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors on synthetic events
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isZoomed) {
      updateZoomOrigin(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
      return;
    }
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId || count <= 1) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    if (!state.moved && Math.abs(dx) > 6 && Math.abs(dx) > Math.abs(dy)) {
      state.moved = true;
    }
    if (state.moved) {
      setDragOffsetPx(Math.max(-180, Math.min(180, dx)));
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const state = dragRef.current;
    if (!state.active || (state.pointerId !== null && e.pointerId !== state.pointerId)) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    const wasMoved = state.moved;
    dragRef.current = { active: false, pointerId: null, startX: 0, startY: 0, moved: false };
    setIsDragging(false);
    setDragOffsetPx(0);

    if (!cancelled && !isZoomed && count > 1 && Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy)) {
      // Exact required directional mapping:
      // Swipe/drag RIGHT (dx > 0) -> show image to the LEFT ((prev + 1) % count)
      // Swipe/drag LEFT (dx < 0) -> show image to the RIGHT ((prev - 1 + count) % count)
      if (dx > 0) {
        onIndexChange((safeIndex + 1) % count);
      } else {
        onIndexChange((safeIndex - 1 + count) % count);
      }
      return;
    }

    if (!cancelled && !wasMoved) {
      if (isZoomed) {
        setIsZoomed(false);
      } else {
        updateZoomOrigin(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
        setIsZoomed(true);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`عرض صور ${productName} بملء الشاشة`}
      className="fixed inset-0 z-[100] flex flex-col bg-[#16090D]/96 text-white backdrop-blur-sm select-none"
    >
      {/* Top toolbar */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span
            dir="ltr"
            className="shrink-0 rounded-full bg-white/12 px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-[#FBD148]"
          >
            {safeIndex + 1} / {count}
          </span>
          <p className="truncate text-xs font-bold text-white/90 sm:text-sm">{productName}</p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setIsZoomed((z) => !z)}
            aria-label={isZoomed ? 'تصغير الصورة' : 'تكبير الصورة'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20 cursor-pointer"
          >
            {isZoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق عرض الصورة"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-[#DC2626] hover:border-[#DC2626] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Main full-screen viewport */}
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          dir="ltr"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishDrag(e, false)}
          onPointerCancel={(e) => finishDrag(e, true)}
          className={`relative h-full w-full overflow-hidden ${
            isZoomed ? 'cursor-zoom-out touch-none' : count > 1 ? 'cursor-grab active:cursor-grabbing touch-pan-y' : 'cursor-zoom-in'
          }`}
        >
          {isZoomed ? (
            <div className="flex h-full w-full items-center justify-center p-4 sm:p-8">
              <img
                src={images[safeIndex]}
                alt={`${productName} ${safeIndex + 1}`}
                draggable={false}
                referrerPolicy="no-referrer"
                style={{
                  transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                  transform: 'scale(2.1)',
                }}
                className="max-h-[82vh] max-w-[92vw] object-contain transition-transform duration-100"
              />
            </div>
          ) : (
            <div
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
                    key={`lb-slide-${origIdx}-${imgUrl}`}
                    className="flex h-full w-full shrink-0 items-center justify-center p-3 sm:p-8"
                  >
                    <img
                      src={imgUrl}
                      alt={`${productName} ${origIdx + 1}`}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full rounded-xl bg-white object-contain p-2 shadow-2xl sm:max-h-[78vh] sm:max-w-[88vw] sm:p-3"
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Inverted RTL Arrow Controls:
            Right arrow button -> shows image to the LEFT
            Left arrow button  -> shows image to the RIGHT */}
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
              className="absolute right-3 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-[#1F1216]/75 text-white shadow-lg backdrop-blur-sm transition hover:bg-[#FBD148] hover:text-[#11221A] sm:right-5 sm:h-12 sm:w-12 cursor-pointer"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                showImageToRight();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label="عرض الصورة على اليمين"
              className="absolute left-3 top-1/2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-[#1F1216]/75 text-white shadow-lg backdrop-blur-sm transition hover:bg-[#FBD148] hover:text-[#11221A] sm:left-5 sm:h-12 sm:w-12 cursor-pointer"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
          </>
        )}
      </div>

      {/* Bottom thumbnails & synced indicator dots */}
      {count > 1 && (
        <div className="shrink-0 border-t border-white/10 bg-[#16090D]/90 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mb-2 flex items-center justify-center gap-1.5" dir="rtl">
            {images.map((_, idx) => (
              <button
                key={`lb-dot-${idx}`}
                type="button"
                onClick={() => {
                  setIsZoomed(false);
                  onIndexChange(idx);
                }}
                aria-label={`عرض الصورة ${idx + 1}`}
                aria-current={idx === safeIndex ? 'true' : undefined}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === safeIndex ? 'w-5 bg-[#FBD148]' : 'w-1.5 bg-white/40 hover:bg-white/75'
                }`}
              />
            ))}
          </div>
          <div
            ref={thumbsContainerRef}
            dir="rtl"
            className="mx-auto flex max-w-4xl items-center justify-center gap-2 overflow-x-auto pb-0.5 no-scrollbar"
          >
            {images.map((imgUrl, idx) => (
              <button
                key={`lb-thumb-${idx}-${imgUrl}`}
                ref={(el) => {
                  thumbRefs.current[idx] = el;
                }}
                type="button"
                onClick={() => {
                  setIsZoomed(false);
                  onIndexChange(idx);
                }}
                aria-label={`صورة مصغرة ${idx + 1}`}
                aria-current={idx === safeIndex ? 'true' : undefined}
                className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 bg-white p-0.5 transition sm:h-16 sm:w-16 cursor-pointer ${
                  idx === safeIndex
                    ? 'border-[#FBD148] ring-2 ring-[#FBD148]/40'
                    : 'border-white/20 opacity-70 hover:opacity-100'
                }`}
              >
                <img
                  src={imgUrl}
                  alt={`${productName} ${idx + 1}`}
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
  );
};
