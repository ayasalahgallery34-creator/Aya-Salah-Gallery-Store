import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, XCircle, X } from 'lucide-react';
import { formatCurrency } from '../lib/pricing';

interface EasyKashStatusPayload {
  orderId?: string;
  orderNumber?: number;
  invoiceCode?: string;
  paymentStatus?: 'paid' | 'pending' | 'failed' | string;
  paymentChannel?: string | null;
  paymentReference?: string | null;
  totalAmount?: number;
}

export const EasyKashReturnBanner: React.FC = () => {
  const [visible, setVisible] = useState(false);
  const [statusData, setStatusData] = useState<EasyKashStatusPayload | null>(null);
  const [polling, setPolling] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('easykash_return') !== '1') return;

    const orderId = params.get('orderId') || '';
    const invoiceCode = params.get('invoiceCode') || '';
    if (!orderId && !invoiceCode) return;

    setVisible(true);
    setPolling(true);

    params.delete('easykash_return');
    params.delete('orderId');
    params.delete('invoiceCode');
    const cleanSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);

    let cancelled = false;
    let attempts = 0;

    const poll = async () => {
      attempts += 1;
      try {
        const res = await fetch(
          `/api/easykash/status?orderId=${encodeURIComponent(orderId)}&invoiceCode=${encodeURIComponent(
            invoiceCode
          )}`
        );
        const json = (await res.json().catch(() => ({}))) as EasyKashStatusPayload;
        if (cancelled) return;
        setStatusData(json);

        const st = String(json.paymentStatus || 'pending').toLowerCase();
        if (st === 'paid' || st === 'failed' || attempts >= 4) {
          setPolling(false);
          return;
        }
      } catch {
        if (attempts >= 4) {
          setPolling(false);
          return;
        }
      }
      window.setTimeout(poll, 3000);
    };

    void poll();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!visible) return null;

  const status = String(statusData?.paymentStatus || 'pending').toLowerCase();

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-md rounded-2xl border border-[#E7DED8] bg-white p-6 text-center text-[#1F1216] shadow-2xl">
        <button
          type="button"
          onClick={() => setVisible(false)}
          aria-label="إغلاق"
          className="absolute left-3 top-3 rounded-lg p-1.5 text-[#5C474E] hover:bg-[#FAF7F5] cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>

        {status === 'paid' ? (
          <>
            <CheckCircle2 className="mx-auto h-12 w-12 text-[#D97706]" />
            <h3 className="mt-3 font-display text-xl font-extrabold text-[#4A1525]">تم تأكيد الدفع بنجاح</h3>
            <p className="mt-2 text-sm text-[#5C474E]">
              شكراً لتسوقك من AYA SALAH GALLERY. جاري تجهيز طلبك الآن.
            </p>
          </>
        ) : status === 'failed' ? (
          <>
            <XCircle className="mx-auto h-12 w-12 text-[#E11D48]" />
            <h3 className="mt-3 font-display text-xl font-extrabold text-[#4A1525]">لم تكتمل عملية الدفع</h3>
            <p className="mt-2 text-sm text-[#5C474E]">
              يمكنك إعادة المحاولة أو التواصل معنا عبر واتساب لإتمام الطلب بطريقة دفع أخرى.
            </p>
          </>
        ) : (
          <>
            <Clock className="mx-auto h-12 w-12 text-[#D97706]" />
            <h3 className="mt-3 font-display text-xl font-extrabold text-[#4A1525]">
              {polling ? 'جاري التحقق من حالة الدفع...' : 'عملية الدفع قيد المراجعة'}
            </h3>
            <p className="mt-2 text-sm text-[#5C474E]">
              سنقوم بتحديث حالة طلبك فور وصول التأكيد من بوابة إيزي كاش.
            </p>
          </>
        )}

        {statusData && (
          <div className="mt-4 space-y-1 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-3 text-xs text-right">
            {statusData.orderNumber && (
              <p>
                رقم الطلب: <strong className="font-mono">#{statusData.orderNumber}</strong>
              </p>
            )}
            {statusData.invoiceCode && (
              <p>
                كود الفاتورة: <strong className="font-mono">{statusData.invoiceCode}</strong>
              </p>
            )}
            {statusData.paymentReference && (
              <p>
                المرجع: <strong className="font-mono">{statusData.paymentReference}</strong>
              </p>
            )}
            {typeof statusData.totalAmount === 'number' && (
              <p>
                المبلغ: <strong className="font-mono">{formatCurrency(statusData.totalAmount)}</strong>
              </p>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setVisible(false)}
          className="mt-5 w-full rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] py-2.5 text-sm font-bold text-white cursor-pointer hover:brightness-110"
        >
          متابعة التسوق
        </button>
      </div>
    </div>
  );
};
