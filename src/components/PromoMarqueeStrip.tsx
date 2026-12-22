import React, { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';

interface PromoMarqueeStripProps {
  phrases: string[];
  speedSeconds?: number;
  label?: string;
  variant?: 'global' | 'product';
  className?: string;
}

export const PromoMarqueeStrip: React.FC<PromoMarqueeStripProps> = ({
  phrases,
  speedSeconds = 28,
  label = 'شريط العروض الترويجية',
  variant = 'global',
  className = '',
}) => {
  const [pausedByTouch, setPausedByTouch] = useState(false);

  const cleanPhrases = useMemo(
    () => phrases.map((p) => String(p || '').trim()).filter(Boolean),
    [phrases]
  );

  // Repeat enough items per half so even 1 short phrase fills wide desktop viewports cleanly
  const halfTrackItems = useMemo(() => {
    if (cleanPhrases.length === 0) return [];
    const targetMinItems = cleanPhrases.length < 4 ? Math.max(4, cleanPhrases.length * 2) : cleanPhrases.length;
    const out: string[] = [];
    while (out.length < targetMinItems) {
      for (const phrase of cleanPhrases) {
        out.push(phrase);
        if (out.length >= targetMinItems * 2) break;
      }
      if (out.length >= 16) break;
    }
    return out;
  }, [cleanPhrases]);

  if (cleanPhrases.length === 0) return null;

  const durationSec = Math.max(12, Math.min(90, Number(speedSeconds) || 28));
  const isProduct = variant === 'product';

  return (
    <div
      role="region"
      aria-label={label}
      onTouchStart={() => setPausedByTouch(true)}
      onTouchEnd={() => setPausedByTouch(false)}
      onTouchCancel={() => setPausedByTouch(false)}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch') setPausedByTouch(true);
      }}
      onPointerUp={(e) => {
        if (e.pointerType === 'touch') setPausedByTouch(false);
      }}
      className={`promo-marquee-wrapper relative w-full max-w-full overflow-hidden select-none ${
        isProduct
          ? 'rounded-xl border border-[#E2D5C8] bg-[#F4EDE6] text-[#350D19]'
          : 'border-y border-[#350D19]/15 bg-[#350D19] text-[#FEF3C7]'
      } ${className}`}
    >
      <div
        dir="ltr"
        data-paused={pausedByTouch ? 'true' : 'false'}
        style={{ animationDuration: `${durationSec}s` }}
        className="promo-marquee-track py-2 text-xs font-bold tracking-wide sm:text-[13px]"
      >
        {[0, 1].map((copyIdx) => (
          <div
            key={`marquee-copy-${copyIdx}`}
            aria-hidden={copyIdx === 1}
            className="flex shrink-0 items-center"
          >
            {halfTrackItems.map((phrase, idx) => (
              <span
                key={`marquee-item-${copyIdx}-${idx}`}
                dir="rtl"
                className="inline-flex shrink-0 items-center gap-3 px-4 whitespace-nowrap sm:px-6"
              >
                <Sparkles
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isProduct ? 'text-[#B45309]' : 'text-[#FBBF24]'
                  }`}
                />
                <span>{phrase}</span>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};
