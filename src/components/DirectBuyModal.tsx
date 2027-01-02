import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Plus,
  Minus,
  Loader2,
  CheckCircle2,
  ExternalLink,
  Banknote,
  Smartphone,
  Wallet,
  CreditCard,
  Copy,
  Check,
  Package,
} from 'lucide-react';
import type {
  Branch,
  Category,
  Governorate,
  Offer,
  Order,
  OrderItem,
  PaymentMethodKey,
  Product,
  ProductVariant,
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
import { createOrderSecure, supabase } from '../lib/supabase';
import {
  buildOrderWhatsAppUrl,
  buildWhatsAppInvoiceMessage,
} from '../lib/whatsapp';
import { resolveDisplayProductCode } from '../lib/productCode';
import {
  computePromoDiscountAmount,
  findActiveStaffByCode,
  formatOrderAttributionNotes,
  normalizeLookupCode,
  resolvePromoCode,
  type MatchedPromoCode,
} from '../lib/promoAndStaff';
import { EasyKashPaymentOptions, PaymentLogoBadge, isEasyKashPlanKey } from './EasyKashPaymentOptions';

export interface DirectBuyTarget {
  product: Product;
  variant: ProductVariant | null;
  initialQuantity?: number;
}

interface DirectBuyModalProps {
  target: DirectBuyTarget | null;
  settings: StoreSettings;
  categories: Category[];
  branches: Branch[];
  offers: Offer[];
  governorates: Governorate[];
  onClose: () => void;
}

export const DirectBuyModal: React.FC<DirectBuyModalProps> = ({
  target,
  settings,
  categories,
  branches,
  offers,
  governorates,
  onClose,
}) => {
  const [directQty, setDirectQty] = useState(1);
  const [fallbackGovs, setFallbackGovs] = useState<Governorate[]>([]);
  const [directGovsError, setDirectGovsError] = useState<string | null>(null);
  const [directGovsLoading, setDirectGovsLoading] = useState(false);
  const [directName, setDirectName] = useState('');
  const [directPhone, setDirectPhone] = useState('');
  const [directPhone2, setDirectPhone2] = useState('');
  const [directGovId, setDirectGovId] = useState('');
  const [directAddress, setDirectAddress] = useState('');
  const [directNotes, setDirectNotes] = useState('');
  const [directEmployeeCode, setDirectEmployeeCode] = useState('');
  const [directPromoInput, setDirectPromoInput] = useState('');
  const [directAppliedPromo, setDirectAppliedPromo] = useState<MatchedPromoCode | null>(null);
  const [directPromoError, setDirectPromoError] = useState<string | null>(null);
  const [directPaymentMethod, setDirectPaymentMethod] = useState<PaymentMethodKey>('cod');
  const [directEasyKashEmail, setDirectEasyKashEmail] = useState('');
  const [directSubmitting, setDirectSubmitting] = useState(false);
  const [directError, setDirectError] = useState<string | null>(null);
  const [directCopiedMethod, setDirectCopiedMethod] = useState<'instapay' | 'vodafone_cash' | null>(null);
  const [directSubmitted, setDirectSubmitted] = useState<{
    order: Order;
    whatsappUrl: string;
  } | null>(null);

  const codCfg = getPaymentMethodConfig(settings, 'cod');
  const instapayCfg = getPaymentMethodConfig(settings, 'instapay');
  const vfCfg = getPaymentMethodConfig(settings, 'vodafone_cash');
  const kashierCfg = getPaymentMethodConfig(settings, 'kashier');
  const shippingStopped = isStoreShippingStopped(settings);

  const activePropGovs = useMemo(
    () => governorates.filter((g) => g.is_active !== false),
    [governorates]
  );
  const directGovs = activePropGovs.length > 0 ? activePropGovs : fallbackGovs;

  // Reset quantity and transient errors whenever a new target opens
  useEffect(() => {
    if (!target) return;
    setDirectQty(Math.max(1, Math.round(Number(target.initialQuantity ?? 1))));
    setDirectError(null);
    setDirectSubmitted(null);
  }, [target]);

  // Clear stale selection whenever active governorates change
  useEffect(() => {
    if (directGovId && !directGovs.some((g) => g.id === directGovId)) {
      setDirectGovId('');
    }
  }, [directGovs, directGovId]);

  // Only fetch active governorates with explicit error handling if parent prop is empty
  useEffect(() => {
    if (!target || activePropGovs.length > 0) {
      setDirectGovsError(null);
      return;
    }
    let cancelled = false;
    setDirectGovsLoading(true);
    setDirectGovsError(null);
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('governorates')
          .select('id, name, shipping_fee, is_active, sort_order')
          .eq('is_active', true)
          .order('sort_order', { ascending: true });
        if (cancelled) return;
        if (error) {
          console.error('[DirectBuyModal] governorates load error:', error.message);
          setFallbackGovs([]);
          setDirectGovsError(`تعذر تحميل المحافظات المتاحة للشحن [${error.code || 'ERROR'}]: ${error.message}`);
        } else if (Array.isArray(data)) {
          setFallbackGovs((data as Governorate[]).filter((g) => g.is_active !== false));
        }
      } catch (err) {
        if (cancelled) return;
        const msg = (err as Error).message || 'خطأ غير متوقع';
        console.error('[DirectBuyModal] governorates fetch failed:', msg);
        setFallbackGovs([]);
        setDirectGovsError(`تعذر تحميل المحافظات المتاحة للشحن: ${msg}`);
      } finally {
        if (!cancelled) setDirectGovsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [target, activePropGovs.length]);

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
    if (!enabledMap[directPaymentMethod]) {
      const firstEnabled = ([
        'cod',
        'instapay',
        'vodafone_cash',
        'kashier',
        'easykash_cards',
        'easykash_wallets',
        'easykash_installments',
      ] as PaymentMethodKey[]).find((k) => enabledMap[k]);
      if (firstEnabled) setDirectPaymentMethod(firstEnabled);
    }
  }, [codCfg.enabled, instapayCfg.enabled, vfCfg.enabled, kashierCfg.enabled, directPaymentMethod]);

  const directSummary = useMemo(() => {
    if (!target) return null;
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const { product, variant } = target;
    const safeQty = Math.max(1, Math.round(Number(directQty || 1)));
    const rawPrice = computeEffectivePrice(product, offers, variant, categories, branches);
    const unitPrice = round2(rawPrice.finalPrice);
    const price = { ...rawPrice, finalPrice: unitPrice };
    const stockNum = Number(product.stock_quantity ?? 0);
    const isOutOfStock = Number.isFinite(stockNum) && stockNum <= 0;
    const exceedsStock = Number.isFinite(stockNum) && stockNum > 0 && safeQty > stockNum;
    const subtotal = round2(unitPrice * safeQty);
    const discountTotal = round2(price.discountAmount * safeQty);
    const originalSubtotal = round2(subtotal + discountTotal);
    const promoDiscountAmount = directAppliedPromo
      ? computePromoDiscountAmount(subtotal, directAppliedPromo)
      : 0;
    const subtotalAfterPromo = Math.max(0, round2(subtotal - promoDiscountAmount));
    const selectedGov = directGovs.find((g) => g.id === directGovId);
    const shipping = computeShippingFee(
      subtotalAfterPromo,
      selectedGov ? Number(selectedGov.shipping_fee || 0) : 0,
      settings
    );
    const total = shippingStopped ? subtotalAfterPromo : round2(subtotalAfterPromo + shipping.fee);
    return {
      product,
      variant,
      safeQty,
      price,
      stockNum,
      isOutOfStock,
      exceedsStock,
      subtotal,
      discountTotal,
      promoDiscountAmount,
      subtotalAfterPromo,
      originalSubtotal,
      selectedGov,
      shipping,
      total,
    };
  }, [target, directQty, offers, categories, branches, shippingStopped, directGovs, directGovId, settings, directAppliedPromo]);

  if (!target || !directSummary) return null;

  const handleDirectCopy = async (val: string, method: 'instapay' | 'vodafone_cash') => {
    try {
      await navigator.clipboard.writeText(val);
      setDirectCopiedMethod(method);
      window.setTimeout(() => {
        setDirectCopiedMethod((prev) => (prev === method ? null : prev));
      }, 1800);
    } catch {
      setDirectError('تعذر النسخ التلقائي — يرجى نسخ الرقم يدوياً.');
    }
  };

  const submitDirectOrder = async () => {
    if (directSubmitting || !directSummary) return;
    setDirectError(null);

    if (directSummary.product.is_active === false) {
      setDirectError(`المنتج "${directSummary.product.name}" لم يعد متاحاً للطلب.`);
      return;
    }
    if (directSummary.isOutOfStock) {
      setDirectError(`المنتج "${directSummary.product.name}" نفدت كميته من المخزون.`);
      return;
    }
    if (directSummary.exceedsStock) {
      setDirectError(
        `الكمية المطلوبة (${directSummary.safeQty}) أكبر من المتوفر بالمخزون (${directSummary.stockNum}).`
      );
      return;
    }
    if (!directName.trim()) {
      setDirectError('يرجى إدخال الاسم بالكامل.');
      return;
    }
    if (!isValidEgyptianMobile(directPhone)) {
      setDirectError('يرجى إدخال رقم موبايل مصري صحيح (11 رقم يبدأ بـ 010 أو 011 أو 012 أو 015).');
      return;
    }
    const cleanPhone = normalizeEgyptianPhone(directPhone);
    const cleanPhone2 = directPhone2.trim() ? normalizeEgyptianPhone(directPhone2) || null : null;
    if (!shippingStopped) {
      if (directGovsLoading) {
        setDirectError('جاري تحميل قائمة المحافظات المتاحة للشحن، يرجى الانتظار لحظة.');
        return;
      }
      if (directGovsError) {
        setDirectError(directGovsError);
        return;
      }
      if (directGovs.length === 0) {
        setDirectError('تعذر تحميل قائمة المحافظات المتاحة للشحن حالياً. يرجى إعادة المحاولة أو التواصل عبر واتساب.');
        return;
      }
      if (!directGovId || !directGovs.some((g) => g.id === directGovId)) {
        setDirectError('يرجى اختيار المحافظة من القائمة لإتمام الطلب.');
        return;
      }
    }
    if (!directAddress.trim()) {
      setDirectError('يرجى إدخال العنوان بالتفصيل.');
      return;
    }
    const cleanEmployeeCode = directEmployeeCode.trim();
    const matchedEmployee = cleanEmployeeCode
      ? findActiveStaffByCode(settings, cleanEmployeeCode)
      : null;
    if (cleanEmployeeCode && !matchedEmployee) {
      setDirectError('كود الموظف غير صحيح أو غير نشط، يرجى التأكد من الكود وإعادة المحاولة.');
      return;
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;
    let activePromo = directAppliedPromo;
    const rawPromoInput = directPromoInput.trim();
    if (
      rawPromoInput &&
      (!activePromo || normalizeLookupCode(activePromo.code) !== normalizeLookupCode(rawPromoInput))
    ) {
      const lookup = resolvePromoCode(settings, rawPromoInput, directSummary.subtotal);
      if (!lookup.ok) {
        setDirectAppliedPromo(null);
        if (lookup.reason === 'expired') {
          setDirectPromoError('انتهت صلاحية كود الخصم.');
          setDirectError('انتهت صلاحية كود الخصم، يرجى إزالته أو إدخال كود فعال.');
        } else if (lookup.reason === 'min_order') {
          const msg = `الحد الأدنى لتطبيق هذا الكود هو ${formatCurrency(lookup.minOrder || 0)}.`;
          setDirectPromoError(msg);
          setDirectError(msg);
        } else {
          setDirectPromoError('كود الخصم غير صحيح أو غير نشط.');
          setDirectError('كود الخصم غير صحيح أو غير نشط، يرجى التأكد من الكود أو تركه فارغاً.');
        }
        return;
      }
      activePromo = lookup.promo;
      setDirectAppliedPromo(activePromo);
      setDirectPromoError(null);
    } else if (!rawPromoInput && activePromo) {
      activePromo = null;
      setDirectAppliedPromo(null);
    }

    const effectivePromoDiscount = activePromo
      ? round2(computePromoDiscountAmount(directSummary.subtotal, activePromo))
      : 0;
    const effectiveSubtotalAfterPromo = Math.max(0, round2(directSummary.subtotal - effectivePromoDiscount));
    const effectiveShipping = shippingStopped
      ? 0
      : computeShippingFee(
          effectiveSubtotalAfterPromo,
          directSummary.selectedGov ? Number(directSummary.selectedGov.shipping_fee || 0) : 0,
          settings
        ).fee;
    const effectiveTotal = Math.max(0, round2(effectiveSubtotalAfterPromo + effectiveShipping));

    if (directPaymentMethod === 'easykash_installments') {
      const minAmt = getEffectiveInstallmentMinimum(settings);
      if (minAmt > 0 && effectiveTotal < minAmt) {
        setDirectError(`الحد الأدنى لطلب التقسيط هو ${formatCurrency(minAmt)}.`);
        return;
      }
    }

    setDirectSubmitting(true);
    try {
      const { product, variant, safeQty, price } = directSummary;
      if (isEasyKashPlanKey(directPaymentMethod)) {
        const res = await fetch('/api/easykash/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planKey: directPaymentMethod,
            customerName: directName.trim(),
            customerPhone: cleanPhone,
            customerPhone2: cleanPhone2,
            customerEmail: directEasyKashEmail.trim() || null,
            governorateId: shippingStopped ? null : directGovId || null,
            address: directAddress.trim(),
            notes: directNotes.trim() || null,
            promoCode: activePromo?.code || null,
            employeeCode: cleanEmployeeCode || null,
            items: [
              {
                product_id: product.id,
                variant_id: variant?.id || null,
                quantity: safeQty,
              },
            ],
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
      const unitPrice = round2(price.finalPrice);
      const origPrice = round2(price.compareAtPrice ?? price.basePrice);
      const lineTotal = round2(directSummary.subtotal);
      const rpcItems = [
        {
          product_id: product.id,
          product_code: resolveDisplayProductCode(product) || product.product_code || null,
          product_name: product.name,
          variant_id: variant?.id || null,
          variant_label: formatVariantLabel(variant) || null,
          quantity: safeQty,
          unit_price: unitPrice,
          original_price: origPrice,
          final_unit_price: unitPrice,
          original_unit_price: origPrice,
          line_total: lineTotal,
        },
      ];

      const baseNotes =
        [directAddress.trim() ? `العنوان: ${directAddress.trim()}` : '', directNotes.trim()]
          .filter(Boolean)
          .join(' | ') || null;
      const combinedNotes = formatOrderAttributionNotes(baseNotes, {
        employee: matchedEmployee,
        promo: activePromo,
        promoDiscountAmount: effectivePromoDiscount,
      });

      const { paymentMethod: canonicalPaymentMethod, record: rawRecord } =
        await createOrderSecure({
          customerName: directName.trim(),
          customerPhone: cleanPhone,
          customerPhone2: cleanPhone2,
          governorateId: shippingStopped ? null : directGovId || null,
          address: directAddress.trim(),
          notes: combinedNotes,
          paymentMethod: directPaymentMethod,
          allowEmptyGovernorate: shippingStopped,
          items: rpcItems,
        });

      const persistedSubtotal = round2(directSummary.subtotal);
      const persistedDiscount = round2(directSummary.discountTotal);
      const persistedPromoDiscount = activePromo ? round2(effectivePromoDiscount) : 0;
      const persistedShipping = shippingStopped
        ? 0
        : directSummary.selectedGov
        ? round2(effectiveShipping)
        : rawRecord.shipping_fee !== undefined && rawRecord.shipping_fee !== null
        ? Math.max(0, Number(rawRecord.shipping_fee))
        : 0;
      const persistedTotal = Math.max(
        0,
        round2(persistedSubtotal - persistedPromoDiscount + persistedShipping)
      );

      if (
        (rawRecord.subtotal !== undefined &&
          Math.abs(Number(rawRecord.subtotal) - persistedSubtotal) > 0.01) ||
        (rawRecord.total_amount !== undefined &&
          Math.abs(Number(rawRecord.total_amount) - persistedTotal) > 0.01)
      ) {
        console.warn('[DirectBuyModal] create_order_secure returned mismatched totals:', {
          rpcSubtotal: rawRecord.subtotal,
          persistedSubtotal,
          rpcTotal: rawRecord.total_amount,
          persistedTotal,
          promoDiscount: persistedPromoDiscount,
        });
      }

      const createdOrder: Order = {
        id: String(rawRecord.id || rawRecord.order_id || ''),
        order_number: Number(rawRecord.order_number || 0) || undefined,
        invoice_code: rawRecord.invoice_code ? String(rawRecord.invoice_code) : undefined,
        customer_name: directName.trim(),
        customer_phone: cleanPhone,
        customer_phone_2: cleanPhone2,
        governorate_name: directSummary.selectedGov?.name || null,
        address: directAddress.trim(),
        notes: combinedNotes,
        payment_method: canonicalPaymentMethod,
        payment_channel: null,
        payment_status: null,
        subtotal: persistedSubtotal,
        discount_total: persistedDiscount,
        shipping_fee: persistedShipping,
        total_amount: persistedTotal,
        promo_code: activePromo?.code || null,
        promo_percent: activePromo?.discountType === 'percent' ? activePromo.percent : null,
        promo_discount_amount: persistedPromoDiscount,
        employee_code: matchedEmployee?.employee_code || null,
        staff_id: matchedEmployee?.staff_id || null,
        staff_name: matchedEmployee?.full_name || null,
        status: 'new',
        created_at: rawRecord.created_at ? String(rawRecord.created_at) : new Date().toISOString(),
      };

      const invoiceItems: OrderItem[] = [
        {
          product_id: product.id,
          product_code: resolveDisplayProductCode(product) || product.product_code || undefined,
          product_name: product.name,
          variant_label: formatVariantLabel(variant) || null,
          quantity: safeQty,
          unit_price: unitPrice,
          original_price: price.compareAtPrice,
          line_total: lineTotal,
        },
      ];

      // Reuse already-loaded live settings prop to avoid an extra Supabase read on every order submit
      const message = buildWhatsAppInvoiceMessage(createdOrder, invoiceItems, settings);
      const waUrl = buildOrderWhatsAppUrl(message);

      setDirectSubmitted({ order: createdOrder, whatsappUrl: waUrl });
      setDirectPromoInput('');
      setDirectAppliedPromo(null);
      setDirectPromoError(null);
      setDirectEmployeeCode('');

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
      setDirectError((err as Error).message || 'حدث خطأ أثناء إتمام الطلب.');
    } finally {
      setDirectSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="الشراء المباشر للمنتج"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#D6C7BE] bg-[#FAF7F5] text-[#1F1216] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#D97706]/35 bg-gradient-to-l from-[#350D19] via-[#4A1525] to-[#6B1D34] px-5 py-4 text-white">
          <div>
            <h3 className="font-display text-base font-extrabold text-white">
              الشراء المباشر — {directSummary.product.name}
            </h3>
            <p className="text-[11px] text-white/80">إتمام طلب هذا المنتج مباشرة بدون السلة</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-lg p-1.5 text-white/90 hover:bg-white/15 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {directSubmitted ? (
            <div className="rounded-2xl border border-[#E7DED8] bg-white p-6 text-center shadow-sm">
              <CheckCircle2 className="mx-auto h-12 w-12 text-[#D97706]" />
              <h4 className="mt-3 font-display text-xl font-extrabold text-[#4A1525]">
                تم تسجيل طلبك بنجاح
              </h4>
              <p className="mt-2 text-sm text-[#5C474E]">
                {directSubmitted.order.order_number ? `رقم الطلب: #${directSubmitted.order.order_number}` : ''}
                {directSubmitted.order.invoice_code ? ` · ${directSubmitted.order.invoice_code}` : ''}
              </p>
              <p className="mt-3 text-xs leading-relaxed text-[#5C474E]">
                اضغط على الزر التالي لإرسال الفاتورة المنسّقة إلى واتساب المتجر وتأكيد الطلب مباشرة.
              </p>
              <a
                href={directSubmitted.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] py-3 text-sm font-bold text-white transition hover:brightness-110"
              >
                <ExternalLink className="h-4 w-4" />
                <span>إرسال الفاتورة عبر واتساب</span>
              </a>
              <button
                type="button"
                onClick={onClose}
                className="mt-3 w-full rounded-xl border border-[#D6C7BE] py-2.5 text-xs font-semibold text-[#1F1216] cursor-pointer"
              >
                العودة للمتجر
              </button>
            </div>
          ) : (
            <form
              id="direct-buy-form"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void submitDirectOrder();
              }}
              className="space-y-4"
            >
              {/* Product snapshot */}
              <div className="flex gap-3 rounded-xl border border-[#E7DED8] bg-white p-3">
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-[#E7DED8] bg-[#FAF7F5]">
                  {getPrimaryProductImage(directSummary.product) ? (
                    <img
                      src={getPrimaryProductImage(directSummary.product) || ''}
                      alt={directSummary.product.name}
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
                    {directSummary.product.name}
                  </p>
                  {directSummary.variant && (
                    <p className="mt-0.5 text-[11px] font-medium text-[#B45309]">
                      {formatVariantLabel(directSummary.variant)}
                    </p>
                  )}
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-[#4A1525] tabular-nums">
                      {formatCurrency(directSummary.subtotal)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDirectQty((q) => Math.max(1, q - 1))}
                        aria-label="تقليل الكمية"
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#D6C7BE] hover:bg-[#FAF7F5] cursor-pointer"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center font-mono text-xs font-bold tabular-nums">
                        {directSummary.safeQty}
                      </span>
                      <button
                        type="button"
                        disabled={
                          Number.isFinite(directSummary.stockNum) &&
                          directSummary.stockNum > 0 &&
                          directSummary.safeQty >= directSummary.stockNum
                        }
                        onClick={() => setDirectQty((q) => q + 1)}
                        aria-label="زيادة الكمية"
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#D6C7BE] hover:bg-[#FAF7F5] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Customer fields */}
              <div className="space-y-3 rounded-2xl border border-[#E7DED8] bg-white p-4">
                <h4 className="font-display text-sm font-bold text-[#4A1525]">بيانات الاستلام</h4>
                <input
                  value={directName}
                  onChange={(e) => setDirectName(e.target.value)}
                  placeholder="الاسم بالكامل *"
                  className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm focus:border-[#D97706] focus:bg-white focus:outline-none"
                />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="tel"
                    dir="ltr"
                    value={directPhone}
                    onChange={(e) => setDirectPhone(e.target.value)}
                    placeholder="رقم الهاتف *"
                    className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm text-right focus:border-[#D97706] focus:bg-white focus:outline-none"
                  />
                  <input
                    type="tel"
                    dir="ltr"
                    value={directPhone2}
                    onChange={(e) => setDirectPhone2(e.target.value)}
                    placeholder="هاتف إضافي (اختياري)"
                    className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm text-right focus:border-[#D97706] focus:bg-white focus:outline-none"
                  />
                </div>
                {!shippingStopped && (
                  <div className="space-y-1.5">
                    <select
                      required
                      disabled={directGovsLoading}
                      value={directGovId}
                      onChange={(e) => setDirectGovId(e.target.value)}
                      className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm focus:border-[#D97706] focus:bg-white focus:outline-none disabled:opacity-60"
                    >
                      <option value="">
                        {directGovsLoading
                          ? 'جاري تحميل المحافظات...'
                          : directGovs.length > 0
                          ? 'اختر المحافظة *'
                          : 'لا توجد محافظات متاحة حالياً'}
                      </option>
                      {directGovs.map((g) => (
                        <option key={g.id} value={g.id}>
                          {`${g.name} — ${formatCurrency(g.shipping_fee)}`}
                        </option>
                      ))}
                    </select>
                    {directGovsError && (
                      <p className="text-[11px] font-semibold text-red-600">
                        {directGovsError}
                      </p>
                    )}
                  </div>
                )}
                <textarea
                  rows={2}
                  value={directAddress}
                  onChange={(e) => setDirectAddress(e.target.value)}
                  placeholder="العنوان بالتفصيل (المنطقة، الشارع، رقم العمارة والشقة) *"
                  className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm focus:border-[#D97706] focus:bg-white focus:outline-none"
                />
                <input
                  value={directNotes}
                  onChange={(e) => setDirectNotes(e.target.value)}
                  placeholder="ملاحظات إضافية (اختياري)"
                  className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm focus:border-[#D97706] focus:bg-white focus:outline-none"
                />

                {/* Optional Employee Code Attribution */}
                <div className="space-y-1 pt-1">
                  <label className="block text-xs font-extrabold text-[#4A1525]">
                    كود الموظف (اختياري)
                  </label>
                  <input
                    dir="ltr"
                    value={directEmployeeCode}
                    onChange={(e) => setDirectEmployeeCode(e.target.value)}
                    placeholder="أدخل كود الموظف إن وُجد"
                    className="w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2.5 text-right font-mono text-sm font-bold text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                  />
                </div>

                {/* Strictly Optional Promo Code */}
                <div className="space-y-1.5 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-3">
                  <label className="block text-xs font-bold text-[#3B242B]">
                    كود الخصم (اختياري)
                  </label>
                  <div className="flex gap-2">
                    <input
                      dir="ltr"
                      value={directPromoInput}
                      onChange={(e) => {
                        setDirectPromoInput(e.target.value);
                        if (directPromoError) setDirectPromoError(null);
                      }}
                      placeholder="أدخل كود الخصم إن وُجد"
                      className="min-h-[38px] w-full rounded-xl border border-[#D6C7BE] bg-white px-3 text-right font-mono text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const raw = directPromoInput.trim();
                        if (!raw) {
                          setDirectAppliedPromo(null);
                          setDirectPromoError(null);
                          return;
                        }
                        const lookup = resolvePromoCode(settings, raw, directSummary.subtotal);
                        if (!lookup.ok) {
                          setDirectAppliedPromo(null);
                          if (lookup.reason === 'expired') {
                            setDirectPromoError('انتهت صلاحية كود الخصم.');
                          } else if (lookup.reason === 'min_order') {
                            setDirectPromoError(
                              `الحد الأدنى لتطبيق هذا الكود هو ${formatCurrency(lookup.minOrder || 0)}.`
                            );
                          } else {
                            setDirectPromoError('كود الخصم غير صحيح أو غير نشط.');
                          }
                          return;
                        }
                        setDirectAppliedPromo(lookup.promo);
                        setDirectPromoError(null);
                      }}
                      className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-xl bg-[#4A1525] px-4 text-xs font-extrabold text-[#FBBF24] transition hover:bg-[#350D19] cursor-pointer"
                    >
                      تطبيق
                    </button>
                  </div>
                  {directPromoError && (
                    <p className="text-[11px] font-semibold text-red-600">{directPromoError}</p>
                  )}
                  {directAppliedPromo && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#15803D]/30 bg-[#F0FDF4] px-2.5 py-1.5 text-[11px] font-bold text-[#15803D]">
                      <span>
                        تم تطبيق كود <strong dir="ltr" className="font-mono">{directAppliedPromo.code}</strong>{' '}
                        {directAppliedPromo.discountType === 'fixed'
                          ? `(-${formatCurrency(directAppliedPromo.amount)})`
                          : `(${directAppliedPromo.percent}%)`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setDirectAppliedPromo(null);
                          setDirectPromoInput('');
                          setDirectPromoError(null);
                        }}
                        className="text-[#E11D48] underline cursor-pointer"
                      >
                        إزالة
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Payment methods */}
              <div className="space-y-2 rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs">
                <h4 className="font-display text-sm font-extrabold text-[#4A1525]">طريقة الدفع</h4>

                {codCfg.enabled && (
                  <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${directPaymentMethod === 'cod' ? 'border-[#4A1525] bg-[#FAF7F5]' : 'border-[#D6C7BE] hover:border-[#D97706]'}`}>
                    <input
                      type="radio"
                      name="direct_payment_method"
                      checked={directPaymentMethod === 'cod'}
                      onChange={() => setDirectPaymentMethod('cod')}
                      className="mt-1 accent-[#4A1525]"
                    />
                    <div className="min-w-0 flex-1 text-sm font-bold text-[#1F1216]">
                      <div className="flex flex-wrap items-center gap-2">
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
                        <p className="mt-0.5 text-xs font-normal text-[#5C474E]">{codCfg.instructions}</p>
                      )}
                    </div>
                  </label>
                )}

                {instapayCfg.enabled && (
                  <label className={`block cursor-pointer rounded-xl border p-3 transition ${directPaymentMethod === 'instapay' ? 'border-[#4A1525] bg-[#FAF7F5]' : 'border-[#D6C7BE] hover:border-[#D97706]'}`}>
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="direct_payment_method"
                        checked={directPaymentMethod === 'instapay'}
                        onChange={() => setDirectPaymentMethod('instapay')}
                        className="mt-1 accent-[#4A1525]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#1F1216]">
                          <Smartphone className="h-4 w-4 shrink-0 text-[#D97706]" />
                          <span>{instapayCfg.label}</span>
                          <PaymentLogoBadge src="/payment-logos/instapay-trim.png" alt={instapayCfg.label} />
                          {instapayCfg.badge_enabled && instapayCfg.badge && (
                            <span className="rounded-full bg-[#4A1525] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                              {instapayCfg.badge}
                            </span>
                          )}
                        </div>
                        {directPaymentMethod === 'instapay' && (
                          <div className="mt-2 space-y-1.5 rounded-lg border border-[#D6C7BE] bg-white p-2.5 text-xs">
                            {instapayCfg.account_name && (
                              <p>اسم الحساب: <strong>{instapayCfg.account_name}</strong></p>
                            )}
                            {instapayCfg.account_number && (
                              <div className="flex items-center justify-between gap-2">
                                <span dir="ltr" className="font-mono font-bold text-[#4A1525]">{instapayCfg.account_number}</span>
                                <button
                                  type="button"
                                  onClick={() => void handleDirectCopy(instapayCfg.account_number || '', 'instapay')}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B45309] cursor-pointer"
                                >
                                  {directCopiedMethod === 'instapay' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  <span>{directCopiedMethod === 'instapay' ? 'تم النسخ' : 'نسخ'}</span>
                                </button>
                              </div>
                            )}
                            {instapayCfg.instructions && (
                              <p className="text-[#5C474E]">{instapayCfg.instructions}</p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </label>
                )}

                {vfCfg.enabled && (
                  <label className={`block cursor-pointer rounded-xl border p-3 transition ${directPaymentMethod === 'vodafone_cash' ? 'border-[#4A1525] bg-[#FAF7F5]' : 'border-[#D6C7BE] hover:border-[#D97706]'}`}>
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="direct_payment_method"
                        checked={directPaymentMethod === 'vodafone_cash'}
                        onChange={() => setDirectPaymentMethod('vodafone_cash')}
                        className="mt-1 accent-[#4A1525]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#1F1216]">
                          <Wallet className="h-4 w-4 shrink-0 text-[#EA580C]" />
                          <span>{vfCfg.label}</span>
                          <PaymentLogoBadge src="/payment-logos/vodafone-cash.jpg" alt={vfCfg.label} />
                          {vfCfg.badge_enabled && vfCfg.badge && (
                            <span className="rounded-full bg-[#EA580C] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                              {vfCfg.badge}
                            </span>
                          )}
                        </div>
                        {directPaymentMethod === 'vodafone_cash' && (
                          <div className="mt-2 space-y-1.5 rounded-lg border border-[#D6C7BE] bg-white p-2.5 text-xs">
                            {vfCfg.account_name && (
                              <p>اسم صاحب المحفظة: <strong>{vfCfg.account_name}</strong></p>
                            )}
                            {vfCfg.account_number && (
                              <div className="flex items-center justify-between gap-2">
                                <span dir="ltr" className="font-mono font-bold text-[#4A1525]">{vfCfg.account_number}</span>
                                <button
                                  type="button"
                                  onClick={() => void handleDirectCopy(vfCfg.account_number || '', 'vodafone_cash')}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B45309] cursor-pointer"
                                >
                                  {directCopiedMethod === 'vodafone_cash' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  <span>{directCopiedMethod === 'vodafone_cash' ? 'تم النسخ' : 'نسخ'}</span>
                                </button>
                              </div>
                            )}
                            {vfCfg.instructions && (
                              <p className="text-[#5C474E]">{vfCfg.instructions}</p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </label>
                )}

                {kashierCfg.enabled && (
                  <label className={`block cursor-pointer rounded-xl border p-3 transition ${directPaymentMethod === 'kashier' ? 'border-[#4A1525] bg-[#FAF7F5]' : 'border-[#D6C7BE] hover:border-[#D97706]'}`}>
                    <div className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="direct_payment_method"
                        checked={directPaymentMethod === 'kashier'}
                        onChange={() => setDirectPaymentMethod('kashier')}
                        className="mt-1 accent-[#4A1525]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#1F1216]">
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
                        {directPaymentMethod === 'kashier' && (
                          <div className="mt-2 space-y-1.5 rounded-lg border border-[#D6C7BE] bg-white p-2.5 text-xs">
                            {kashierCfg.merchant_id && (
                              <p className="text-[#3B242B]">
                                معرف التاجر:{' '}
                                <span dir="ltr" className="font-mono font-bold text-[#4A1525]">
                                  {kashierCfg.merchant_id}
                                </span>
                              </p>
                            )}
                            {(kashierCfg.customer_instructions || kashierCfg.instructions) ? (
                              <p className="whitespace-pre-line text-[#5C474E]">
                                {kashierCfg.customer_instructions || kashierCfg.instructions}
                              </p>
                            ) : (
                              <p className="text-[#5C474E]">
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
                  radioName="direct_payment_method"
                  selectedMethod={directPaymentMethod}
                  onSelect={(key) => setDirectPaymentMethod(key)}
                  email={directEasyKashEmail}
                  onEmailChange={setDirectEasyKashEmail}
                  borderClassName="border-[#D6C7BE]"
                />
              </div>
            </form>
          )}
        </div>

        {!directSubmitted && (
          <div className="border-t border-[#D6C7BE] bg-white px-5 py-4 shadow-[0_-4px_12px_rgba(74,21,37,0.06)]">
            <div className="space-y-1 text-xs">
              {directSummary.discountTotal > 0 ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-[#5C474E]">الإجمالي قبل الخصم</span>
                    <span className="font-mono font-semibold text-slate-500 line-through tabular-nums">
                      {formatCurrency(directSummary.originalSubtotal)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-[#EA580C]">
                    <span>خصم العروض والمنتجات</span>
                    <span className="font-mono font-bold tabular-nums">
                      -{formatCurrency(directSummary.discountTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#5C474E]">المجموع بعد الخصم</span>
                    <span className="font-mono font-semibold text-[#1F1216] tabular-nums">
                      {formatCurrency(directSummary.subtotal)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between">
                  <span className="text-[#5C474E]">المجموع الفرعي</span>
                  <span className="font-mono font-semibold text-[#1F1216] tabular-nums">
                    {formatCurrency(directSummary.subtotal)}
                  </span>
                </div>
              )}
              {directAppliedPromo && directSummary.promoDiscountAmount > 0 && (
                <div className="flex justify-between font-bold text-[#15803D]">
                  <span>
                    خصم الكود (<span dir="ltr" className="font-mono">{directAppliedPromo.code}</span>
                    {directAppliedPromo.discountType === 'percent' ? ` · ${directAppliedPromo.percent}%` : ''})
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    -{formatCurrency(directSummary.promoDiscountAmount)}
                  </span>
                </div>
              )}
              {!shippingStopped && (
                <div className="flex justify-between">
                  <span className="text-[#5C474E]">الشحن</span>
                  <span className="font-mono font-semibold text-[#1F1216] tabular-nums">
                    {directSummary.shipping.isFree
                      ? 'مجاني'
                      : directSummary.selectedGov
                      ? formatCurrency(directSummary.shipping.fee)
                      : 'اختر المحافظة'}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#D6C7BE] pt-2 text-base font-extrabold text-[#4A1525]">
                <span>الإجمالي النهائي</span>
                <span className="font-mono tabular-nums">{formatCurrency(directSummary.total)}</span>
              </div>
            </div>

            {directError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700"
              >
                {directError}
              </div>
            )}

            <button
              type="button"
              onClick={() => void submitDirectOrder()}
              disabled={directSubmitting}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] py-3 text-sm font-bold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
            >
              {directSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {isEasyKashPlanKey(directPaymentMethod)
                  ? 'المتابعة للدفع عبر EasyKash'
                  : 'تأكيد الطلب وإرسال الفاتورة واتساب'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
