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
      className="relative overflow-hidden border-b border-[#E2E8F0] bg-gradient-to-b from-[#F0F9FF] via-white to-[#F8FAFC] text-[#1E293B]"
    >
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-12">
        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="flex flex-col justify-center lg:col-span-7"
          >
            <p className="text-xs font-bold tracking-wide text-[#06B6D4]">
              المنتجات السعودية الأصلية · الأجهزة المنزلية الحديثة
            </p>
            <h1 className="mt-2 font-display text-3xl font-extrabold leading-tight text-[#1D4ED8] sm:text-4xl lg:text-5xl">
              {settings.store_name}
            </h1>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
              {settings.hero_welcome_text}
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onScrollToCatalog}
                className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#1D4ED8] cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>تصفّح المنتجات</span>
                <ArrowDown className="h-4 w-4" />
              </button>
              <a
                href={`https://wa.me/${(settings.whatsapp_intl || '201555089792').replace(/[^\d]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-[#DBEAFE] bg-white px-5 py-3 text-sm font-bold text-[#1D4ED8] transition hover:bg-[#F0F9FF] whitespace-nowrap shrink-0"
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
                { title: 'جودة أصلية ومضمونة', sub: 'منتجات مختارة بعناية لبيتك', color: '#2563EB' },
                { title: 'شحن سريع لكل المحافظات', sub: freeShippingText, color: '#06B6D4' },
                { title: 'دفع مرن وآمن', sub: 'إيزي كاش · إنستا باي · عند الاستلام', color: '#38BDF8' },
                { title: 'ضمان ومتابعة مباشرة', sub: 'خدمة عملاء عبر واتساب', color: '#F97316' },
              ].map((item) => (
                <div
                  key={item.title}
                  className="flex flex-col justify-between rounded-2xl border border-[#DBEAFE] bg-white p-4 shadow-xs"
                >
                  <span className="h-1.5 w-8 rounded-full" style={{ backgroundColor: item.color }} />
                  <div className="mt-5">
                    <p className="font-display text-sm font-bold text-[#1E293B]">{item.title}</p>
                    <p className="mt-1 text-xs text-slate-500">{item.sub}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Full-width trust strip */}
        <div className="mt-8 grid grid-cols-2 gap-4 border-t border-[#E2E8F0] pt-6 md:grid-cols-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 shrink-0 text-[#2563EB]" />
            <div>
              <p className="text-xs font-bold text-[#1E293B]">جودة مضمونة</p>
              <p className="text-[11px] text-slate-500">منتجات أصلية ومختارة بعناية</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Truck className="h-5 w-5 shrink-0 text-[#06B6D4]" />
            <div>
              <p className="text-xs font-bold text-[#1E293B]">شحن سريع</p>
              <p className="text-[11px] text-slate-500">{freeShippingText}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <CreditCard className="h-5 w-5 shrink-0 text-[#2563EB]" />
            <div>
              <p className="text-xs font-bold text-[#1E293B]">دفع آمن</p>
              <p className="text-[11px] text-slate-500">كاش · إنستا باي · إيزي كاش</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <PackageCheck className="h-5 w-5 shrink-0 text-[#F97316]" />
            <div>
              <p className="text-xs font-bold text-[#1E293B]">معاينة قبل الاستلام</p>
              <p className="text-[11px] text-slate-500">تأكيد الطلب مباشرة عبر واتساب</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
