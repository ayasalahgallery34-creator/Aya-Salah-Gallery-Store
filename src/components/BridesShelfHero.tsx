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
      className="relative overflow-hidden border-b border-[#E7DED8] bg-gradient-to-b from-white via-[#FAF7F5] to-[#FAF7F5] text-[#1F1216]"
    >
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-12">
        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="flex flex-col justify-center lg:col-span-7"
          >
            <p className="text-xs font-extrabold tracking-wide text-[#D97706]">
              المنتجات السعودية الأصلية · الأجهزة المنزلية الحديثة
            </p>
            <h1 className="mt-2 font-display text-3xl font-extrabold leading-tight text-[#4A1525] sm:text-4xl lg:text-5xl">
              {settings.store_name}
            </h1>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#5C474E] sm:text-lg">
              {settings.hero_welcome_text}
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onScrollToCatalog}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-110 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>تصفّح المنتجات</span>
                <ArrowDown className="h-4 w-4 text-[#FBBF24]" />
              </button>
              <a
                href={`https://wa.me/${(settings.whatsapp_intl || '201555089792').replace(/[^\d]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-[#D6C7BE] bg-white px-5 py-3 text-sm font-bold text-[#4A1525] shadow-xs transition hover:border-[#D97706] hover:text-[#B45309] whitespace-nowrap shrink-0"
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
                { title: 'جودة أصلية ومضمونة', sub: 'منتجات مختارة بعناية لبيتك', color: '#4A1525' },
                { title: 'شحن سريع لكل المحافظات', sub: freeShippingText, color: '#D97706' },
                { title: 'دفع مرن وآمن', sub: 'إيزي كاش · إنستا باي · عند الاستلام', color: '#6B1D34' },
                { title: 'ضمان ومتابعة مباشرة', sub: 'خدمة عملاء عبر واتساب', color: '#EA580C' },
              ].map((item) => (
                <div
                  key={item.title}
                  className="flex flex-col justify-between rounded-2xl border border-[#E7DED8] bg-white p-4 shadow-sm"
                >
                  <span className="h-1.5 w-10 rounded-full" style={{ backgroundColor: item.color }} />
                  <div className="mt-5">
                    <p className="font-display text-sm font-extrabold text-[#1F1216]">{item.title}</p>
                    <p className="mt-1 text-xs text-[#5C474E]">{item.sub}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Full-width trust strip */}
        <div className="mt-8 grid grid-cols-2 gap-4 border-t border-[#E7DED8] pt-6 md:grid-cols-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 shrink-0 text-[#4A1525]" />
            <div>
              <p className="text-xs font-extrabold text-[#1F1216]">جودة مضمونة</p>
              <p className="text-[11px] text-[#5C474E]">منتجات أصلية ومختارة بعناية</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Truck className="h-5 w-5 shrink-0 text-[#D97706]" />
            <div>
              <p className="text-xs font-extrabold text-[#1F1216]">شحن سريع</p>
              <p className="text-[11px] text-[#5C474E]">{freeShippingText}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <CreditCard className="h-5 w-5 shrink-0 text-[#6B1D34]" />
            <div>
              <p className="text-xs font-extrabold text-[#1F1216]">دفع آمن</p>
              <p className="text-[11px] text-[#5C474E]">كاش · إنستا باي · إيزي كاش</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <PackageCheck className="h-5 w-5 shrink-0 text-[#EA580C]" />
            <div>
              <p className="text-xs font-extrabold text-[#1F1216]">معاينة قبل الاستلام</p>
              <p className="text-[11px] text-[#5C474E]">تأكيد الطلب مباشرة عبر واتساب</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
