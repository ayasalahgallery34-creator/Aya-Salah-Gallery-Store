import React from 'react';
import { MapPin, Phone, MessageCircle, Facebook, Instagram, Lock } from 'lucide-react';
import type { StoreSettings } from '../types';
import {
  BRAND_FACEBOOK_URL,
  BRAND_LOGO_URL,
  BRAND_NAME,
  BRAND_WHATSAPP_INTL,
  BRAND_WHATSAPP_NUMBER,
} from '../lib/brand';

interface FooterProps {
  settings: StoreSettings;
  onOpenAdmin: () => void;
}

export const Footer: React.FC<FooterProps> = ({ settings, onOpenAdmin }) => {
  const phone = settings.whatsapp_number || BRAND_WHATSAPP_NUMBER;
  const intl = (settings.whatsapp_intl || BRAND_WHATSAPP_INTL).replace(/[^\d]/g, '') || BRAND_WHATSAPP_INTL;
  const facebookUrl = BRAND_FACEBOOK_URL;

  return (
    <footer className="mt-16 border-t border-[#CBD5E1] bg-white text-[#0F172A]">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="grid gap-8 md:grid-cols-3">
          <div>
            <div className="flex items-center gap-3">
              <img
                src={settings.logo_url || BRAND_LOGO_URL}
                alt={settings.store_name || BRAND_NAME}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-full border border-[#CBD5E1] bg-[#F4F6FA] object-cover"
              />
              <div>
                <h3 dir="ltr" className="font-display text-lg font-extrabold text-[#1E3A8A] text-right">
                  {settings.store_name || BRAND_NAME}
                </h3>
                <p className="text-xs text-slate-600">{settings.brand_subtitle}</p>
              </div>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-slate-600">
              المنتجات السعودية والأجهزة المنزلية الحديثة في بيتك. جودة مضمونة، تغليف آمن، وتوصيل لجميع محافظات مصر.
            </p>
          </div>

          <div>
            <h4 className="font-display text-sm font-extrabold text-[#1E3A8A]">التواصل والموقع</h4>
            <ul className="mt-4 space-y-3 text-sm text-[#1E293B]">
              <li className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 shrink-0 text-[#2563EB]" />
                <a
                  href={`tel:${phone}`}
                  dir="ltr"
                  className="font-mono hover:text-[#1D4ED8] tabular-nums"
                >
                  {phone}
                </a>
              </li>
              <li className="flex items-center gap-2.5">
                <MessageCircle className="h-4 w-4 shrink-0 text-[#0284C7]" />
                <a
                  href={`https://wa.me/${intl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#1D4ED8]"
                >
                  تواصل مباشر عبر واتساب
                </a>
              </li>
              {settings.address && (
                <li className="flex items-start gap-2.5">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" />
                  <span>{settings.address}</span>
                </li>
              )}
            </ul>
          </div>

          <div>
            <h4 className="font-display text-sm font-extrabold text-[#1E3A8A]">روابط سريعة</h4>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:opacity-90"
                style={{ backgroundColor: '#1877F2' }}
              >
                <Facebook className="h-4 w-4" />
                <span>فيسبوك</span>
              </a>
              {settings.instagram_url && (
                <a
                  href={settings.instagram_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-[#CBD5E1] bg-[#F4F6FA] px-3.5 py-2 text-xs font-bold text-[#1E3A8A] transition hover:border-[#0284C7]"
                >
                  <Instagram className="h-4 w-4 text-[#EA580C]" />
                  <span>إنستجرام</span>
                </a>
              )}
              <button
                type="button"
                onClick={onOpenAdmin}
                className="inline-flex items-center gap-2 rounded-xl border border-[#CBD5E1] bg-[#F4F6FA] px-3.5 py-2 text-xs font-bold text-[#0F172A] transition hover:border-[#1E3A8A] hover:text-[#1E3A8A] cursor-pointer"
              >
                <Lock className="h-4 w-4" />
                <span>لوحة الإدارة</span>
              </button>
            </div>
            <p className="mt-6 text-xs text-slate-600">
              طرق الدفع المتاحة: الدفع عند الاستلام · إنستا باي · فودافون كاش · إيزي كاش (بطاقات، محافظ وتقسيط).
            </p>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-[#CBD5E1] pt-5 text-xs text-slate-600">
          <span>
            © {new Date().getFullYear()} {settings.store_name || BRAND_NAME}. جميع الحقوق محفوظة.
          </span>
          <span dir="ltr" className="font-mono font-semibold text-[#0F172A]">
            {phone}
          </span>
        </div>
      </div>
    </footer>
  );
};
