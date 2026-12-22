import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Plus,
  Minus,
  Trash2,
  CreditCard,
  Smartphone,
  Wallet,
  Banknote,
  ExternalLink,
  CheckCircle2,
  Loader2,
  Package,
  Copy,
  Check,
} from 'lucide-react';
import type {
  Branch,
  CartItem,
  Category,
  EasyKashOptionId,
  Governorate,
  Offer,
  Order,
  OrderItem,
  PaymentMethodKey,
  StoreSettings,
} from '../types';
import {
  computeEffectivePrice,
  computeShippingFee,
  formatCurrency,
  formatVariantLabel,
  getEffectiveInstallmentMinimum,
  isStoreShippingStopped,
} from '../lib/pricing';
import { getPrimaryProductImage } from '../lib/productMedia';
import { getPaymentMethodConfig, normalizeDigits } from '../lib/brand';
import { supabase } from '../lib/supabase';
import {
  buildWhatsAppInvoiceMessage,
  buildWhatsAppUrl,
  resolveStoreWhatsAppNumber,
} from '../lib/whatsapp';
import { resolveDisplayProductCode } from '../lib/productCode';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  settings: StoreSettings;
  categories: Category[];
  branches: Branch[];
  offers: Offer[];
  governorates: Governorate[];
  onClose: () => void;
  onUpdateQty: (key: string, qty: number) => void;
  onRemoveItem: (key: string) => void;
  onClearCart: () => void;
}

const EASYKASH_OPTIONS: {
  id: EasyKashOptionId;
  group: 'bank_cards' | 'apple_pay' | 'meeza' | 'wallets' | 'installments';
  label: string;
  sub: string;
  isInstallment?: boolean;
}[] = [
  { id: 'card', group: 'bank_cards', label: 'بطاقة بنكية (Visa / Mastercard)', sub: 'دفع إلكتروني فوري وآمن' },
  { id: 'apple_pay', group: 'apple_pay', label: 'Apple Pay', sub: 'دفع سريع عبر أجهزة Apple' },
  { id: 'meeza', group: 'meeza', label: 'بطاقة ميزة', sub: 'بطاقات الدفع الوطنية المصرية' },
  { id: 'mobile_wallets', group: 'wallets', label: 'المحافظ الإلكترونية', sub: 'فودافون · أورانج · اتصالات · WE' },
  { id: 'fawry', group: 'wallets', label: 'فوري (Fawry)', sub: 'كود دفع عبر منافذ فوري' },
  { id: 'aman_cash', group: 'wallets', label: 'أمان كاش', sub: 'دفع نقدي عبر منافذ أمان' },
  { id: 'valu_direct', group: 'installments', label: 'فاليو (ValU)', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'souhoola', group: 'installments', label: 'سهولة (Souhoola)', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'aman_installments', group: 'installments', label: 'أمان تقسيط', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'klivvr', group: 'installments', label: 'كليفر (Klivvr)', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'tru', group: 'installments', label: 'ترو (Tru)', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'contact', group: 'installments', label: 'كونتكت (Contact)', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'nbe_12m', group: 'installments', label: 'البنك الأهلي — 12 شهر', sub: 'تقسيط بنكي', isInstallment: true },
  { id: 'nbe_18m', group: 'installments', label: 'البنك الأهلي — 18 شهر', sub: 'تقسيط بنكي', isInstallment: true },
];

