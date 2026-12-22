import React from 'react';
import { MapPin, Phone, MessageCircle, Facebook, Instagram, Youtube, Lock } from 'lucide-react';
import type { StoreSettings } from '../types';
import {
  BRAND_FACEBOOK_URL,
  BRAND_INSTAGRAM_URL,
  BRAND_LOGO_URL,
  BRAND_NAME,
  BRAND_TIKTOK_URL,
  BRAND_WHATSAPP_NUMBER,
  BRAND_YOUTUBE_URL,
} from '../lib/brand';
import { resolveStoreWhatsAppNumber } from '../lib/whatsapp';

const TikTokIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.34 0 .66.06.96.16V9.02a6.34 6.34 0 0 0-.96-.08A6.33 6.33 0 0 0 3 15.27 6.33 6.33 0 0 0 9.33 21.6a6.33 6.33 0 0 0 6.34-6.33V8.76a8.26 8.26 0 0 0 4.82 1.54V6.86a4.83 4.83 0 0 1-.9-.17Z" />
  </svg>
);

interface FooterProps {
  settings: StoreSettings;
  onOpenAdmin: () => void;
}

export const Footer: React.FC<FooterProps> = ({ settings, onOpenAdmin }) => {
  const phone = settings.whatsapp_number || BRAND_WHATSAPP_NUMBER;
  const intl = resolveStoreWhatsAppNumber(settings);
  const resolveSocialUrl = (raw: string | undefined, fallback: string): string => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return fallback;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return trimmed;
    } catch {
      return fallback;
    }
    return fallback;
  };
  const facebookUrl = resolveSocialUrl(settings.facebook_url, BRAND_FACEBOOK_URL);
  const instagramUrl = resolveSocialUrl(settings.instagram_url, BRAND_INSTAGRAM_URL);

  return (
    <footer className="mt-16 border-t border-[#E7DED8] bg-white text-[#1F1216]">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="grid gap-8 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-3">
              <img
                src={settings.logo_url || BRAND_LOGO_URL}
                alt={settings.store_name || BRAND_NAME}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-full border border-[#D6C7BE] bg-[#FAF7F5] object-cover"
              />
              <div>
                <h3 dir="ltr" className="font-display text-lg font-extrabold text-[#4A1525] text-right">
                  {settings.store_name || BRAND_NAME}
                </h3>
                <p className="text-xs text-[#5C474E]">{settings.brand_subtitle}</p>
              </div>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-[#5C474E]">
              المنتجات السعودية والأجهزة المنزلية الحديثة في بيتك. جودة مضمونة، تغليف آمن، وتوصيل لجميع محافظات مصر.
            </p>
          </div>

          <div>
            <h4 className="font-display text-sm font-extrabold text-[#4A1525]">التواصل والموقع</h4>
            <ul className="mt-4 space-y-3 text-sm text-[#3B242B]">
              <li className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 shrink-0 text-[#D97706]" />
                <a
                  href={`tel:${phone}`}
                  dir="ltr"
                  className="font-mono hover:text-[#4A1525] tabular-nums"
                >
                  {phone}
                </a>
              </li>
              <li className="flex items-center gap-2.5">
                <MessageCircle className="h-4 w-4 shrink-0 text-[#D97706]" />
                <a
                  href={`https://wa.me/${intl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#4A1525]"
                >
                  تواصل مباشر عبر واتساب
                </a>
              </li>
              {settings.address && (
                <li className="flex items-start gap-2.5">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                  <span>{settings.address}</span>
                </li>
              )}
            </ul>
          </div>

          <div>
            <h4 className="font-display text-sm font-extrabold text-[#4A1525]">روابط سريعة</h4>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="فيسبوك"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1877F2] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:opacity-90"
              >
                <Facebook className="h-4 w-4" />
                <span>فيسبوك</span>
              </a>
              <a
                href={BRAND_YOUTUBE_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="يوتيوب"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF0000] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:opacity-90"
              >
                <Youtube className="h-4 w-4" />
                <span>يوتيوب</span>
              </a>
              <a
                href={BRAND_TIKTOK_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="تيك توك"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#000000] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:opacity-90"
              >
                <TikTokIcon className="h-4 w-4" />
                <span>تيك توك</span>
              </a>
              <a
                href={instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="إنستجرام"
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-[#833AB4] via-[#FD1D1D] to-[#F77737] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:opacity-90"
              >
                <Instagram className="h-4 w-4" />
                <span>إنستجرام</span>
              </a>
              <button
                type="button"
                onClick={onOpenAdmin}
                className="inline-flex items-center gap-2 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2 text-xs font-bold text-[#1F1216] transition hover:border-[#4A1525] hover:text-[#4A1525] cursor-pointer"
              >
                <Lock className="h-4 w-4" />
                <span>لوحة الإدارة</span>
              </button>
            </div>
            <p className="mt-6 text-xs text-[#5C474E]">
              طرق الدفع المتاحة: الدفع عند الاستلام · إنستا باي · فودافون كاش.
            </p>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-[#E7DED8] pt-5 text-xs text-[#5C474E]">
          <span>
            © {new Date().getFullYear()} {settings.store_name || BRAND_NAME}. جميع الحقوق محفوظة.
          </span>
          <span dir="ltr" className="font-mono font-semibold text-[#1F1216]">
            {phone}
          </span>
        </div>
      </div>
    </footer>
  );
};
