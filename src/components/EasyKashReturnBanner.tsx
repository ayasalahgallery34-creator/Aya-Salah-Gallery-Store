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
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white p-6 text-center text-[#1E293B] shadow-2xl">
        <button
          type="button"
          onClick={() => setVisible(false)}
          aria-label="إغلاق"
          className="absolute left-3 top-3 rounded-lg p-1.5 text-slate-500 hover:bg-[#F0F9FF] cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>

        {status === 'paid' ? (
          <>
            <CheckCircle2 className="mx-auto h-12 w-12 text-[#2563EB]" />
            <h3 className="mt-3 font-display text-xl font-extrabold">تم تأكيد الدفع بنجاح</h3>
            <p className="mt-2 text-sm text-slate-600">
              شكراً لتسوقك من AYA SALAH GALLERY. جاري تجهيز طلبك الآن.
            </p>
          </>
        ) : status === 'failed' ? (
          <>
            <XCircle className="mx-auto h-12 w-12 text-[#E11D48]" />
            <h3 className="mt-3 font-display text-xl font-extrabold">لم تكتمل عملية الدفع</h3>
            <p className="mt-2 text-sm text-slate-600">
              يمكنك إعادة المحاولة أو التواصل معنا عبر واتساب لإتمام الطلب بطريقة دفع أخرى.
            </p>
          </>
        ) : (
          <>
            <Clock className="mx-auto h-12 w-12 text-[#F59E0B]" />
            <h3 className="mt-3 font-display text-xl font-extrabold">
              {polling ? 'جاري التحقق من حالة الدفع...' : 'عملية الدفع قيد المراجعة'}
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              سنقوم بتحديث حالة طلبك فور وصول التأكيد من بوابة إيزي كاش.
            </p>
          </>
        )}

        {statusData && (
          <div className="mt-4 space-y-1 rounded-xl border border-[#DBEAFE] bg-[#F0F9FF] p-3 text-xs text-right">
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
          className="mt-5 w-full rounded-xl bg-[#2563EB] py-2.5 text-sm font-bold text-white cursor-pointer hover:bg-[#1D4ED8]"
        >
          متابعة التسوق
        </button>
      </div>
    </div>
  );
};
