import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  XCircle,
  Copy,
  Check,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';

type ResultKind = 'success' | 'pending' | 'failed';

function resolveResultKind(rawStatus: string): ResultKind {
  const s = rawStatus.trim().toUpperCase();
  if (s === 'PAID' || s === 'SUCCESS' || s === 'SUCCEEDED' || s === 'COMPLETED') {
    return 'success';
  }
  if (
    s === 'FAILED' ||
    s === 'FAIL' ||
    s === 'ERROR' ||
    s === 'CANCELLED' ||
    s === 'CANCELED' ||
    s === 'EXPIRED' ||
    s === 'DECLINED' ||
    s === 'REJECTED'
  ) {
    return 'failed';
  }
  return 'pending';
}

export const PaymentResultPage: React.FC = () => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const details = useMemo(() => {
    const params =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : new URLSearchParams();

    const rawStatus =
      params.get('status') ||
      params.get('paymentStatus') ||
      params.get('state') ||
      '';
    const voucher =
      params.get('voucher') ||
      params.get('voucherCode') ||
      params.get('Voucher') ||
      '';
    const customerReference =
      params.get('customerReference') ||
      params.get('customer_reference') ||
      '';
    const easykashRef =
      params.get('easykashRef') ||
      params.get('easykash_ref') ||
      params.get('ref') ||
      '';
    const paymentMethod = params.get('PaymentMethod') || params.get('paymentMethod') || '';
    const amount = params.get('Amount') || params.get('amount') || '';

    return {
      rawStatus: rawStatus.trim(),
      kind: resolveResultKind(rawStatus),
      voucher: voucher.trim(),
      customerReference: customerReference.trim(),
      easykashRef: easykashRef.trim(),
      paymentMethod: paymentMethod.trim(),
      amount: amount.trim(),
    };
  }, []);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleBackToStore = () => {
    if (typeof window !== 'undefined') {
      window.location.assign('/');
    }
  };

  const config =
    details.kind === 'success'
      ? {
          icon: <CheckCircle2 className="h-12 w-12 text-[#15803D]" />,
          badgeBg: 'bg-[#F0FDF4] border-[#86EFAC] text-[#15803D]',
          title: 'تم استلام عملية الدفع',
          description:
            'شكراً لك! تم توجيهك بنجاح من بوابة EasyKash. سيتم تأكيد حالة الطلب تلقائياً عند وصول إشعار الدفع الموثّق إلى الخادم.',
        }
      : details.kind === 'failed'
      ? {
          icon: <XCircle className="h-12 w-12 text-[#DC2626]" />,
          badgeBg: 'bg-[#FEF2F2] border-[#FCA5A5] text-[#DC2626]',
          title: 'لم تكتمل عملية الدفع',
          description:
            'تعذّر إتمام الدفع أو تم إلغاء العملية. يمكنك العودة إلى المتجر والمحاولة مرة أخرى أو اختيار وسيلة دفع أخرى.',
        }
      : {
          icon: <Clock className="h-12 w-12 text-[#D97706]" />,
          badgeBg: 'bg-[#FFFBEB] border-[#FCD34D] text-[#B45309]',
          title: 'طلبك في انتظار إتمام الدفع',
          description: details.voucher
            ? 'يرجى استخدام كود الدفع (Voucher) الموضح أدناه لإتمام السداد قبل انتهاء المدة المحددة.'
            : 'طلبك مسجل حالياً في انتظار تأكيد الدفع من بوابة EasyKash.',
        };

  return (
    <div
      dir="rtl"
      className="flex min-h-screen flex-col items-center justify-center bg-[#FAF7F5] px-4 py-12 text-[#1F1216]"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E7DED8] bg-white p-6 text-center shadow-lg sm:p-8">
        <div
          className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full border ${config.badgeBg}`}
        >
          {config.icon}
        </div>

        <h1 className="mt-5 font-display text-xl font-extrabold text-[#350D19] sm:text-2xl">
          {config.title}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#5C474E]">
          {config.description}
        </p>

        {details.voucher && (
          <div className="mt-5 rounded-xl border border-[#D97706]/50 bg-[#FFFBEB] p-4 text-right">
            <p className="text-xs font-bold text-[#B45309]">كود الدفع (Voucher)</p>
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#FCD34D] bg-white px-3 py-2.5">
              <span
                dir="ltr"
                className="font-mono text-base font-extrabold tracking-wider text-[#350D19] select-all"
              >
                {details.voucher}
              </span>
              <button
                type="button"
                onClick={() => void handleCopy('voucher', details.voucher)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#4A1525] px-3 py-1.5 text-xs font-bold text-white transition hover:brightness-110 cursor-pointer"
              >
                {copiedKey === 'voucher' ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>نسخ</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {(details.customerReference || details.easykashRef || details.amount || details.paymentMethod) && (
          <div className="mt-5 space-y-2 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-4 text-right text-xs">
            {details.customerReference && (
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#5C474E]">رقم مرجع الطلب</span>
                <span dir="ltr" className="font-mono font-bold text-[#1F1216]">
                  {details.customerReference}
                </span>
              </div>
            )}
            {details.easykashRef && (
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#5C474E]">مرجع EasyKash</span>
                <span dir="ltr" className="font-mono font-bold text-[#1F1216]">
                  {details.easykashRef}
                </span>
              </div>
            )}
            {details.amount && (
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#5C474E]">المبلغ</span>
                <span dir="ltr" className="font-mono font-bold text-[#1F1216]">
                  {details.amount} EGP
                </span>
              </div>
            )}
            {details.paymentMethod && (
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#5C474E]">الوسيلة</span>
                <span className="font-bold text-[#1F1216]">{details.paymentMethod}</span>
              </div>
            )}
          </div>
        )}

        <div className="mt-5 flex items-start gap-2 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-3 text-right text-[11px] font-semibold text-[#5C474E]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#4A1525]" />
          <span>
            ملاحظة: لا يُعتبر الطلب مدفوعاً من هذه الصفحة بمفردها؛ يتم اعتماد حالة الدفع فقط بعد التحقق الأمني على الخادم من إشعار EasyKash الموقّع.
          </span>
        </div>

        <button
          type="button"
          onClick={handleBackToStore}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-110 cursor-pointer"
        >
          <ArrowRight className="h-4 w-4" />
          <span>العودة إلى المتجر</span>
        </button>
      </div>
    </div>
  );
};