export const CartDrawer: React.FC<CartDrawerProps> = ({
  open,
  items,
  settings,
  categories,
  branches,
  offers,
  governorates,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
}) => {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerPhone2, setCustomerPhone2] = useState('');
  const [governorateId, setGovernorateId] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodKey>('cod');
  const [easyKashOption, setEasyKashOption] = useState<EasyKashOptionId>('card');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<{
    order: Order;
    whatsappUrl: string;
  } | null>(null);
  const [shouldRender, setShouldRender] = useState(open);
  const [entered, setEntered] = useState(false);

  // Manage left-edge slide-in / slide-out transition state
  useEffect(() => {
    if (open) {
      setShouldRender(true);
      const raf = window.requestAnimationFrame(() => {
        setEntered(true);
      });
      return () => window.cancelAnimationFrame(raf);
    }
    setEntered(false);
    const timer = window.setTimeout(() => {
      setShouldRender(false);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [open]);

  const codCfg = getPaymentMethodConfig(settings, 'cod');
  const instapayCfg = getPaymentMethodConfig(settings, 'instapay');
  const vfCfg = getPaymentMethodConfig(settings, 'vodafone_cash');
  const ekCfg = getPaymentMethodConfig(settings, 'easycash');
  const shippingStopped = isStoreShippingStopped(settings);

  // Keep payment method synced to an enabled method if store settings disable the default
  useEffect(() => {
    const enabledMap: Record<PaymentMethodKey, boolean> = {
      cod: codCfg.enabled,
      instapay: instapayCfg.enabled,
      vodafone_cash: vfCfg.enabled,
      easycash: ekCfg.enabled,
    };
    if (!enabledMap[paymentMethod]) {
      const firstEnabled = (['cod', 'instapay', 'vodafone_cash', 'easycash'] as PaymentMethodKey[]).find(
        (k) => enabledMap[k]
      );
      if (firstEnabled) setPaymentMethod(firstEnabled);
    }
  }, [codCfg.enabled, instapayCfg.enabled, vfCfg.enabled, ekCfg.enabled, paymentMethod]);

  const summary = useMemo(() => {
    let subtotal = 0;
    let discountTotal = 0;
    const stockIssues: string[] = [];
    const computedItems = items.map((item) => {
      const safeQty = Math.max(1, Math.round(Number(item.quantity || 1)));
      const price = computeEffectivePrice(
        item.product,
        offers,
        item.variant,
        categories,
        branches
      );
      const stockNum = Number(item.product.stock_quantity ?? 0);
      const isOutOfStock = Number.isFinite(stockNum) && stockNum <= 0;
      const exceedsStock = Number.isFinite(stockNum) && stockNum > 0 && safeQty > stockNum;
      if (item.product.is_active === false) {
        stockIssues.push(`المنتج "${item.product.name}" لم يعد متاحاً للطلب.`);
      } else if (isOutOfStock) {
        stockIssues.push(`المنتج "${item.product.name}" نفدت كميته من المخزون.`);
      } else if (exceedsStock) {
        stockIssues.push(
          `الكمية المطلوبة من "${item.product.name}" (${safeQty}) أكبر من المتوفر بالمخزون (${stockNum}).`
        );
      }
      const lineTotal = price.finalPrice * safeQty;
      subtotal += lineTotal;
      discountTotal += price.discountAmount * safeQty;
      return { item: { ...item, quantity: safeQty }, price, lineTotal, stockNum, isOutOfStock, exceedsStock };
    });

    const originalSubtotal = subtotal + discountTotal;
    const selectedGov = shippingStopped ? undefined : governorates.find((g) => g.id === governorateId);
    const shipping = computeShippingFee(
      subtotal,
      selectedGov ? Number(selectedGov.shipping_fee || 0) : 0,
      settings
    );
    const total = shippingStopped ? subtotal : subtotal + shipping.fee;

    return {
      computedItems,
      originalSubtotal,
      subtotal,
      discountTotal,
      selectedGov,
      shipping,
      total,
      stockIssues,
    };
  }, [items, offers, categories, branches, governorates, governorateId, settings, shippingStopped]);

  if (!shouldRender) return null;

  const handleCopyAccount = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedAccount(true);
      window.setTimeout(() => setCopiedAccount(false), 1800);
    } catch {
      setErrorMsg('تعذر النسخ التلقائي — يرجى نسخ الرقم يدوياً.');
    }
  };

  const submitOrder = async () => {
    if (submitting) return;
    setErrorMsg(null);

    if (items.length === 0) {
      setErrorMsg('السلة فارغة حالياً.');
      return;
    }
    if (summary.stockIssues.length > 0) {
      setErrorMsg(summary.stockIssues[0]);
      return;
    }
    if (!customerName.trim()) {
      setErrorMsg('يرجى إدخال الاسم بالكامل.');
      return;
    }
    const cleanPhone = normalizeDigits(customerPhone).replace(/[^\d+]/g, '');
    if (cleanPhone.length < 10) {
      setErrorMsg('يرجى إدخال رقم هاتف صحيح (11 رقم).');
      return;
    }
    if (!shippingStopped && governorates.length > 0 && !governorateId) {
      setErrorMsg('يرجى اختيار المحافظة لحساب الشحن.');
      return;
    }
    if (!address.trim()) {
      setErrorMsg('يرجى إدخال العنوان بالتفصيل.');
      return;
    }

    if (paymentMethod === 'easycash') {
      const opt = EASYKASH_OPTIONS.find((o) => o.id === easyKashOption);
      if (opt?.isInstallment) {
        const minAmt = getEffectiveInstallmentMinimum(settings, opt.id);
        if (summary.total < minAmt) {
          setErrorMsg(`الحد الأدنى لخطة "${opt.label}" هو ${formatCurrency(minAmt)}.`);
          return;
        }
      }
    }

    const mappedChannel = easyKashOption === 'valu_direct' ? 'valu' : easyKashOption;

    setSubmitting(true);
    try {
      const rpcItems = summary.computedItems.map(({ item, price }) => ({
        product_id: item.product.id,
        product_code: resolveDisplayProductCode(item.product) || null,
        product_name: item.product.name,
        variant_id: item.variant?.id || null,
        variant_label: formatVariantLabel(item.variant) || null,
        quantity: item.quantity,
        unit_price: price.finalPrice,
        original_price: price.compareAtPrice ?? price.basePrice,
      }));

      const { data: orderData, error: rpcError } = await supabase.rpc('create_order_secure', {
        p_customer_name: customerName.trim(),
        p_customer_phone: cleanPhone,
        p_customer_phone_2: normalizeDigits(customerPhone2).replace(/[^\d+]/g, '') || null,
        p_governorate_id: shippingStopped ? null : governorateId || null,
        p_address: address.trim(),
        p_notes: notes.trim() || null,
        p_payment_method: paymentMethod,
        p_payment_channel: paymentMethod === 'easycash' ? mappedChannel : null,
        p_items: rpcItems,
      });

      const bodyErr =
        orderData && typeof orderData === 'object' && !Array.isArray(orderData)
          ? (orderData as Record<string, unknown>)
          : null;
      const bodyFailed =
        bodyErr &&
        (bodyErr.ok === false ||
          bodyErr.success === false ||
          (typeof bodyErr.error === 'string' && bodyErr.error.trim().length > 0));

      if (rpcError || !orderData || bodyFailed) {
        const errCode = String(rpcError?.code || bodyErr?.code || 'ORDER_ERROR').trim();
        const errMessage = String(
          rpcError?.message ||
            bodyErr?.error ||
            bodyErr?.message ||
            'تعذر تسجيل الطلب على الخادم.'
        ).trim();
        if (errCode === '42501' || errMessage.toLowerCase().includes('row-level security')) {
          throw new Error(`[${errCode}] تعذر تسجيل الطلب بسبب صلاحيات قاعدة البيانات: ${errMessage}`);
        }
        throw new Error(`[${errCode}] ${errMessage}`);
      }

      const rawRecord =
        bodyErr && bodyErr.order && typeof bodyErr.order === 'object'
          ? (bodyErr.order as Record<string, unknown>)
          : (bodyErr || {});

      const persistedSubtotal = Number(rawRecord.subtotal ?? summary.subtotal);
      const persistedDiscount = Number(rawRecord.discount_total ?? summary.discountTotal);
      const persistedShipping = shippingStopped
        ? 0
        : Number(rawRecord.shipping_fee ?? summary.shipping.fee);
      const persistedTotal = shippingStopped
        ? persistedSubtotal
        : Number(rawRecord.total_amount ?? persistedSubtotal + persistedShipping);

      const createdOrder: Order = {
        id: String(rawRecord.id || rawRecord.order_id || ''),
        order_number: Number(rawRecord.order_number || 0) || undefined,
        invoice_code: rawRecord.invoice_code ? String(rawRecord.invoice_code) : undefined,
        customer_name: customerName.trim(),
        customer_phone: cleanPhone,
        customer_phone_2: customerPhone2.trim() || null,
        governorate_name: summary.selectedGov?.name || null,
        address: address.trim(),
        notes: notes.trim() || null,
        payment_method: paymentMethod,
        payment_channel: paymentMethod === 'easycash' ? mappedChannel : null,
        payment_status: paymentMethod === 'easycash' ? 'pending' : null,
        subtotal: persistedSubtotal,
        discount_total: persistedDiscount,
        shipping_fee: persistedShipping,
        total_amount: persistedTotal,
        status: 'new',
        created_at: rawRecord.created_at
          ? String(rawRecord.created_at)
          : new Date().toISOString(),
      };

      const invoiceItems: OrderItem[] = summary.computedItems.map(({ item, price, lineTotal }) => ({
        product_id: item.product.id,
        product_code: resolveDisplayProductCode(item.product) || undefined,
        product_name: item.product.name,
        variant_label: formatVariantLabel(item.variant) || null,
        quantity: item.quantity,
        unit_price: price.finalPrice,
        original_price: price.compareAtPrice,
        line_total: lineTotal,
      }));

      if (paymentMethod === 'easycash' && createdOrder.id) {
        const initRes = await fetch('/api/easykash/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: createdOrder.id,
            channel: mappedChannel,
          }),
        });
        const initJson = await initRes.json().catch(() => ({}));
        if (!initRes.ok || !initJson.redirectUrl) {
          throw new Error(initJson.error || 'تعذر بدء جلسة الدفع عبر إيزي كاش');
        }
        onClearCart();
        window.location.href = String(initJson.redirectUrl);
        return;
      }

      // Read raw store_settings WhatsApp fields directly so empty whatsapp_intl falls back to whatsapp_number before default
      let waRouting: Partial<Pick<StoreSettings, 'whatsapp_intl' | 'whatsapp_number'>> = settings;
      try {
        const { data: liveWa } = await supabase
          .from('store_settings')
          .select('whatsapp_intl, whatsapp_number')
          .eq('id', 1)
          .maybeSingle();
        if (liveWa && (liveWa.whatsapp_intl || liveWa.whatsapp_number)) {
          waRouting = liveWa;
        }
      } catch {
        waRouting = settings;
      }

      const targetWhatsApp = resolveStoreWhatsAppNumber(waRouting);
      const message = buildWhatsAppInvoiceMessage(createdOrder, invoiceItems, settings);
      const waUrl = buildWhatsAppUrl(targetWhatsApp, message);

      setSubmittedResult({ order: createdOrder, whatsappUrl: waUrl });
      onClearCart();

      try {
        window.location.assign(waUrl);
      } catch {
        const link = document.createElement('a');
        link.href = waUrl;
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
    } catch (err) {
      setErrorMsg((err as Error).message || 'حدث خطأ أثناء إتمام الطلب.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitOrder();
  };

  return (
    <div
      className={`fixed inset-0 z-50 transition-opacity duration-300 ${
        entered ? 'bg-black/50 opacity-100 backdrop-blur-sm' : 'pointer-events-none bg-black/0 opacity-0'
      }`}
      aria-hidden={!open}
    >
      <div
        className={`fixed inset-y-0 left-0 flex h-full w-full max-w-lg flex-col border-r border-[#D6C7BE] bg-[#FAF7F5] text-[#1F1216] shadow-2xl transition-transform duration-300 ease-out ${
          entered ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#D97706]/35 bg-gradient-to-l from-[#350D19] via-[#4A1525] to-[#6B1D34] px-5 py-4 text-white">
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">
              سلة التسوق وإتمام الطلب
            </h2>
            <p className="text-xs text-white/80 tabular-nums">{items.length} صنف في السلة</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSubmittedResult(null);
              onClose();
            }}
            aria-label="إغلاق السلة"
            className="rounded-lg p-1.5 text-white/90 hover:bg-white/15 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {submittedResult ? (
            <div className="rounded-2xl border border-[#E7DED8] bg-white p-6 text-center shadow-sm">
              <CheckCircle2 className="mx-auto h-12 w-12 text-[#D97706]" />
              <h3 className="mt-3 font-display text-xl font-extrabold text-[#4A1525]">
                تم تسجيل طلبك بنجاح
              </h3>
              <p className="mt-2 text-sm text-[#5C474E]">
                {submittedResult.order.order_number ? `رقم الطلب: #${submittedResult.order.order_number}` : ''}
                {submittedResult.order.invoice_code ? ` · ${submittedResult.order.invoice_code}` : ''}
              </p>
              <p className="mt-3 text-xs leading-relaxed text-[#5C474E]">
                اضغط على الزر التالي لإرسال الفاتورة المنسّقة إلى واتساب المتجر وتأكيد الطلب مباشرة.
              </p>
              <a
                href={submittedResult.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] py-3 text-sm font-bold text-white transition hover:brightness-110"
              >
                <ExternalLink className="h-4 w-4" />
                <span>إرسال الفاتورة عبر واتساب</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  setSubmittedResult(null);
                  onClose();
                }}
                className="mt-3 w-full rounded-xl border border-[#D6C7BE] py-2.5 text-xs font-semibold text-[#1F1216] cursor-pointer"
              >
                العودة للمتجر
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center">
              <Package className="mx-auto h-12 w-12 text-[#D6C7BE]" />
              <p className="mt-3 font-display text-base font-bold text-[#1F1216]">سلتك فارغة حالياً</p>
              <p className="mt-1 text-xs text-[#5C474E]">أضيفي المنتجات المفضلة لديكِ لبدء الطلب.</p>
            </div>
          ) : (
            <form id="checkout-form" noValidate onSubmit={handleSubmit} className="space-y-5">
              {/* Items */}
              <div className="space-y-3">
                {summary.computedItems.map(({ item, price, lineTotal, stockNum, isOutOfStock, exceedsStock }) => {
                  const img = getPrimaryProductImage(item.product);
                  const atMaxStock = Number.isFinite(stockNum) && stockNum > 0 && item.quantity >= stockNum;
                  return (
                    <div
                      key={item.key}
                      className={`flex gap-3 rounded-xl border bg-white p-3 ${
                        isOutOfStock || exceedsStock ? 'border-red-300 bg-red-50/30' : 'border-[#E7DED8]'
                      }`}
                    >
                      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-[#E7DED8] bg-[#FAF7F5]">
                        {img ? (
                          <img
                            src={img}
                            alt={item.product.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#D6C7BE]">
                            <Package className="h-5 w-5" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-display text-xs font-bold text-[#1F1216]">
                          {item.product.name}
                        </p>
                        {item.variant && (
                          <p className="mt-0.5 text-[11px] font-medium text-[#B45309]">
                            {formatVariantLabel(item.variant)}
                          </p>
                        )}
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-[#4A1525] tabular-nums">
                            {formatCurrency(lineTotal)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onUpdateQty(item.key, Math.max(1, item.quantity - 1))}
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#D6C7BE] hover:bg-[#FAF7F5] cursor-pointer"
                              aria-label="تقليل الكمية"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-6 text-center font-mono text-xs font-bold tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={atMaxStock || isOutOfStock}
                              onClick={() => onUpdateQty(item.key, item.quantity + 1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#D6C7BE] hover:bg-[#FAF7F5] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                              aria-label="زيادة الكمية"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRemoveItem(item.key)}
                              className="mr-1 rounded-lg p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                              aria-label="حذف المنتج"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        {price.hasDiscount && (
                          <p className="mt-0.5 text-[10px] font-bold text-[#F97316]">
                            خصم مطبّق: {formatCurrency(price.discountAmount * item.quantity)}
                          </p>
                        )}
                        {(isOutOfStock || exceedsStock) && (
                          <p className="mt-0.5 text-[10px] font-bold text-red-600">
                            {isOutOfStock
                              ? 'نفدت الكمية — يرجى حذف المنتج لإتمام الطلب'
                              : `المتوفر بالمخزون ${stockNum} قطعة فقط`}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Free shipping progress */}
              {!shippingStopped && settings.free_shipping_enabled && settings.free_shipping_threshold > 0 && (
                <div className="rounded-xl border border-[#D6C7BE] bg-white p-3 text-xs text-[#1F1216] shadow-xs">
                  {summary.shipping.isFree ? (
                    <span className="inline-flex items-center rounded-full bg-gradient-to-l from-[#D97706] to-[#B45309] px-3 py-1 text-[11px] font-bold text-white shadow-xs">
                      مبروك! طلبك مؤهل للشحن المجاني.
                    </span>
                  ) : (
                    <>
                      <p>
                        أضيفي منتجات بقيمة{' '}
                        <strong className="font-mono text-[#4A1525] tabular-nums">
                          {formatCurrency(summary.shipping.remainingForFree)}
                        </strong>{' '}
                        للحصول على شحن مجاني!
                      </p>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E7DED8]">
                        <div
                          className="h-full rounded-full bg-gradient-to-l from-[#D97706] to-[#FBBF24] transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              (summary.subtotal / settings.free_shipping_threshold) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Customer Details */}
              <div className="space-y-3 rounded-2xl border border-[#E7DED8] bg-white p-4">
                <h3 className="font-display text-sm font-bold text-[#4A1525]">بيانات الاستلام</h3>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="الاسم بالكامل *"
                  className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm focus:border-[#D97706] focus:bg-white focus:outline-none"
                />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    required
                    type="tel"
                    dir="ltr"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="رقم الهاتف *"
                    className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm text-right focus:border-[#D97706] focus:bg-white focus:outline-none"
                  />
                  <input
                    type="tel"
                    dir="ltr"
                    value={customerPhone2}
                    onChange={(e) => setCustomerPhone2(e.target.value)}
                    placeholder="هاتف إضافي (اختياري)"
                    className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm text-right focus:border-[#D97706] focus:bg-white focus:outline-none"
                  />
                </div>
                {!shippingStopped && (
                  <select
                    required={governorates.length > 0}
                    value={governorateId}
                    onChange={(e) => setGovernorateId(e.target.value)}
                    className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm focus:border-[#D97706] focus:bg-white focus:outline-none"
                  >
                    <option value="">اختر المحافظة *</option>
                    {governorates.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} — {formatCurrency(g.shipping_fee)}
                      </option>
                    ))}
                  </select>
                )}
                <textarea
                  required
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="العنوان بالتفصيل (المنطقة، الشارع، رقم العمارة والشقة) *"
                  className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm focus:border-[#D97706] focus:bg-white focus:outline-none"
                />
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="ملاحظات إضافية (اختياري)"
                  className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm focus:border-[#D97706] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Payment Methods */}
              <div className="space-y-2.5 rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs">
                <h3 className="font-display text-sm font-extrabold text-[#4A1525]">طريقة الدفع</h3>

                {codCfg.enabled && (
                  <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${paymentMethod === 'cod' ? 'border-[#4A1525] bg-[#FAF7F5] ring-1 ring-[#4A1525]/20' : 'border-[#D6C7BE] hover:border-[#D97706]'}`}>
                    <input
                      type="radio"
                      name="payment_method"
                      checked={paymentMethod === 'cod'}
                      onChange={() => setPaymentMethod('cod')}
                      className="mt-1 accent-[#4A1525]"
                    />
                    <div className="flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#1F1216]">
                        <Banknote className="h-4 w-4 text-[#4A1525]" />
                        <span>{codCfg.label}</span>
                        {codCfg.badge_enabled && codCfg.badge && (
                          <span className="rounded-full bg-[#EA580C] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                            {codCfg.badge}
                          </span>
                        )}
                      </div>
                      {codCfg.instructions && (
                        <p className="mt-0.5 text-xs text-[#5C474E]">{codCfg.instructions}</p>
                      )}
                    </div>
                  </label>
                )}

                {instapayCfg.enabled && (
                  <label className={`block cursor-pointer rounded-xl border p-3 transition ${paymentMethod === 'instapay' ? 'border-[#4A1525] bg-[#FAF7F5] ring-1 ring-[#4A1525]/20' : 'border-[#D6C7BE] hover:border-[#D97706]'}`}>
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="payment_method"
                        checked={paymentMethod === 'instapay'}
                        onChange={() => setPaymentMethod('instapay')}
                        className="mt-1 accent-[#4A1525]"
                      />
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#1F1216]">
                          <Smartphone className="h-4 w-4 text-[#D97706]" />
                          <span>{instapayCfg.label}</span>
                          {instapayCfg.badge_enabled && instapayCfg.badge && (
                            <span className="rounded-full bg-[#4A1525] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                              {instapayCfg.badge}
                            </span>
                          )}
                        </div>
                        {paymentMethod === 'instapay' && (
                          <div className="mt-2 space-y-1.5 rounded-lg border border-[#D6C7BE] bg-white p-2.5 text-xs">
                            {instapayCfg.account_name && <p>اسم الحساب: <strong>{instapayCfg.account_name}</strong></p>}
                            {instapayCfg.account_number && (
                              <div className="flex items-center justify-between gap-2">
                                <span dir="ltr" className="font-mono font-bold text-[#4A1525]">{instapayCfg.account_number}</span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyAccount(instapayCfg.account_number || '')}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B45309]"
                                >
                                  {copiedAccount ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  <span>نسخ</span>
                                </button>
                              </div>
                            )}
                            {instapayCfg.instructions && <p className="text-[#5C474E]">{instapayCfg.instructions}</p>}
                          </div>
                        )}
                      </div>
                    </div>
                  </label>
                )}

                {vfCfg.enabled && (
                  <label className={`block cursor-pointer rounded-xl border p-3 transition ${paymentMethod === 'vodafone_cash' ? 'border-[#4A1525] bg-[#FAF7F5] ring-1 ring-[#4A1525]/20' : 'border-[#D6C7BE] hover:border-[#D97706]'}`}>
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="payment_method"
                        checked={paymentMethod === 'vodafone_cash'}
                        onChange={() => setPaymentMethod('vodafone_cash')}
                        className="mt-1 accent-[#4A1525]"
                      />
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#1F1216]">
                          <Wallet className="h-4 w-4 text-[#EA580C]" />
                          <span>{vfCfg.label}</span>
                          {vfCfg.badge_enabled && vfCfg.badge && (
                            <span className="rounded-full bg-[#EA580C] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                              {vfCfg.badge}
                            </span>
                          )}
                        </div>
                        {paymentMethod === 'vodafone_cash' && (
                          <div className="mt-2 space-y-1.5 rounded-lg border border-[#D6C7BE] bg-white p-2.5 text-xs">
                            {vfCfg.account_name && <p>اسم صاحب المحفظة: <strong>{vfCfg.account_name}</strong></p>}
                            {vfCfg.account_number && (
                              <div className="flex items-center justify-between gap-2">
                                <span dir="ltr" className="font-mono font-bold text-[#4A1525]">{vfCfg.account_number}</span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyAccount(vfCfg.account_number || '')}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B45309]"
                                >
                                  {copiedAccount ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  <span>نسخ</span>
                                </button>
                              </div>
                            )}
                            {vfCfg.instructions && <p className="text-[#5C474E]">{vfCfg.instructions}</p>}
                          </div>
                        )}
                      </div>
                    </div>
                  </label>
                )}

                {ekCfg.enabled && (
                  <label className={`block cursor-pointer rounded-xl border p-3 transition ${paymentMethod === 'easycash' ? 'border-[#4A1525] bg-[#FAF7F5] ring-1 ring-[#4A1525]/20' : 'border-[#D6C7BE] hover:border-[#D97706]'}`}>
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="payment_method"
                        checked={paymentMethod === 'easycash'}
                        onChange={() => setPaymentMethod('easycash')}
                        className="mt-1 accent-[#4A1525]"
                      />
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#1F1216]">
                          <CreditCard className="h-4 w-4 text-[#6B1D34]" />
                          <span>{ekCfg.label}</span>
                          {ekCfg.badge_enabled && ekCfg.badge && (
                            <span className="rounded-full bg-[#4A1525] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                              {ekCfg.badge}
                            </span>
                          )}
                        </div>
                        {paymentMethod === 'easycash' && (
                          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {EASYKASH_OPTIONS.filter(
                              (opt) => ekCfg.enabled_options?.[opt.id] !== false
                            ).map((opt) => {
                              const minAmt = opt.isInstallment
                                ? getEffectiveInstallmentMinimum(settings, opt.id)
                                : 0;
                              const belowMin = opt.isInstallment && summary.total < minAmt;
                              const active = easyKashOption === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={belowMin}
                                  onClick={() => setEasyKashOption(opt.id)}
                                  className={`rounded-lg border p-2 text-right transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                                    active
                                      ? 'border-[#4A1525] bg-[#4A1525] text-white'
                                      : 'border-[#E7DED8] bg-white text-[#1F1216] hover:border-[#D97706]'
                                  }`}
                                >
                                  <p className="text-[11px] font-bold">{opt.label}</p>
                                  <p className={`text-[10px] mt-0.5 ${active ? 'text-[#FAF7F5]' : 'text-[#5C474E]'}`}>
                                    {belowMin
                                      ? `الحد الأدنى ${formatCurrency(minAmt)}`
                                      : opt.sub}
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </label>
                )}
              </div>
            </form>
          )}
        </div>

        {/* Footer totals */}
        {!submittedResult && items.length > 0 && (
          <div className="border-t border-[#D6C7BE] bg-white px-5 py-4 shadow-[0_-4px_12px_rgba(74,21,37,0.06)]">
            <div className="space-y-1 text-xs">
              {summary.discountTotal > 0 && (
                <>
                  <div className="flex justify-between">
                    <span className="text-[#5C474E]">الإجمالي قبل الخصم</span>
                    <span className="font-mono font-semibold text-[#5C474E] tabular-nums line-through">
                      {formatCurrency(summary.originalSubtotal)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-[#EA580C]">
                    <span>إجمالي الخصم</span>
                    <span className="font-mono font-bold tabular-nums">
                      -{formatCurrency(summary.discountTotal)}
                    </span>
                  </div>
                </>
              )}
              <div className="flex justify-between">
                <span className="text-[#5C474E]">
                  {summary.discountTotal > 0 ? 'المجموع بعد الخصم' : 'المجموع الفرعي'}
                </span>
                <span className="font-mono font-semibold text-[#1F1216] tabular-nums">
                  {formatCurrency(summary.subtotal)}
                </span>
              </div>
              {!shippingStopped && (
                <div className="flex justify-between">
                  <span className="text-[#5C474E]">الشحن</span>
                  <span className="font-mono font-semibold text-[#1F1216] tabular-nums">
                    {summary.shipping.isFree
                      ? 'مجاني'
                      : summary.selectedGov
                      ? formatCurrency(summary.shipping.fee)
                      : 'اختر المحافظة'}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#D6C7BE] pt-2 text-base font-extrabold text-[#4A1525]">
                <span>الإجمالي النهائي</span>
                <span className="font-mono tabular-nums">{formatCurrency(summary.total)}</span>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700"
              >
                {errorMsg}
              </div>
            )}

            <button
              type="button"
              onClick={() => void submitOrder()}
              disabled={submitting}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {paymentMethod === 'easycash'
                  ? 'المتابعة للدفع الآمن (إيزي كاش)'
                  : 'تأكيد الطلب وإرسال الفاتورة واتساب'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
