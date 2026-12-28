import React from 'react';
import { CreditCard, ShieldCheck, Wallet, CalendarClock } from 'lucide-react';
import type { PaymentMethodKey } from '../types';

export type EasyKashPlanKey =
  | 'easykash_cards'
  | 'easykash_wallets'
  | 'easykash_installments';

export function isEasyKashPlanKey(key: PaymentMethodKey): key is EasyKashPlanKey {
  return (
    key === 'easykash_cards' ||
    key === 'easykash_wallets' ||
    key === 'easykash_installments'
  );
}

interface EasyKashLogoItem {
  name: string;
  src?: string;
}

interface EasyKashOptionCard {
  key: EasyKashPlanKey;
  title: string;
  subtitle: string;
  logos: EasyKashLogoItem[];
  icon: 'cards' | 'wallets' | 'installments';
}

const EASYKASH_CARDS: EasyKashOptionCard[] = [
  {
    key: 'easykash_cards',
    title: 'الدفع بالبطاقات البنكية (فيزا Visa / ماستركارد Mastercard / ميزة Meeza) أو Apple Pay',
    subtitle: 'عبر بوابة EasyKash الآمنة',
    logos: [
      { name: 'Visa', src: '/payment-logos/visa.png' },
      { name: 'Mastercard' },
      { name: 'ميزة', src: '/payment-logos/meeza.jpeg' },
      { name: 'Apple Pay', src: '/payment-logos/apple-pay.svg' },
    ],
    icon: 'cards',
  },
  {
    key: 'easykash_wallets',
    title: 'الدفع بالمحافظ الإلكترونية - فوري - أمان',
    subtitle: 'عبر بوابة EasyKash الآمنة',
    logos: [
      { name: 'فوري', src: '/payment-logos/fawry.png' },
      { name: 'أمان', src: '/payment-logos/aman.png' },
    ],
    icon: 'wallets',
  },
  {
    key: 'easykash_installments',
    title: 'الدفع بالتقسيط',
    subtitle: 'عبر بوابة EasyKash الآمنة',
    logos: [
      { name: 'البنك الأهلي المصري', src: '/payment-logos/nbe.jpg' },
      { name: 'بنك مصر', src: '/payment-logos/banque-misr.jpg' },
      { name: 'ValU' },
      { name: 'أمان', src: '/payment-logos/aman.png' },
      { name: 'Contact', src: '/payment-logos/contact.webp' },
      { name: 'TRU', src: '/payment-logos/tru.jpeg' },
      { name: 'Klivvr', src: '/payment-logos/klivvr.jpeg' },
      { name: 'سهولة' },
    ],
    icon: 'installments',
  },
];

interface EasyKashPaymentOptionsProps {
  radioName: string;
  selectedMethod: PaymentMethodKey;
  onSelect: (key: EasyKashPlanKey) => void;
  email: string;
  onEmailChange: (value: string) => void;
  borderClassName?: string;
}

export const EasyKashPaymentOptions: React.FC<EasyKashPaymentOptionsProps> = ({
  radioName,
  selectedMethod,
  onSelect,
  email,
  onEmailChange,
  borderClassName = 'border-[#D6C7BE]',
}) => {
  return (
    <>
      {EASYKASH_CARDS.map((card) => {
        const isSelected = selectedMethod === card.key;
        const Icon =
          card.icon === 'cards'
            ? CreditCard
            : card.icon === 'wallets'
            ? Wallet
            : CalendarClock;

        return (
          <label
            key={card.key}
            className={`block cursor-pointer rounded-xl border p-3 transition ${
              isSelected
                ? 'border-[#4A1525] bg-[#FAF7F5] ring-1 ring-[#4A1525]/20'
                : `${borderClassName} bg-white hover:border-[#D97706]`
            }`}
          >
            <div className="flex items-start gap-3">
              <input
                type="radio"
                name={radioName}
                checked={isSelected}
                onChange={() => onSelect(card.key)}
                className="mt-1 shrink-0 accent-[#4A1525]"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-start gap-2 text-sm font-bold leading-snug text-[#1F1216]">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#4A1525]" />
                  <span>{card.title}</span>
                </div>

                <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#5C474E]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />
                  <span>{card.subtitle}</span>
                </div>

                {/* Uniform-height white badges: real attached logo images without distortion/cropping, text for unattached ones */}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {card.logos.map((logo) =>
                    logo.src ? (
                      <span
                        key={`${card.key}-${logo.name}`}
                        title={logo.name}
                        className="inline-flex h-9 w-[68px] shrink-0 items-center justify-center rounded-lg border border-[#E7DED8] bg-white p-1 shadow-[0_1px_2px_rgba(53,13,25,0.05)]"
                      >
                        <img
                          src={logo.src}
                          alt={logo.name}
                          loading="lazy"
                          className="max-h-full max-w-full object-contain"
                        />
                      </span>
                    ) : (
                      <span
                        key={`${card.key}-${logo.name}`}
                        dir="auto"
                        className="inline-flex h-9 min-w-[68px] shrink-0 items-center justify-center rounded-lg border border-[#E7DED8] bg-white px-2.5 text-center text-[11px] font-extrabold leading-none text-[#350D19] shadow-[0_1px_2px_rgba(53,13,25,0.05)] whitespace-nowrap"
                      >
                        {logo.name}
                      </span>
                    )
                  )}
                </div>

                {isSelected && (
                  <div className="mt-3 space-y-2 rounded-lg border border-[#E7DED8] bg-white p-2.5 text-xs">
                    <p className="text-[#5C474E]">
                      سيتم حفظ طلبك بحالة انتظار وتحويلك مباشرة إلى صفحة الدفع الآمنة لدى EasyKash لإتمام العملية.
                    </p>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#350D19]">
                        البريد الإلكتروني لإيصال الدفع (اختياري)
                      </label>
                      <input
                        type="text"
                        inputMode="email"
                        autoComplete="email"
                        dir="ltr"
                        value={email}
                        onChange={(e) => onEmailChange(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        placeholder="example@email.com"
                        className="w-full rounded-lg border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 text-right text-xs text-[#1F1216] focus:border-[#4A1525] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </label>
        );
      })}
    </>
  );
};
