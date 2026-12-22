import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { PromoMarqueeVisibilityMode } from '../types';

interface PromoMarqueeStripProps {
  phrases: string[];
  speedSeconds?: number;
  visibilityMode?: PromoMarqueeVisibilityMode;
  durationSeconds?: number;
  label?: string;
  variant?: 'global' | 'product';
  className?: string;
}

export const PromoMarqueeStrip: React.FC<PromoMarqueeStripProps> = ({
  phrases,
  speedSeconds = 28,
  visibilityMode = 'permanent',
  durationSeconds = 0,
  label = 'شريط العروض الترويجية',
  variant = 'global',
  className = '',
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const copyRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(false);
  const offsetRef = useRef<number | null>(null);
  const [hiddenAfterTimeout, setHiddenAfterTimeout] = useState(false);

  const cleanPhrases = useMemo(
    () => phrases.map((p) => String(p || '').trim()).filter(Boolean),
    [phrases]
  );

  // Repeat enough full phrase cycles per half so each half exceeds wide viewports (zero end-gap)
  const halfTrackItems = useMemo(() => {
    if (cleanPhrases.length === 0) return [];
    const cycleChars = cleanPhrases.reduce((sum, p) => sum + p.length + 6, 0);
    const minItems = 8;
    const minChars = 280;
    const out: string[] = [];
    let totalChars = 0;
    while (out.length < minItems || totalChars < minChars) {
      for (const phrase of cleanPhrases) {
        out.push(phrase);
      }
      totalChars += cycleChars;
      if (out.length >= 24) break;
    }
    return out;
  }, [cleanPhrases]);

  const cycleDurationSec = Math.max(12, Math.min(90, Number(speedSeconds) || 28));
  const phrasesSignature = cleanPhrases.join('||');
  const roundedDuration = Math.round(Number(durationSeconds) || 0);
  const ALLOWED_TIMED_SECONDS = [60, 120, 300, 600, 900, 1800, 3600];
  const effectiveTimedSeconds =
    visibilityMode === 'timed' && ALLOWED_TIMED_SECONDS.includes(roundedDuration)
      ? roundedDuration
      : 0;
  const shouldHide = effectiveTimedSeconds > 0 && hiddenAfterTimeout;

  // Permanent mode: never hide or unmount across reloads, scroll, touch, or hover.
  // Timed mode: auto-hide only after the exact selected duration elapses.
  useEffect(() => {
    setHiddenAfterTimeout(false);
    if (effectiveTimedSeconds <= 0) return;

    const timerId = window.setTimeout(() => {
      setHiddenAfterTimeout(true);
    }, effectiveTimedSeconds * 1000);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [effectiveTimedSeconds, phrasesSignature]);

  // Drive seamless continuous movement via requestAnimationFrame + GPU translate3d
  // so it never stalls under OS/browser prefers-reduced-motion CSS animation overrides.
  useEffect(() => {
    if (shouldHide) return;
    const trackEl = trackRef.current;
    const copyEl = copyRef.current;
    if (!trackEl || !copyEl || halfTrackItems.length === 0) return;

    let halfWidth = copyEl.getBoundingClientRect().width;
    if (offsetRef.current === null || Math.abs(offsetRef.current) > halfWidth) {
      offsetRef.current = halfWidth > 0 ? -halfWidth : 0;
    }

    const measure = () => {
      const nextWidth = copyEl.getBoundingClientRect().width;
      if (nextWidth > 0) {
        halfWidth = nextWidth;
        if (offsetRef.current === null || offsetRef.current < -halfWidth || offsetRef.current >= 0) {
          offsetRef.current = -halfWidth;
        }
      }
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(copyEl);

    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(64, Math.max(0, now - lastTime)) / 1000;
      lastTime = now;

      if (!pausedRef.current && halfWidth > 0) {
        const pxPerSec = Math.max(36, halfWidth / cycleDurationSec);
        let nextOffset = (offsetRef.current ?? -halfWidth) + pxPerSec * dt;
        while (nextOffset >= 0) {
          nextOffset -= halfWidth;
        }
        offsetRef.current = nextOffset;
        trackEl.style.transform = `translate3d(${nextOffset}px, 0, 0)`;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [halfTrackItems, cycleDurationSec, shouldHide]);

  if (cleanPhrases.length === 0 || shouldHide) return null;

  const isProduct = variant === 'product';

  return (
    <div
      role="region"
      aria-label={label}
      onMouseEnter={() => {
        pausedRef.current = true;
      }}
      onMouseLeave={() => {
        pausedRef.current = false;
      }}
      onTouchStart={() => {
        pausedRef.current = true;
      }}
      onTouchEnd={() => {
        pausedRef.current = false;
      }}
      onTouchCancel={() => {
        pausedRef.current = false;
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch') pausedRef.current = true;
      }}
      onPointerUp={(e) => {
        if (e.pointerType === 'touch') pausedRef.current = false;
      }}
      onPointerCancel={() => {
        pausedRef.current = false;
      }}
      onPointerLeave={() => {
        pausedRef.current = false;
      }}
      className={`promo-marquee-wrapper relative w-full max-w-full overflow-hidden select-none bg-[#ECE2D7] text-[#350D19] ${
        isProduct
          ? 'rounded-xl border border-[#DCD0C2]'
          : 'border-b border-[#DCD0C2]'
      } ${className}`}
    >
      <div
        ref={trackRef}
        dir="ltr"
        className="promo-marquee-track py-2 text-xs font-bold tracking-wide sm:text-[13px]"
      >
        {[0, 1].map((copyIdx) => (
          <div
            key={`marquee-copy-${copyIdx}`}
            ref={copyIdx === 0 ? copyRef : undefined}
            aria-hidden={copyIdx === 1}
            className="flex shrink-0 flex-nowrap items-center"
          >
            {halfTrackItems.map((phrase, idx) => (
              <span
                key={`marquee-item-${copyIdx}-${idx}`}
                dir="rtl"
                className="inline-flex shrink-0 items-center gap-3 px-4 whitespace-nowrap sm:px-6"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                <span>{phrase}</span>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};
