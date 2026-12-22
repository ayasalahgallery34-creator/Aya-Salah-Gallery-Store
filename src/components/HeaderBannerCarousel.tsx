import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { StoreSettings } from '../types';
import { getActiveHeaderBannerList } from '../lib/brand';

interface HeaderBannerCarouselProps {
  settings: StoreSettings;
}

export const HeaderBannerCarousel: React.FC<HeaderBannerCarouselProps> = ({ settings }) => {
  const [failedSlots, setFailedSlots] = useState<Record<number, boolean>>({});
  const slides = useMemo(
    () => getActiveHeaderBannerList(settings).filter((s) => !failedSlots[s.slot]),
    [settings, failedSlots]
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (activeIndex >= slides.length) {
      setActiveIndex(0);
    }
  }, [slides.length, activeIndex]);

  useEffect(() => {
    if (slides.length <= 1) return;
    const id = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, 5500);
    return () => window.clearInterval(id);
  }, [slides.length]);

  if (slides.length === 0) return null;

  const goPrev = () => setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  const goNext = () => setActiveIndex((prev) => (prev + 1) % slides.length);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || slides.length <= 1) return;
    const delta = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 40) return;
    if (delta > 0) goPrev();
    else goNext();
  };

  return (
    <section
      aria-label="بانر المتجر"
      className="relative w-full overflow-hidden bg-[#FAF7F5]"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="mx-auto max-w-7xl px-0 sm:px-6 sm:pt-4">
        <div className="relative overflow-hidden bg-white shadow-sm sm:rounded-2xl sm:border sm:border-[#E7DED8]">
          <div
            dir="ltr"
            className="flex transition-transform duration-500 ease-out"
            style={{
              transform: `translateX(-${activeIndex * 100}%)`,
            }}
          >
            {slides.map((slide) => (
              <div
                key={`header-slot-${slide.slot}-${slide.url}`}
                className="w-full shrink-0 bg-white"
              >
                <img
                  src={slide.url}
                  alt={`AYA SALAH GALLERY — بانر ${slide.slot}`}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedSlots((prev) => ({
                      ...prev,
                      [slide.slot]: true,
                    }))
                  }
                  className="block h-auto w-full max-w-full max-h-[240px] object-cover object-center sm:max-h-[340px] md:max-h-[380px] lg:max-h-[420px]"
                />
              </div>
            ))}
          </div>

          {slides.length > 1 && (
            <>
              <button
                type="button"
                onClick={goNext}
                aria-label="الشريحة التالية"
                className="absolute right-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full border border-[#D6C7BE] bg-white/90 text-[#4A1525] shadow-md backdrop-blur-sm transition hover:bg-[#4A1525] hover:text-white cursor-pointer"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={goPrev}
                aria-label="الشريحة السابقة"
                className="absolute left-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full border border-[#D6C7BE] bg-white/90 text-[#4A1525] shadow-md backdrop-blur-sm transition hover:bg-[#4A1525] hover:text-white cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>

              <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#E7DED8] bg-white/85 px-3 py-1.5 backdrop-blur-sm">
                {slides.map((slide, idx) => (
                  <button
                    key={`dot-${slide.slot}`}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={`انتقال إلى البانر ${slide.slot}`}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      idx === activeIndex ? 'w-6 bg-[#4A1525]' : 'w-2 bg-[#D6C7BE] hover:bg-[#D97706]'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
};
