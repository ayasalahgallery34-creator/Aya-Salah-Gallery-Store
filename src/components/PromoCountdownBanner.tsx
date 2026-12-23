import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Flame } from 'lucide-react';
import type { Offer, StoreSettings } from '../types';
import { extractPromoBannerConfig } from '../lib/brand';
import { isOfferActiveNow } from '../lib/pricing';

interface PromoCountdownBannerProps {
  settings: StoreSettings;
  offers: Offer[];
  onShopOffers: () => void;
}

interface TimeLeftParts {
  days: string;
  hours: string;
  minutes: string;
  seconds: string;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function computeTimeLeft(targetMs: number, nowMs: number): TimeLeftParts {
  const diff = Math.max(0, targetMs - nowMs);
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diff % (1000 * 60)) / 1000);
  return {
    days: pad2(days),
    hours: pad2(hours),
    minutes: pad2(minutes),
    seconds: pad2(seconds),
  };
}

function getFallbackTargetMs(): number {
  const now = new Date();
  const target = new Date(now);
  // Count down to the end of a rolling 3-day window at 23:59:59 local time
  target.setDate(now.getDate() + 2);
  target.setHours(23, 59, 59, 999);
  return target.getTime();
}

export const PromoCountdownBanner: React.FC<PromoCountdownBannerProps> = ({
  settings,
  offers,
  onShopOffers,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const config = useMemo(() => extractPromoBannerConfig(settings), [settings]);

  // Nearest active offer with a valid future end date (fallback when Admin hasn't overridden banner date)
  const featuredOffer = useMemo(() => {
    const active = offers
      .filter((o) => isOfferActiveNow(o, nowMs) && o.ends_at)
      .map((o) => ({ offer: o, endMs: Date.parse(o.ends_at as string) }))
      .filter((x) => !Number.isNaN(x.endMs) && x.endMs > nowMs)
      .sort((a, b) => a.endMs - b.endMs);
    return active[0]?.offer || null;
  }, [offers, nowMs]);

  const fallbackTargetMs = useMemo(() => getFallbackTargetMs(), []);

  const targetMs = useMemo(() => {
    if (config.ends_at) {
      const parsed = Date.parse(config.ends_at);
      if (!Number.isNaN(parsed)) return parsed;
    }
    if (featuredOffer?.ends_at) {
      const parsed = Date.parse(featuredOffer.ends_at);
      if (!Number.isNaN(parsed)) return parsed;
    }
    return fallbackTargetMs;
  }, [config.ends_at, featuredOffer, fallbackTargetMs]);

  useEffect(() => {
    if (!config.enabled) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [config.enabled]);

  if (!config.enabled) return null;

  // Hide automatically only if an explicit custom end date has already passed
  if (config.ends_at) {
    const parsed = Date.parse(config.ends_at);
    if (!Number.isNaN(parsed) && parsed <= nowMs) return null;
  }

  const rawPm = (settings.payment_methods || {}) as Record<string, unknown>;
  const hasExplicitBanner = Boolean(rawPm.__promo_banner__ && typeof rawPm.__promo_banner__ === 'object');

  const displayTitle = hasExplicitBanner
    ? config.title
    : featuredOffer?.title || config.title;
  const displaySubtitle = hasExplicitBanner
    ? config.subtitle
    : featuredOffer?.description || config.subtitle;
  const displayCta = config.cta_label || 'تسوّق العروض';

  const parts = computeTimeLeft(targetMs, nowMs);

  const units: { value: string; label: string }[] = [
    { value: parts.days, label: 'يوم' },
    { value: parts.hours, label: 'ساعة' },
    { value: parts.minutes, label: 'دقيقة' },
    { value: parts.seconds, label: 'ثانية' },
  ];

  return (
    <section
      aria-label="بانر العد التنازلي للعروض"
      className="relative w-full max-w-full overflow-hidden border-y border-[#7F1D1D] bg-gradient-to-l from-[#991B1B] via-[#DC2626] to-[#B91C1C] text-white shadow-sm"
    >
      <div className="relative mx-auto flex w-full max-w-7xl min-w-0 flex-col items-center justify-between gap-2.5 px-4 py-2.5 sm:px-6 md:flex-row md:gap-4">
        {/* Title & subtitle */}
        <div className="flex min-w-0 max-w-full items-center gap-2.5 text-center md:text-right">
          <span className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-[#FDE047] ring-1 ring-white/25 shadow-xs">
            <Flame className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="font-display text-xs font-extrabold leading-tight text-white sm:text-sm line-clamp-2 sm:line-clamp-1">
              {displayTitle}
            </p>
            {displaySubtitle && (
              <p className="mt-0.5 text-[11px] font-semibold text-[#FEE2E2] line-clamp-1">
                {displaySubtitle}
              </p>
            )}
          </div>
        </div>

        {/* Countdown boxes + CTA */}
        <div className="flex max-w-full flex-wrap items-center justify-center gap-2 shrink-0 sm:gap-3">
          <div
            dir="ltr"
            aria-label="الوقت المتبقي للعرض"
            className="flex items-center gap-1.5"
          >
            {units.map((unit, idx) => (
              <React.Fragment key={unit.label}>
                <div className="flex min-w-[44px] flex-col items-center justify-center rounded-lg border border-white/30 bg-white px-2 py-1 shadow-xs sm:min-w-[48px]">
                  <span className="font-mono text-sm font-extrabold leading-none text-[#991B1B] tabular-nums sm:text-[15px]">
                    {unit.value}
                  </span>
                  <span className="mt-0.5 text-[9px] font-bold leading-none text-[#5C474E]">
                    {unit.label}
                  </span>
                </div>
                {idx < units.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="font-mono text-xs font-extrabold text-[#FDE047]"
                  >
                    :
                  </span>
                )}
              </React.Fragment>
            ))}
          </div>

          <button
            type="button"
            onClick={onShopOffers}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold text-[#991B1B] shadow-xs transition hover:bg-[#FEE2E2] whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FDE047]"
          >
            <span>{displayCta}</span>
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
};
