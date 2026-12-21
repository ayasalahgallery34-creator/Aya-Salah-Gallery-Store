import React from 'react';
import { motion } from 'motion/react';
import { ArrowDown, ShieldCheck, Truck, CreditCard, PackageCheck } from 'lucide-react';
import type { StoreSettings } from '../types';
import { formatCurrency, isStoreShippingStopped } from '../lib/pricing';

interface BridesShelfHeroProps {
  settings: StoreSettings;
  onScrollToCatalog: () => void;
}

export const BridesShelfHero: React.FC<BridesShelfHeroProps> = ({
  settings,
  onScrollToCatalog,
}) => {
  const shippingStopped = isStoreShippingStopped(settings);
  const freeShippingText = shippingStopped
    ? 'استلام وتوصيل مرن'
    : settings.free_shipping_enabled && settings.free_shipping_threshold > 0
    ? `شحن مجاني للطلبات فوق ${formatCurrency(settings.free_shipping_threshold)}`
    : 'توصيل سريع لجميع محافظات مصر';

  return (
    <section
      id="top"
      className="relative overflow-hidden border-b border-[#CBD5E1] bg-gradient-to-b from-white via-[#F4F6FA] to-[#F4F6FA] text-[#0F172A]"
    >
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-12">
        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="flex flex-col justify-center lg:col-span-7"
          >
            <p className="text-xs font-extrabold tracking-wide text-[#0284C7]">
              المنتجات السعودية الأصلية · الأجهزة المنزلية الحديثة
            </p>
            <h1 className="mt-2 font-display text-3xl font-extrabold leading-tight text-[#1E3A8A] sm:text-4xl lg:text-5xl">
              {settings.store_name}
            </h1>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#334155] sm:text-lg">
              {settings.hero_welcome_text}
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onScrollToCatalog}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-[#1E3A8A] to-[#1D4ED8] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-110 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>تصفّح المنتجات</span>
                <ArrowDown className="h-4 w-4" />
              </button>
              <a
                href={`https://wa.me/${(settings.whatsapp_intl || '201555089792').replace(/[^\d]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-5 py-3 text-sm font-bold text-[#1E3A8A] shadow-xs transition hover:border-[#0284C7] hover:text-[#0284C7] whitespace-nowrap shrink-0"
              >
                <span>استشارة عبر واتساب</span>
                <span dir="ltr" className="font-mono text-xs tabular-nums">
                  {settings.whatsapp_number || '01555089792'}
                </span>
              </a>
            </div>
          </motion.div>

          {/* Store Service Highlights (no duplicate category cards) */}
          <div className="flex flex-col justify-center lg:col-span-5">
            <div className="grid h-full grid-cols-2 gap-3">
              {[
                { title: 'جودة أصلية ومضمونة', sub: 'منتجات مختارة بعناية لبيتك', color: '#1E3A8A' },
                { title: 'شحن سريع لكل المحافظات', sub: freeShippingText, color: '#0284C7' },
                { title: 'دفع مرن وآمن', sub: 'إيزي كاش · إنستا باي · عند الاستلام', color: '#4F46E5' },
                { title: 'ضمان ومتابعة مباشرة', sub: 'خدمة عملاء عبر واتساب', color: '#EA580C' },
              ].map((item) => (
                <div
                  key={item.title}
                  className="flex flex-col justify-between rounded-2xl border border-[#CBD5E1] bg-white p-4 shadow-sm"
                >
                  <span className="h-1.5 w-10 rounded-full" style={{ backgroundColor: item.color }} />
                  <div className="mt-5">
                    <p className="font-display text-sm font-extrabold text-[#0F172A]">{item.title}</p>
                    <p className="mt-1 text-xs text-slate-600">{item.sub}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Full-width trust strip */}
        <div className="mt-8 grid grid-cols-2 gap-4 border-t border-[#CBD5E1] pt-6 md:grid-cols-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 shrink-0 text-[#4F46E5]" />
            <div>
              <p className="text-xs font-extrabold text-[#0F172A]">جودة مضمونة</p>
              <p className="text-[11px] text-slate-600">منتجات أصلية ومختارة بعناية</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Truck className="h-5 w-5 shrink-0 text-[#0284C7]" />
            <div>
              <p className="text-xs font-extrabold text-[#0F172A]">شحن سريع</p>
              <p className="text-[11px] text-slate-600">{freeShippingText}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <CreditCard className="h-5 w-5 shrink-0 text-[#2563EB]" />
            <div>
              <p className="text-xs font-extrabold text-[#0F172A]">دفع آمن</p>
              <p className="text-[11px] text-slate-600">كاش · إنستا باي · إيزي كاش</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <PackageCheck className="h-5 w-5 shrink-0 text-[#EA580C]" />
            <div>
              <p className="text-xs font-extrabold text-[#0F172A]">معاينة قبل الاستلام</p>
              <p className="text-[11px] text-slate-600">تأكيد الطلب مباشرة عبر واتساب</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
