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
import {
  getPaymentMethodConfig,
  isValidEgyptianMobile,
  normalizeEgyptianPhone,
} from '../lib/brand';
import { createOrderSecure } from '../lib/supabase';
import { buildOrderWhatsAppUrl, buildWhatsAppInvoiceMessage } from '../lib/whatsapp';
import { resolveDisplayProductCode } from '../lib/productCode';
import {
  computePromoDiscountAmount,
  formatOrderAttributionNotes,
  normalizeLookupCode,
  resolvePromoCode,
  findActiveStaffByCode,
  type MatchedPromoCode,
} from '../lib/promoAndStaff';
import { EasyKashPaymentOptions, PaymentLogoBadge, isEasyKashPlanKey } from './EasyKashPaymentOptions';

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
  const [employeeCodeInput, setEmployeeCodeInput] = useState('');
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<MatchedPromoCode | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodKey>('cod');
  const [easyKashEmail, setEasyKashEmail] = useState('');
  const [easyKashOption, setEasyKashOption] = useState<EasyKashOptionId>('card');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<{
    order: Order;
    whatsappUrl: string;
  } | null>(null);

  const codCfg = getPaymentMethodConfig(settings, 'cod');
  const instapayCfg = getPaymentMethodConfig(settings, 'instapay');
  const vfCfg = getPaymentMethodConfig(settings, 'vodafone_cash');
  const kashierCfg = getPaymentMethodConfig(settings, 'kashier');
  const shippingStopped = isStoreShippingStopped(settings);

  useEffect(() => {
    const enabledMap: Record<PaymentMethodKey, boolean> = {
      cod: codCfg.enabled,
      instapay: instapayCfg.enabled,
      vodafone_cash: vfCfg.enabled,
      kashier: kashierCfg.enabled,
      easycash: false,
      easykash_cards: true,
      easykash_wallets: true,
      easykash_installments: true,
    };
    if (!enabledMap[paymentMethod]) {
      const firstEnabled = ([
        'cod',
        'instapay',
        'vodafone_cash',
        'kashier',
        'easykash_cards',
        'easykash_wallets',
        'easykash_installments',
      ] as PaymentMethodKey[]).find((k) => enabledMap[k]);
      if (firstEnabled) setPaymentMethod(firstEnabled);
    }
  }, [codCfg.enabled, instapayCfg.enabled, vfCfg.enabled, kashierCfg.enabled, paymentMethod]);

  const summary = useMemo(() => {
    const round2 = (n: number) => Math.round(n * 100) / 100;
    let subtotal = 0;
    let discountTotal = 0;
    const computedItems = items.map((item) => {
      const safeQty = Math.max(1, Math.round(Number(item.quantity || 1)));
      const price = computeEffectivePrice(
        item.product,
        offers,
        item.variant,
        categories,
        branches
      );
      const unitPrice = round2(price.finalPrice);
      const lineTotal = round2(unitPrice * safeQty);
      subtotal = round2(subtotal + lineTotal);
      discountTotal = round2(discountTotal + round2(price.discountAmount * safeQty));
      return { item, price: { ...price, finalPrice: unitPrice }, safeQty, lineTotal };
    });

    const originalSubtotal = round2(subtotal + discountTotal);
    const promoDiscountAmount = appliedPromo
      ? computePromoDiscountAmount(subtotal, appliedPromo)
      : 0;
    const subtotalAfterPromo = Math.max(0, round2(subtotal - promoDiscountAmount));
    const selectedGov = governorates.find((g) => g.id === governorateId);
    const shipping = computeShippingFee(
      subtotalAfterPromo,
      selectedGov ? Number(selectedGov.shipping_fee || 0) : 0,
      settings
    );
    const total = shippingStopped ? subtotalAfterPromo : round2(subtotalAfterPromo + shipping.fee);

    return {
      computedItems,
      subtotal,
      originalSubtotal,
      discountTotal,
      promoDiscountAmount,
      subtotalAfterPromo,
      selectedGov,
      shipping,
      total,
    };
  }, [items, offers, categories, branches, governorates, governorateId, settings, appliedPromo, shippingStopped]);

  if (!open) return null;

  const handleCopyAccount = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedAccount(true);
      window.setTimeout(() => setCopiedAccount(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (items.length === 0) return;
    for (const { item, safeQty } of summary.computedItems) {
      if (item.product.is_active === false) {
        setErrorMsg(`المنتج "${item.product.name}" لم يعد متاحاً للطلب.`);
        return;
      }
      const stockNum = Number(item.product.stock_quantity ?? 0);
      if (Number.isFinite(stockNum) && stockNum <= 0) {
        setErrorMsg(`المنتج "${item.product.name}" نفدت كميته من المخزون.`);
        return;
      }
      if (Number.isFinite(stockNum) && stockNum > 0 && safeQty > stockNum) {
        setErrorMsg(
          `الكمية المطلوبة من "${item.product.name}" (${safeQty}) أكبر من المتوفر بالمخزون (${stockNum}).`
        );
        return;
      }
    }
    if (!customerName.trim()) {
      setErrorMsg('يرجى إدخال الاسم بالكامل.');
      return;
    }
    if (!isValidEgyptianMobile(customerPhone)) {
      setErrorMsg('يرجى إدخال رقم موبايل مصري صحيح (11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015).');
      return;
    }
    const cleanPhone = normalizeEgyptianPhone(customerPhone);
    const cleanPhone2 = customerPhone2.trim() ? normalizeEgyptianPhone(customerPhone2) || null : null;
    if (!shippingStopped && governorates.length > 0 && !governorateId) {
      setErrorMsg('يرجى اختيار المحافظة لحساب الشحن.');
      return;
    }
    if (!address.trim()) {
      setErrorMsg('يرجى إدخال العنوان بالتفصيل.');
      return;
    }
    const cleanEmployeeCode = employeeCodeInput.trim();
    const matchedEmployee = cleanEmployeeCode
      ? findActiveStaffByCode(settings, cleanEmployeeCode)
      : null;
    if (cleanEmployeeCode && !matchedEmployee) {
      setErrorMsg('كود الموظف غير صحيح أو غير نشط، يرجى التأكد من الكود وإعادة المحاولة.');
      return;
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;
    let activePromo = appliedPromo;
    const rawPromoInput = promoInput.trim();
    if (
      rawPromoInput &&
      (!activePromo || normalizeLookupCode(activePromo.code) !== normalizeLookupCode(rawPromoInput))
    ) {
      const lookup = resolvePromoCode(settings, rawPromoInput, summary.subtotal);
      if (!lookup.ok) {
        setAppliedPromo(null);
        if (lookup.reason === 'expired') {
          setPromoError('انتهت صلاحية كود الخصم.');
          setErrorMsg('انتهت صلاحية كود الخصم، يرجى إزالته أو إدخال كود فعال.');
        } else if (lookup.reason === 'min_order') {
          const msg = `الحد الأدنى لتطبيق هذا الكود هو ${formatCurrency(lookup.minOrder || 0)}.`;
          setPromoError(msg);
          setErrorMsg(msg);
        } else {
          setPromoError('كود الخصم غير صحيح أو غير نشط.');
          setErrorMsg('كود الخصم غير صحيح أو غير نشط، يرجى التأكد من الكود أو تركه فارغاً.');
        }
        return;
      }
      activePromo = lookup.promo;
      setAppliedPromo(activePromo);
      setPromoError(null);
    } else if (!rawPromoInput && activePromo) {
      activePromo = null;
      setAppliedPromo(null);
    }

    const effectivePromoDiscount = activePromo
      ? round2(computePromoDiscountAmount(summary.subtotal, activePromo))
      : 0;
    const effectiveSubtotalAfterPromo = Math.max(0, round2(summary.subtotal - effectivePromoDiscount));
    const effectiveShipping = shippingStopped
      ? 0
      : computeShippingFee(
          effectiveSubtotalAfterPromo,
          summary.selectedGov ? Number(summary.selectedGov.shipping_fee || 0) : 0,
          settings
        ).fee;
    const effectiveTotal = Math.max(0, round2(effectiveSubtotalAfterPromo + effectiveShipping));

    if (paymentMethod === 'easykash_installments') {
      const minAmt = getEffectiveInstallmentMinimum(settings);
      if (minAmt > 0 && effectiveTotal < minAmt) {
        setErrorMsg(`الحد الأدنى لطلب التقسيط هو ${formatCurrency(minAmt)}.`);
        return;
      }
    } else if (paymentMethod === 'easycash') {
      const opt = EASYKASH_OPTIONS.find((o) => o.id === easyKashOption);
      if (opt?.isInstallment) {
        const minAmt = getEffectiveInstallmentMinimum(settings, opt.id);
        if (minAmt > 0 && effectiveTotal < minAmt) {
          setErrorMsg(`الحد الأدنى لخطة "${opt.label}" هو ${formatCurrency(minAmt)}.`);
          return;
        }
      }
    }

    const mappedChannel = easyKashOption === 'valu_direct' ? 'valu' : easyKashOption;

    setSubmitting(true);
    try {
      if (isEasyKashPlanKey(paymentMethod)) {
        const res = await fetch('/api/easykash/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planKey: paymentMethod,
            customerName: customerName.trim(),
            customerPhone: cleanPhone,
            customerPhone2: cleanPhone2,
            customerEmail: easyKashEmail.trim() || null,
            governorateId: governorateId || null,
            address: address.trim(),
            notes: notes.trim() || null,
            promoCode: activePromo?.code || null,
            employeeCode: cleanEmployeeCode || null,
            items: summary.computedItems.map(({ item, safeQty }) => ({
              product_id: item.product.id,
              variant_id: item.variant?.id || null,
              quantity: safeQty,
            })),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          redirectUrl?: string;
          error?: string;
        };
        if (!res.ok || !data.redirectUrl) {
          throw new Error(data.error || 'تعذر إنشاء عملية الدفع عبر EasyKash.');
        }
        window.location.assign(data.redirectUrl);
        return;
      }

      const rpcItems = summary.computedItems.map(({ item, price, safeQty, lineTotal }) => {
        const unitPrice = round2(price.finalPrice);
        const origPrice = round2(price.compareAtPrice ?? price.basePrice);
        return {
          product_id: item.product.id,
          product_code: resolveDisplayProductCode(item.product) || item.product.product_code || null,
          product_name: item.product.name,
          variant_id: item.variant?.id || null,
          variant_label: formatVariantLabel(item.variant) || null,
          quantity: safeQty,
          unit_price: unitPrice,
          original_price: origPrice,
          final_unit_price: unitPrice,
          original_unit_price: origPrice,
          line_total: round2(lineTotal),
        };
      });

      const enrichedNotes = formatOrderAttributionNotes(notes.trim() || null, {
        employee: matchedEmployee,
        promo: activePromo,
        promoDiscountAmount: effectivePromoDiscount,
      });

      const { paymentMethod: canonicalPaymentMethod, record: orderRecord } =
        await createOrderSecure({
          customerName: customerName.trim(),
          customerPhone: cleanPhone,
          customerPhone2: cleanPhone2,
          governorateId: shippingStopped ? null : governorateId || null,
          address: address.trim(),
          notes: enrichedNotes,
          paymentMethod,
          paymentChannel: paymentMethod === 'easycash' ? mappedChannel : null,
          allowEmptyGovernorate: shippingStopped || governorates.length === 0,
          items: rpcItems,
        });

      const verifiedSubtotal = round2(summary.subtotal);
      const verifiedDiscount = round2(summary.discountTotal);
      const verifiedPromoDiscount = activePromo ? round2(effectivePromoDiscount) : 0;
      const verifiedShipping = shippingStopped
        ? 0
        : summary.selectedGov
        ? round2(effectiveShipping)
        : Math.max(0, Number(orderRecord.shipping_fee ?? 0));
      const verifiedTotal = Math.max(
        0,
        round2(verifiedSubtotal - verifiedPromoDiscount + verifiedShipping)
      );

      if (
        (orderRecord.subtotal !== undefined &&
          Math.abs(Number(orderRecord.subtotal) - verifiedSubtotal) > 0.01) ||
        (orderRecord.total_amount !== undefined &&
          Math.abs(Number(orderRecord.total_amount) - verifiedTotal) > 0.01)
      ) {
        console.warn('[CartDrawer] create_order_secure returned mismatched totals:', {
          rpcSubtotal: orderRecord.subtotal,
          verifiedSubtotal,
          rpcTotal: orderRecord.total_amount,
          verifiedTotal,
          promoDiscount: verifiedPromoDiscount,
        });
      }

      const createdOrder: Order = {
        id: String(orderRecord.id || orderRecord.order_id || ''),
        order_number: Number(orderRecord.order_number || 0) || undefined,
        invoice_code: orderRecord.invoice_code ? String(orderRecord.invoice_code) : undefined,
        customer_name: customerName.trim(),
        customer_phone: cleanPhone,
        customer_phone_2: cleanPhone2,
        governorate_name: summary.selectedGov?.name || null,
        address: address.trim(),
        notes: enrichedNotes,
        payment_method: canonicalPaymentMethod,
        payment_channel: paymentMethod === 'easycash' ? mappedChannel : null,
        payment_status: paymentMethod === 'easycash' ? 'pending' : null,
        subtotal: verifiedSubtotal,
        discount_total: verifiedDiscount,
        shipping_fee: verifiedShipping,
        total_amount: verifiedTotal,
        promo_code: activePromo?.code || null,
        promo_percent: activePromo?.discountType === 'percent' ? activePromo.percent : null,
        promo_discount_amount: verifiedPromoDiscount,
        employee_code: matchedEmployee?.employee_code || null,
        staff_id: matchedEmployee?.staff_id || null,
        staff_name: matchedEmployee?.full_name || null,
        status: 'new',
        created_at: orderRecord.created_at
          ? String(orderRecord.created_at)
          : new Date().toISOString(),
      };

      const invoiceItems: OrderItem[] = summary.computedItems.map(
        ({ item, price, safeQty, lineTotal }) => ({
          product_id: item.product.id,
          product_code: resolveDisplayProductCode(item.product) || item.product.product_code || undefined,
          product_name: item.product.name,
          variant_label: formatVariantLabel(item.variant) || null,
          quantity: safeQty,
          unit_price: round2(price.finalPrice),
          original_price: price.compareAtPrice,
          line_total: round2(lineTotal),
        })
      );

      const message = buildWhatsAppInvoiceMessage(createdOrder, invoiceItems, settings);
      const waUrl = buildOrderWhatsAppUrl(message);
      setSubmittedResult({ order: createdOrder, whatsappUrl: waUrl });
      setPromoInput('');
      setAppliedPromo(null);
      setPromoError(null);
      setEmployeeCodeInput('');
      onClearCart();
    } catch (err) {
      setErrorMsg((err as Error).message || 'حدث خطأ أثناء إتمام الطلب.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-start bg-slate-900/45 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-lg flex-col bg-[#F4F6FA] text-[#0F172A] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#4A1525] bg-gradient-to-l from-[#4A1525] to-[#6B1D34] px-5 py-4 text-white">
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">
              سلة التسوق وإتمام الطلب
            </h2>
            <p className="text-xs text-slate-200 tabular-nums">{items.length} صنف في السلة</p>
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
            <div className="rounded-2xl border border-[#E7DCE0] bg-white p-6 text-center shadow-sm">
              <CheckCircle2 className="mx-auto h-12 w-12 text-[#4A1525]" />
              <h3 className="mt-3 font-display text-xl font-extrabold text-[#1E293B]">
                تم تسجيل طلبك بنجاح
              </h3>
              <p className="mt-2 text-sm text-slate-600">
                {submittedResult.order.order_number ? `رقم الطلب: #${submittedResult.order.order_number}` : ''}
                {submittedResult.order.invoice_code ? ` · ${submittedResult.order.invoice_code}` : ''}
              </p>
              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                اضغط على الزر التالي لإرسال الفاتورة المنسّقة إلى واتساب المتجر وتأكيد الطلب مباشرة.
              </p>
              <a
                href={submittedResult.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#4A1525] py-3 text-sm font-bold text-white transition hover:bg-[#6B1D34]"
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
                className="mt-3 w-full rounded-xl border border-[#E2E8F0] py-2.5 text-xs font-semibold text-[#1E293B] cursor-pointer"
              >
                العودة للمتجر
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center">
              <Package className="mx-auto h-12 w-12 text-slate-300" />
              <p className="mt-3 font-display text-base font-bold text-[#1E293B]">سلتك فارغة حالياً</p>
              <p className="mt-1 text-xs text-slate-500">أضيفي المنتجات المفضلة لديكِ لبدء الطلب.</p>
            </div>
          ) : (
            <form id="checkout-form" onSubmit={handleSubmit} className="space-y-5">
              {/* Items */}
              <div className="space-y-3">
                {summary.computedItems.map(({ item, price, safeQty, lineTotal }) => {
                  const img = getPrimaryProductImage(item.product);
                  return (
                    <div
                      key={item.key}
                      className="flex gap-3 rounded-xl border border-[#E2E8F0] bg-white p-3"
                    >
                      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]">
                        {img ? (
                          <img
                            src={img}
                            alt={item.product.name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-slate-300">
                            <Package className="h-5 w-5" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-display text-xs font-bold text-[#1E293B]">
                          {item.product.name}
                        </p>
                        {item.variant && (
                          <p className="mt-0.5 text-[11px] font-medium text-[#06B6D4]">
                            {formatVariantLabel(item.variant)}
                          </p>
                        )}
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-[#6B1D34] tabular-nums">
                            {formatCurrency(lineTotal)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onUpdateQty(item.key, Math.max(1, safeQty - 1))}
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E2E8F0] hover:bg-[#FFFBEB] cursor-pointer"
                              aria-label="تقليل الكمية"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-6 text-center font-mono text-xs font-bold tabular-nums">
                              {safeQty}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateQty(item.key, safeQty + 1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E2E8F0] hover:bg-[#FFFBEB] cursor-pointer"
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
                            خصم مطبّق: {formatCurrency(price.discountAmount * safeQty)}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Free shipping progress */}
              {!shippingStopped && settings.free_shipping_enabled && settings.free_shipping_threshold > 0 && (
                <div className="rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs text-[#0F172A] shadow-xs">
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
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                        <div
                          className="h-full rounded-full bg-gradient-to-l from-[#D97706] to-[#F59E0B] transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              (summary.subtotalAfterPromo / settings.free_shipping_threshold) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Customer Details */}
              <div className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-4">
                <h3 className="font-display text-sm font-bold text-[#6B1D34]">بيانات الاستلام</h3>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="الاسم بالكامل *"
                  className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#4A1525] focus:bg-white focus:outline-none"
                />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    required
                    type="tel"
                    dir="ltr"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="رقم الهاتف *"
                    className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-right focus:border-[#4A1525] focus:bg-white focus:outline-none"
                  />
                  <input
                    type="tel"
                    dir="ltr"
                    value={customerPhone2}
                    onChange={(e) => setCustomerPhone2(e.target.value)}
                    placeholder="هاتف إضافي (اختياري)"
                    className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-right focus:border-[#4A1525] focus:bg-white focus:outline-none"
                  />
                </div>
                {!shippingStopped && (
                  <select
                    required={governorates.length > 0}
                    value={governorateId}
                    onChange={(e) => setGovernorateId(e.target.value)}
                    className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#4A1525] focus:bg-white focus:outline-none"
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
                  className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#4A1525] focus:bg-white focus:outline-none"
                />
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="ملاحظات إضافية (اختياري)"
                  className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm focus:border-[#4A1525] focus:bg-white focus:outline-none"
                />

                {/* Optional Employee Code Attribution */}
                <div className="space-y-1 pt-1">
                  <label className="block text-xs font-extrabold text-[#4A1525]">
                    كود الموظف (اختياري)
                  </label>
                  <input
                    dir="ltr"
                    value={employeeCodeInput}
                    onChange={(e) => setEmployeeCodeInput(e.target.value)}
                    placeholder="أدخل كود الموظف إن وُجد"
                    className="w-full rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 text-right font-mono text-sm font-bold text-[#1F1216] focus:border-[#4A1525] focus:bg-white focus:outline-none"
                  />
                </div>

                {/* Strictly Optional Promo Code */}
                <div className="space-y-1.5 rounded-xl border border-[#E2E8F0] bg-[#FAF7F5] p-3">
                  <label className="block text-xs font-bold text-[#3B242B]">
                    كود الخصم (اختياري)
                  </label>
                  <div className="flex gap-2">
                    <input
                      dir="ltr"
                      value={promoInput}
                      onChange={(e) => {
                        setPromoInput(e.target.value);
                        if (promoError) setPromoError(null);
                      }}
                      placeholder="أدخل كود الخصم إن وُجد"
                      className="min-h-[38px] w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-right font-mono text-xs text-[#1F1216] focus:border-[#4A1525] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const raw = promoInput.trim();
                        if (!raw) {
                          setAppliedPromo(null);
                          setPromoError(null);
                          return;
                        }
                        const lookup = resolvePromoCode(settings, raw, summary.subtotal);
                        if (!lookup.ok) {
                          setAppliedPromo(null);
                          if (lookup.reason === 'expired') {
                            setPromoError('انتهت صلاحية كود الخصم.');
                          } else if (lookup.reason === 'min_order') {
                            setPromoError(
                              `الحد الأدنى لتطبيق هذا الكود هو ${formatCurrency(lookup.minOrder || 0)}.`
                            );
                          } else {
                            setPromoError('كود الخصم غير صحيح أو غير نشط.');
                          }
                          return;
                        }
                        setAppliedPromo(lookup.promo);
                        setPromoError(null);
                      }}
                      className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-xl bg-[#4A1525] px-4 text-xs font-extrabold text-[#FBBF24] transition hover:bg-[#350D19] cursor-pointer"
                    >
                      تطبيق
                    </button>
                  </div>
                  {promoError && (
                    <p className="text-[11px] font-semibold text-red-600">{promoError}</p>
                  )}
                  {appliedPromo && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#15803D]/30 bg-[#F0FDF4] px-2.5 py-1.5 text-[11px] font-bold text-[#15803D]">
                      <span>
                        تم تطبيق كود <strong dir="ltr" className="font-mono">{appliedPromo.code}</strong>{' '}
                        {appliedPromo.discountType === 'fixed'
                          ? `(-${formatCurrency(appliedPromo.amount)})`
                          : `(${appliedPromo.percent}%)`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedPromo(null);
                          setPromoInput('');
                          setPromoError(null);
                        }}
                        className="text-[#E11D48] underline cursor-pointer"
                      >
                        إزالة
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Payment Methods */}
              <div className="space-y-2.5 rounded-2xl border border-[#CBD5E1] bg-white p-4 shadow-xs">
                <h3 className="font-display text-sm font-extrabold text-[#4A1525]">طريقة الدفع</h3>

                {codCfg.enabled && (
                  <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${paymentMethod === 'cod' ? 'border-[#4A1525] bg-[#FAF7F5] ring-1 ring-[#4A1525]/20' : 'border-[#CBD5E1] hover:border-[#94A3B8]'}`}>
                    <input
                      type="radio"
                      name="payment_method"
                      checked={paymentMethod === 'cod'}
                      onChange={() => setPaymentMethod('cod')}
                      className="mt-1 accent-[#4A1525]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#0F172A]">
                        <Banknote className="h-4 w-4 shrink-0 text-[#4A1525]" />
                        <span>{codCfg.label}</span>
                        <PaymentLogoBadge src="/payment-logos/cod-cash.jpg" alt={codCfg.label} />
                        {codCfg.badge_enabled && codCfg.badge && (
                          <span className="rounded-full bg-[#EA580C] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                            {codCfg.badge}
                          </span>
                        )}
                      </div>
                      {codCfg.instructions && (
                        <p className="mt-0.5 text-xs text-slate-600">{codCfg.instructions}</p>
                      )}
                    </div>
                  </label>
                )}

                {instapayCfg.enabled && (
                  <label className={`block cursor-pointer rounded-xl border p-3 transition ${paymentMethod === 'instapay' ? 'border-[#4A1525] bg-[#FAF7F5] ring-1 ring-[#4A1525]/20' : 'border-[#CBD5E1] hover:border-[#94A3B8]'}`}>
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="payment_method"
                        checked={paymentMethod === 'instapay'}
                        onChange={() => setPaymentMethod('instapay')}
                        className="mt-1 accent-[#4A1525]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#0F172A]">
                          <Smartphone className="h-4 w-4 shrink-0 text-[#D97706]" />
                          <span>{instapayCfg.label}</span>
                          <PaymentLogoBadge src="/payment-logos/instapay-trim.png" alt={instapayCfg.label} />
                          {instapayCfg.badge_enabled && instapayCfg.badge && (
                            <span className="rounded-full bg-[#4A1525] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                              {instapayCfg.badge}
                            </span>
                          )}
                        </div>
                        {paymentMethod === 'instapay' && (
                          <div className="mt-2 space-y-1.5 rounded-lg border border-[#CBD5E1] bg-white p-2.5 text-xs">
                            {instapayCfg.account_name && <p>اسم الحساب: <strong>{instapayCfg.account_name}</strong></p>}
                            {instapayCfg.account_number && (
                              <div className="flex items-center justify-between gap-2">
                                <span dir="ltr" className="font-mono font-bold text-[#4A1525]">{instapayCfg.account_number}</span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyAccount(instapayCfg.account_number || '')}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4A1525]"
                                >
                                  {copiedAccount ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  <span>نسخ</span>
                                </button>
                              </div>
                            )}
                            {instapayCfg.instructions && <p className="text-slate-600">{instapayCfg.instructions}</p>}
                          </div>
                        )}
                      </div>
                    </div>
                  </label>
                )}

                {vfCfg.enabled && (
                  <label className={`block cursor-pointer rounded-xl border p-3 transition ${paymentMethod === 'vodafone_cash' ? 'border-[#4A1525] bg-[#FAF7F5] ring-1 ring-[#4A1525]/20' : 'border-[#CBD5E1] hover:border-[#94A3B8]'}`}>
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="payment_method"
                        checked={paymentMethod === 'vodafone_cash'}
                        onChange={() => setPaymentMethod('vodafone_cash')}
                        className="mt-1 accent-[#4A1525]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#0F172A]">
                          <Wallet className="h-4 w-4 shrink-0 text-[#EA580C]" />
                          <span>{vfCfg.label}</span>
                          <PaymentLogoBadge src="/payment-logos/vodafone-cash.jpg" alt={vfCfg.label} />
                          {vfCfg.badge_enabled && vfCfg.badge && (
                            <span className="rounded-full bg-[#EA580C] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                              {vfCfg.badge}
                            </span>
                          )}
                        </div>
                        {paymentMethod === 'vodafone_cash' && (
                          <div className="mt-2 space-y-1.5 rounded-lg border border-[#CBD5E1] bg-white p-2.5 text-xs">
                            {vfCfg.account_name && <p>اسم صاحب المحفظة: <strong>{vfCfg.account_name}</strong></p>}
                            {vfCfg.account_number && (
                              <div className="flex items-center justify-between gap-2">
                                <span dir="ltr" className="font-mono font-bold text-[#4A1525]">{vfCfg.account_number}</span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyAccount(vfCfg.account_number || '')}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#4A1525]"
                                >
                                  {copiedAccount ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  <span>نسخ</span>
                                </button>
                              </div>
                            )}
                            {vfCfg.instructions && <p className="text-slate-600">{vfCfg.instructions}</p>}
                          </div>
                        )}
                      </div>
                    </div>
                  </label>
                )}

                {kashierCfg.enabled && (
                  <label className={`block cursor-pointer rounded-xl border p-3 transition ${paymentMethod === 'kashier' ? 'border-[#4A1525] bg-[#FAF7F5] ring-1 ring-[#4A1525]/20' : 'border-[#CBD5E1] hover:border-[#94A3B8]'}`}>
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="payment_method"
                        checked={paymentMethod === 'kashier'}
                        onChange={() => setPaymentMethod('kashier')}
                        className="mt-1 accent-[#4A1525]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#0F172A]">
                          <CreditCard className="h-4 w-4 shrink-0 text-[#6B1D34]" />
                          <span>{kashierCfg.label || 'كاشير (Kashier)'}</span>
                          <PaymentLogoBadge src="/payment-logos/kashier.png" alt={kashierCfg.label || 'كاشير (Kashier)'} />
                          {kashierCfg.badge_enabled && kashierCfg.badge && (
                            <span className="rounded-full bg-[#4A1525] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                              {kashierCfg.badge}
                            </span>
                          )}
                          {kashierCfg.mode === 'test' && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              وضع اختبار
                            </span>
                          )}
                        </div>
                        {paymentMethod === 'kashier' && (
                          <div className="mt-2 space-y-1.5 rounded-lg border border-[#CBD5E1] bg-white p-2.5 text-xs">
                            {kashierCfg.merchant_id && (
                              <p className="text-slate-700">
                                معرف التاجر:{' '}
                                <span dir="ltr" className="font-mono font-bold text-[#4A1525]">
                                  {kashierCfg.merchant_id}
                                </span>
                              </p>
                            )}
                            {(kashierCfg.customer_instructions || kashierCfg.instructions) ? (
                              <p className="whitespace-pre-line text-slate-600">
                                {kashierCfg.customer_instructions || kashierCfg.instructions}
                              </p>
                            ) : (
                              <p className="text-slate-600">
                                سيتم تأكيد الطلب والتواصل معك لاستكمال الدفع عبر كاشير بأمان.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </label>
                )}

                <EasyKashPaymentOptions
                  radioName="payment_method"
                  selectedMethod={paymentMethod}
                  onSelect={(key) => setPaymentMethod(key)}
                  email={easyKashEmail}
                  onEmailChange={setEasyKashEmail}
                  borderClassName="border-[#CBD5E1]"
                />
              </div>

              {errorMsg && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
                  {errorMsg}
                </div>
              )}
            </form>
          )}
        </div>

        {/* Footer totals */}
        {!submittedResult && items.length > 0 && (
          <div className="border-t border-[#CBD5E1] bg-white px-5 py-4 shadow-[0_-4px_12px_rgba(15,23,42,0.06)]">
            <div className="space-y-1 text-xs">
              {summary.discountTotal > 0 ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-600">الإجمالي قبل الخصم</span>
                    <span className="font-mono font-semibold text-slate-500 line-through tabular-nums">
                      {formatCurrency(summary.originalSubtotal)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-[#EA580C]">
                    <span>خصم العروض والمنتجات</span>
                    <span className="font-mono font-bold tabular-nums">
                      -{formatCurrency(summary.discountTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">المجموع بعد الخصم</span>
                    <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                      {formatCurrency(summary.subtotal)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between">
                  <span className="text-slate-600">المجموع الفرعي</span>
                  <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                    {formatCurrency(summary.subtotal)}
                  </span>
                </div>
              )}
              {appliedPromo && summary.promoDiscountAmount > 0 && (
                <div className="flex justify-between font-bold text-[#15803D]">
                  <span>
                    خصم الكود (<span dir="ltr" className="font-mono">{appliedPromo.code}</span>
                    {appliedPromo.discountType === 'percent' ? ` · ${appliedPromo.percent}%` : ''})
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    -{formatCurrency(summary.promoDiscountAmount)}
                  </span>
                </div>
              )}
              {!shippingStopped && (
                <div className="flex justify-between">
                  <span className="text-slate-600">الشحن</span>
                  <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                    {summary.shipping.isFree
                      ? 'مجاني'
                      : summary.selectedGov
                      ? formatCurrency(summary.shipping.fee)
                      : 'اختر المحافظة'}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#CBD5E1] pt-2 text-base font-extrabold text-[#4A1525]">
                <span>الإجمالي النهائي</span>
                <span className="font-mono tabular-nums">{formatCurrency(summary.total)}</span>
              </div>
            </div>

            <button
              type="submit"
              form="checkout-form"
              disabled={submitting}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#4A1525] to-[#6B1D34] py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {isEasyKashPlanKey(paymentMethod)
                  ? 'المتابعة للدفع عبر EasyKash'
                  : paymentMethod === 'kashier'
                  ? 'تأكيد الطلب والمتابعة مع كاشير'
                  : 'تأكيد الطلب وإرسال الفاتورة واتساب'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
