import React from 'react';
import { MapPin, Phone, Facebook, Instagram, Youtube, Lock } from 'lucide-react';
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

const WhatsAppGlyph: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M12.04 2a9.9 9.9 0 0 0-8.46 15.05L2.2 21.8l4.88-1.28A9.9 9.9 0 1 0 12.04 2Zm0 18.06a8.16 8.16 0 0 1-4.16-1.14l-.3-.18-2.9.76.77-2.82-.2-.31a8.17 8.17 0 1 1 6.79 3.69Zm4.48-6.11c-.25-.12-1.46-.72-1.69-.8-.22-.08-.39-.12-.55.12-.17.25-.63.8-.78.96-.14.17-.29.19-.54.06a6.75 6.75 0 0 1-1.99-1.23 7.46 7.46 0 0 1-1.38-1.71c-.14-.25-.02-.38.11-.5.11-.11.25-.29.37-.43.13-.15.17-.25.25-.41.08-.17.04-.31-.02-.44-.06-.12-.55-1.33-.76-1.82-.2-.48-.4-.41-.55-.42h-.47c-.16 0-.43.06-.65.31-.23.25-.86.84-.86 2.05s.88 2.38 1.01 2.54c.12.17 1.74 2.66 4.21 3.72.59.25 1.05.41 1.41.52.59.19 1.13.16 1.56.1.47-.07 1.46-.6 1.66-1.17.21-.58.21-1.07.15-1.17-.07-.1-.23-.16-.48-.29Z" />
  </svg>
);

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
                <a
                  href={`https://wa.me/${intl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="واتساب"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#25D366] text-white shadow-xs transition hover:brightness-95"
                >
                  <WhatsAppGlyph className="h-4.5 w-4.5" />
                </a>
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
                title="فيسبوك"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#1877F2] text-white shadow-xs transition hover:opacity-90"
              >
                <Facebook className="h-5 w-5 fill-white stroke-white" />
              </a>
              <a
                href={instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="إنستجرام"
                title="إنستجرام"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-[#FEDA75] via-[#DD2A7B] to-[#8134AF] text-white shadow-xs transition hover:opacity-90"
              >
                <Instagram className="h-5 w-5" />
              </a>
              <a
                href={BRAND_YOUTUBE_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="يوتيوب"
                title="يوتيوب"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#FF0000] text-white shadow-xs transition hover:opacity-90"
              >
                <Youtube className="h-5 w-5" />
              </a>
              <a
                href={BRAND_TIKTOK_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="تيك توك"
                title="تيك توك"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#000000] text-white shadow-xs transition hover:opacity-90"
              >
                <TikTokIcon className="h-5 w-5" />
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
