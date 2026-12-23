import React, { useEffect, useState } from 'react';
import { Clock, Tag } from 'lucide-react';
import type { Offer } from '../types';
import { formatCountdown, isOfferActiveNow } from '../lib/pricing';

interface PromoOffersStripProps {
  offers: Offer[];
  onFilterDiscounted: () => void;
}

export const PromoOffersStrip: React.FC<PromoOffersStripProps> = ({
  offers,
  onFilterDiscounted,
}) => {
  const [nowMs, setNowMs] = useState(Date.now());
  const activeOffers = offers.filter((o) => isOfferActiveNow(o, nowMs));

  useEffect(() => {
    if (activeOffers.length === 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeOffers.length]);

  if (activeOffers.length === 0) return null;

  return (
    <section className="w-full max-w-full overflow-x-clip border-b border-[#991B1B] bg-gradient-to-l from-[#991B1B] via-[#DC2626] to-[#B91C1C] text-white">
      <div className="mx-auto max-w-7xl px-4 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-extrabold text-white">
            <Tag className="h-4 w-4 text-[#FDE047]" />
            <span>العروض النشطة الآن</span>
          </div>
          <button
            type="button"
            onClick={onFilterDiscounted}
            className="rounded-lg bg-white px-3.5 py-1.5 text-xs font-extrabold text-[#991B1B] shadow-xs transition hover:bg-[#FEE2E2] cursor-pointer whitespace-nowrap shrink-0"
          >
            عرض المنتجات المخفضة فقط
          </button>
        </div>

        <div className="mt-3 flex gap-3 overflow-x-auto pb-1 no-scrollbar">
          {activeOffers.map((offer) => {
            const countdown = formatCountdown(offer.ends_at, nowMs);
            return (
              <div
                key={offer.id}
                className="flex min-w-[260px] max-w-[calc(100vw-2rem)] shrink-0 flex-col justify-between rounded-xl border border-white/25 bg-white p-3.5 text-[#1F1216] shadow-xs sm:max-w-[360px]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-sm font-extrabold text-[#1F1216]">{offer.title}</p>
                    {offer.description && (
                      <p className="mt-0.5 text-xs text-[#5C474E] line-clamp-1">
                        {offer.description}
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 rounded-md bg-[#DC2626] px-2 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
                    {offer.discount_type === 'percentage'
                      ? `خصم ${offer.discount_value}%`
                      : `${offer.discount_value} ج.م`}
                  </span>
                </div>
                {countdown && (
                  <div className="mt-2.5 flex items-center gap-1.5 border-t border-[#FEE2E2] pt-2 text-[11px] font-semibold text-[#5C474E]">
                    <Clock className="h-3.5 w-3.5 text-[#DC2626]" />
                    <span>ينتهي خلال:</span>
                    <span dir="ltr" className="font-mono font-bold text-[#991B1B] tabular-nums">
                      {countdown}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
