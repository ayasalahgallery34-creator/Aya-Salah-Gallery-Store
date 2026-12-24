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
  const hoverPausedRef = useRef(false);
  const touchPausedRef = useRef(false);
  const tabHiddenRef = useRef(false);
  const lastTouchEndMsRef = useRef(0);
  const offsetRef = useRef<number | null>(null);
  const [hiddenAfterTimeout, setHiddenAfterTimeout] = useState(false);

  const phrasesKey = JSON.stringify(
    phrases.map((p) => String(p || '').trim()).filter(Boolean)
  );

  const cleanPhrases = useMemo(
    () => JSON.parse(phrasesKey) as string[],
    [phrasesKey]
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
  }, [effectiveTimedSeconds, phrasesKey]);

  // Drive seamless continuous movement via requestAnimationFrame + GPU translate3d
  // so it never stalls under OS/browser prefers-reduced-motion CSS animation overrides.
  useEffect(() => {
    if (shouldHide) return;
    const trackEl = trackRef.current;
    const copyEl = copyRef.current;
    if (!trackEl || !copyEl || halfTrackItems.length === 0) return;

    let halfWidth = copyEl.getBoundingClientRect().width;
    if (halfWidth > 0) {
      if (offsetRef.current === null || offsetRef.current < -halfWidth || offsetRef.current >= 0) {
        offsetRef.current = -halfWidth;
      }
      trackEl.style.transform = `translate3d(${offsetRef.current}px, 0, 0)`;
    } else if (offsetRef.current === null) {
      offsetRef.current = 0;
    }

    const measure = () => {
      const nextWidth = copyEl.getBoundingClientRect().width;
      if (nextWidth > 0) {
        halfWidth = nextWidth;
        if (offsetRef.current === null || offsetRef.current < -halfWidth || offsetRef.current >= 0) {
          offsetRef.current = -halfWidth;
        }
        trackEl.style.transform = `translate3d(${offsetRef.current}px, 0, 0)`;
      }
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(copyEl);

    let disposed = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!disposed) measure();
      });
    }

    let rafId = 0;
    let lastTime = performance.now();
    tabHiddenRef.current = typeof document !== 'undefined' ? document.hidden : false;

    const releaseTouchPause = () => {
      touchPausedRef.current = false;
      lastTouchEndMsRef.current = Date.now();
    };

    const handleVisibilityChange = () => {
      const hidden = document.hidden;
      tabHiddenRef.current = hidden;
      if (!hidden) {
        hoverPausedRef.current = false;
        touchPausedRef.current = false;
        lastTime = performance.now();
        measure();
      }
    };

    const handleWindowBlur = () => {
      hoverPausedRef.current = false;
      touchPausedRef.current = false;
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('touchend', releaseTouchPause, { passive: true });
    window.addEventListener('touchcancel', releaseTouchPause, { passive: true });
    window.addEventListener('pointerup', releaseTouchPause, { passive: true });
    window.addEventListener('pointercancel', releaseTouchPause, { passive: true });

    const tick = (now: number) => {
      const dt = Math.min(64, Math.max(0, now - lastTime)) / 1000;
      lastTime = now;

      if (halfWidth <= 0) {
        const nextWidth = copyEl.getBoundingClientRect().width;
        if (nextWidth > 0) {
          halfWidth = nextWidth;
          offsetRef.current = -halfWidth;
          trackEl.style.transform = `translate3d(${offsetRef.current}px, 0, 0)`;
        }
      }

      const isPaused = hoverPausedRef.current || touchPausedRef.current || tabHiddenRef.current;
      if (!isPaused && halfWidth > 0) {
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
      disposed = true;
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('touchend', releaseTouchPause);
      window.removeEventListener('touchcancel', releaseTouchPause);
      window.removeEventListener('pointerup', releaseTouchPause);
      window.removeEventListener('pointercancel', releaseTouchPause);
    };
  }, [halfTrackItems, cycleDurationSec, shouldHide]);

  if (cleanPhrases.length === 0 || shouldHide) return null;

  const isProduct = variant === 'product';

  return (
    <div
      dir="ltr"
      role="region"
      aria-label={label}
      onMouseEnter={() => {
        // Ignore synthetic mouseenter fired immediately after touch interactions
        if (Date.now() - lastTouchEndMsRef.current < 700 || touchPausedRef.current) return;
        hoverPausedRef.current = true;
      }}
      onMouseLeave={() => {
        hoverPausedRef.current = false;
      }}
      onTouchStart={() => {
        touchPausedRef.current = true;
      }}
      onTouchEnd={() => {
        touchPausedRef.current = false;
        hoverPausedRef.current = false;
        lastTouchEndMsRef.current = Date.now();
      }}
      onTouchCancel={() => {
        touchPausedRef.current = false;
        hoverPausedRef.current = false;
        lastTouchEndMsRef.current = Date.now();
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch') touchPausedRef.current = true;
      }}
      onPointerUp={(e) => {
        if (e.pointerType === 'touch') {
          touchPausedRef.current = false;
          hoverPausedRef.current = false;
          lastTouchEndMsRef.current = Date.now();
        }
      }}
      onPointerCancel={() => {
        touchPausedRef.current = false;
        hoverPausedRef.current = false;
        lastTouchEndMsRef.current = Date.now();
      }}
      onPointerLeave={() => {
        hoverPausedRef.current = false;
      }}
      className={`promo-marquee-wrapper relative block w-full max-w-full shrink-0 min-h-[36px] overflow-hidden select-none bg-gradient-to-l from-[#991B1B] via-[#B91C1C] to-[#991B1B] text-white ${
        isProduct
          ? 'rounded-xl border border-[#7F1D1D]'
          : 'border-b border-[#7F1D1D]'
      } ${className}`}
    >
      <div
        ref={trackRef}
        dir="ltr"
        className="promo-marquee-track min-h-[36px] shrink-0 items-center py-2 text-xs font-extrabold tracking-wide sm:text-[13px]"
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
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FBD148]" />
                <span>{phrase}</span>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};
