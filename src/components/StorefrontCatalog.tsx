import React, { useEffect, useMemo, useState } from 'react';
import {
  ShoppingBag,
  Scale,
  Eye,
  Package,
  MessageCircle,
  Lock,
  Star,
  ZoomIn,
  Zap,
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
  Heart,
} from 'lucide-react';
import type {
  Branch,
  Category,
  EasyKashOptionId,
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
  getProductVariants,
  isStoreShippingStopped,
} from '../lib/pricing';
import { getPrimaryProductImage } from '../lib/productMedia';
import { getDeterministicProductReviews } from '../lib/productReviews';
import type { ProductSortKey } from '../lib/storeFilters';
import { BRAND_WHATSAPP_INTL, getPaymentMethodConfig, normalizeDigits } from '../lib/brand';
import { supabase } from '../lib/supabase';
import {
  buildWhatsAppInvoiceMessage,
  buildWhatsAppUrl,
  resolveStoreWhatsAppNumber,
} from '../lib/whatsapp';
import { resolveDisplayProductCode } from '../lib/productCode';

const DIRECT_EASYKASH_OPTIONS: {
  id: EasyKashOptionId;
  label: string;
  sub: string;
  isInstallment?: boolean;
}[] = [
  { id: 'card', label: 'بطاقة بنكية (Visa / Mastercard)', sub: 'دفع إلكتروني فوري وآمن' },
  { id: 'apple_pay', label: 'Apple Pay', sub: 'دفع سريع عبر أجهزة Apple' },
  { id: 'meeza', label: 'بطاقة ميزة', sub: 'بطاقات الدفع الوطنية المصرية' },
  { id: 'mobile_wallets', label: 'المحافظ الإلكترونية', sub: 'فودافون · أورانج · اتصالات · WE' },
  { id: 'fawry', label: 'فوري (Fawry)', sub: 'كود دفع عبر منافذ فوري' },
  { id: 'aman_cash', label: 'أمان كاش', sub: 'دفع نقدي عبر منافذ أمان' },
  { id: 'valu_direct', label: 'فاليو (ValU)', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'souhoola', label: 'سهولة (Souhoola)', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'aman_installments', label: 'أمان تقسيط', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'klivvr', label: 'كليفر (Klivvr)', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'tru', label: 'ترو (Tru)', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'contact', label: 'كونتكت (Contact)', sub: 'تقسيط شركة BNPL', isInstallment: true },
  { id: 'nbe_12m', label: 'البنك الأهلي — 12 شهر', sub: 'تقسيط بنكي', isInstallment: true },
  { id: 'nbe_18m', label: 'البنك الأهلي — 18 شهر', sub: 'تقسيط بنكي', isInstallment: true },
];

interface StorefrontCatalogProps {
  settings: StoreSettings;
  products: Product[];
  allProductsCount: number;
  categories: Category[];
  branches: Branch[];
  offers: Offer[];
  selectedCategoryId: string | 'all';
  selectedBranchId: string | 'all';
  sortBy: ProductSortKey;
  discountedOnly: boolean;
  compareIds: string[];
  wishlistIds: string[];
  loading: boolean;
  onBranchChange: (id: string | 'all') => void;
  onSortChange: (sort: ProductSortKey) => void;
  onToggleDiscountedOnly: () => void;
  onClearFilters: () => void;
  onOpenProduct: (product: Product) => void;
  onAddToCart: (product: Product, variant: ProductVariant | null) => void;
  onToggleCompare: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
  onOpenAdmin: () => void;
}

export const StorefrontCatalog: React.FC<StorefrontCatalogProps> = ({
  settings,
  products,
  allProductsCount,
  categories,
  branches,
  offers,
  selectedCategoryId,
  selectedBranchId,
  sortBy,
  discountedOnly,
  compareIds,
  wishlistIds,
  loading,
  onBranchChange,
  onSortChange,
  onToggleDiscountedOnly,
  onClearFilters,
  onOpenProduct,
  onAddToCart,
  onToggleCompare,
  onToggleWishlist,
  onOpenAdmin,
}) => {
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [directBuyTarget, setDirectBuyTarget] = useState<{
    product: Product;
    variant: ProductVariant | null;
  } | null>(null);
  const [directQty, setDirectQty] = useState(1);
  const [directGovs, setDirectGovs] = useState<Governorate[]>([]);
  const [directGovsLoaded, setDirectGovsLoaded] = useState(false);
  const [directName, setDirectName] = useState('');
  const [directPhone, setDirectPhone] = useState('');
  const [directPhone2, setDirectPhone2] = useState('');
  const [directGovId, setDirectGovId] = useState('');
  const [directAddress, setDirectAddress] = useState('');
  const [directNotes, setDirectNotes] = useState('');
  const [directPaymentMethod, setDirectPaymentMethod] = useState<PaymentMethodKey>('cod');
  const [directEasyKashOption, setDirectEasyKashOption] = useState<EasyKashOptionId>('card');
  const [directSubmitting, setDirectSubmitting] = useState(false);
  const [directError, setDirectError] = useState<string | null>(null);
  const [directCopied, setDirectCopied] = useState(false);
  const [directSubmitted, setDirectSubmitted] = useState<{
    order: Order;
    whatsappUrl: string;
  } | null>(null);

  const codCfg = getPaymentMethodConfig(settings, 'cod');
  const instapayCfg = getPaymentMethodConfig(settings, 'instapay');
  const vfCfg = getPaymentMethodConfig(settings, 'vodafone_cash');
  const ekCfg = getPaymentMethodConfig(settings, 'easycash');
  const shippingStopped = isStoreShippingStopped(settings);

  useEffect(() => {
    if (!directBuyTarget || directGovsLoaded) return;
    let cancelled = false;
    supabase
      .from('governorates')
      .select('*')
      .order('sort_order', { ascending: true })
      .then(({ data }) => {
        if (cancelled) return;
        if (Array.isArray(data)) {
          setDirectGovs(data.filter((g) => g.is_active !== false) as Governorate[]);
        }
        setDirectGovsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [directBuyTarget, directGovsLoaded]);

  useEffect(() => {
    const enabledMap: Record<PaymentMethodKey, boolean> = {
      cod: codCfg.enabled,
      instapay: instapayCfg.enabled,
      vodafone_cash: vfCfg.enabled,
      easycash: ekCfg.enabled,
    };
    if (!enabledMap[directPaymentMethod]) {
      const firstEnabled = (['cod', 'instapay', 'vodafone_cash', 'easycash'] as PaymentMethodKey[]).find(
        (k) => enabledMap[k]
      );
      if (firstEnabled) setDirectPaymentMethod(firstEnabled);
    }
  }, [codCfg.enabled, instapayCfg.enabled, vfCfg.enabled, ekCfg.enabled, directPaymentMethod]);

  const directSummary = useMemo(() => {
    if (!directBuyTarget) return null;
    const { product, variant } = directBuyTarget;
    const safeQty = Math.max(1, Math.round(Number(directQty || 1)));
    const price = computeEffectivePrice(product, offers, variant, categories, branches);
    const stockNum = Number(product.stock_quantity ?? 0);
    const isOutOfStock = Number.isFinite(stockNum) && stockNum <= 0;
    const exceedsStock = Number.isFinite(stockNum) && stockNum > 0 && safeQty > stockNum;
    const subtotal = price.finalPrice * safeQty;
    const discountTotal = price.discountAmount * safeQty;
    const originalSubtotal = subtotal + discountTotal;
    const selectedGov = shippingStopped ? undefined : directGovs.find((g) => g.id === directGovId);
    const shipping = computeShippingFee(
      subtotal,
      selectedGov ? Number(selectedGov.shipping_fee || 0) : 0,
      settings
    );
    const total = shippingStopped ? subtotal : subtotal + shipping.fee;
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
      originalSubtotal,
      selectedGov,
      shipping,
      total,
    };
  }, [directBuyTarget, directQty, offers, categories, branches, shippingStopped, directGovs, directGovId, settings]);

  const openDirectBuy = (product: Product, variant: ProductVariant | null) => {
    setDirectBuyTarget({ product, variant });
    setDirectQty(1);
    setDirectError(null);
    setDirectSubmitted(null);
  };

  const closeDirectBuy = () => {
    setDirectBuyTarget(null);
    setDirectError(null);
    setDirectSubmitted(null);
  };

  const handleDirectCopy = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setDirectCopied(true);
      window.setTimeout(() => setDirectCopied(false), 1800);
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
    const cleanPhone = normalizeDigits(directPhone).replace(/[^\d+]/g, '');
    if (cleanPhone.length < 10) {
      setDirectError('يرجى إدخال رقم هاتف صحيح (11 رقم).');
      return;
    }
    if (!shippingStopped && directGovs.length > 0 && !directGovId) {
      setDirectError('يرجى اختيار المحافظة لحساب الشحن.');
      return;
    }
    if (!directAddress.trim()) {
      setDirectError('يرجى إدخال العنوان بالتفصيل.');
      return;
    }

    if (directPaymentMethod === 'easycash') {
      const opt = DIRECT_EASYKASH_OPTIONS.find((o) => o.id === directEasyKashOption);
      if (opt?.isInstallment) {
        const minAmt = getEffectiveInstallmentMinimum(settings, opt.id);
        if (directSummary.total < minAmt) {
          setDirectError(`الحد الأدنى لخطة "${opt.label}" هو ${formatCurrency(minAmt)}.`);
          return;
        }
      }
    }

    const mappedChannel = directEasyKashOption === 'valu_direct' ? 'valu' : directEasyKashOption;
    setDirectSubmitting(true);
    try {
      const { product, variant, safeQty, price } = directSummary;
      const rpcItems = [
        {
          product_id: product.id,
          product_code: resolveDisplayProductCode(product) || null,
          product_name: product.name,
          variant_id: variant?.id || null,
          variant_label: formatVariantLabel(variant) || null,
          quantity: safeQty,
          unit_price: price.finalPrice,
          original_price: price.compareAtPrice ?? price.basePrice,
        },
      ];

      const { data: orderData, error: rpcError } = await supabase.rpc('create_order_secure', {
        p_customer_name: directName.trim(),
        p_customer_phone: cleanPhone,
        p_customer_phone_2: normalizeDigits(directPhone2).replace(/[^\d+]/g, '') || null,
        p_governorate_id: shippingStopped ? null : directGovId || null,
        p_address: directAddress.trim(),
        p_notes: directNotes.trim() || null,
        p_payment_method: directPaymentMethod,
        p_payment_channel: directPaymentMethod === 'easycash' ? mappedChannel : null,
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
          rpcError?.message || bodyErr?.error || bodyErr?.message || 'تعذر تسجيل الطلب على الخادم.'
        ).trim();
        throw new Error(`[${errCode}] ${errMessage}`);
      }

      const rawRecord =
        bodyErr && bodyErr.order && typeof bodyErr.order === 'object'
          ? (bodyErr.order as Record<string, unknown>)
          : bodyErr || {};

      const persistedSubtotal = Number(rawRecord.subtotal ?? directSummary.subtotal);
      const persistedDiscount = Number(rawRecord.discount_total ?? directSummary.discountTotal);
      const persistedShipping = shippingStopped
        ? 0
        : Number(rawRecord.shipping_fee ?? directSummary.shipping.fee);
      const persistedTotal = shippingStopped
        ? persistedSubtotal
        : Number(rawRecord.total_amount ?? persistedSubtotal + persistedShipping);

      const createdOrder: Order = {
        id: String(rawRecord.id || rawRecord.order_id || ''),
        order_number: Number(rawRecord.order_number || 0) || undefined,
        invoice_code: rawRecord.invoice_code ? String(rawRecord.invoice_code) : undefined,
        customer_name: directName.trim(),
        customer_phone: cleanPhone,
        customer_phone_2: directPhone2.trim() || null,
        governorate_name: directSummary.selectedGov?.name || null,
        address: directAddress.trim(),
        notes: directNotes.trim() || null,
        payment_method: directPaymentMethod,
        payment_channel: directPaymentMethod === 'easycash' ? mappedChannel : null,
        payment_status: directPaymentMethod === 'easycash' ? 'pending' : null,
        subtotal: persistedSubtotal,
        discount_total: persistedDiscount,
        shipping_fee: persistedShipping,
        total_amount: persistedTotal,
        status: 'new',
        created_at: rawRecord.created_at ? String(rawRecord.created_at) : new Date().toISOString(),
      };

      const invoiceItems: OrderItem[] = [
        {
          product_id: product.id,
          product_code: resolveDisplayProductCode(product) || undefined,
          product_name: product.name,
          variant_label: formatVariantLabel(variant) || null,
          quantity: safeQty,
          unit_price: price.finalPrice,
          original_price: price.compareAtPrice,
          line_total: directSummary.subtotal,
        },
      ];

      if (directPaymentMethod === 'easycash' && createdOrder.id) {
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
        window.location.href = String(initJson.redirectUrl);
        return;
      }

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

      setDirectSubmitted({ order: createdOrder, whatsappUrl: waUrl });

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

  const visibleBranches =
    selectedCategoryId === 'all'
      ? branches
      : branches.filter((b) => b.category_id === selectedCategoryId);

  const activeCategory =
    selectedCategoryId === 'all'
      ? null
      : categories.find((c) => c.id === selectedCategoryId) || null;
  const intl = (settings.whatsapp_intl || BRAND_WHATSAPP_INTL).replace(/[^\d]/g, '') || BRAND_WHATSAPP_INTL;

  return (
    <section id="catalog" className="mx-auto max-w-7xl px-4 py-8 sm:px-6 scroll-mt-20">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E7DED8] pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display text-xl font-extrabold text-[#1F1216] sm:text-2xl">
              {discountedOnly
                ? 'العروض والخصومات'
                : activeCategory
                ? activeCategory.name
                : 'جميع المنتجات'}
            </h2>
            {(activeCategory || discountedOnly) && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white ${
                  discountedOnly
                    ? 'bg-gradient-to-l from-[#EA580C] to-[#F97316]'
                    : 'bg-[#D97706]'
                }`}
              >
                {discountedOnly ? 'خصومات نشطة' : 'قسم مفعّل'}
              </span>
            )}
            {(activeCategory || discountedOnly || selectedBranchId !== 'all') && (
              <button
                type="button"
                onClick={onClearFilters}
                className="text-xs font-bold text-[#4A1525] underline-offset-2 hover:underline cursor-pointer"
              >
                عرض الكل
              </button>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#5C474E] tabular-nums">
            عرض {products.length} منتج
            {selectedCategoryId !== 'all' || discountedOnly ? ' ضمن التصفية الحالية' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleDiscountedOnly}
            className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
              discountedOnly
                ? 'border-[#EA580C] bg-gradient-to-l from-[#EA580C] to-[#F97316] text-white shadow-xs'
                : 'border-[#D6C7BE] bg-white text-[#1F1216] hover:border-[#EA580C] hover:text-[#EA580C]'
            }`}
          >
            العروض والخصومات
          </button>

          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as ProductSortKey)}
            aria-label="ترتيب المنتجات"
            className="rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs font-semibold text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#D97706]/30 cursor-pointer"
          >
            <option value="default">الترتيب الافتراضي</option>
            <option value="newest">الأحدث</option>
            <option value="price_asc">السعر: من الأقل للأعلى</option>
            <option value="price_desc">السعر: من الأعلى للأقل</option>
            <option value="discounted">الأعلى خصماً</option>
          </select>
        </div>
      </div>

      {/* Sub-category branches — render-hidden */}
      {visibleBranches.length > 0 && (
        <div aria-hidden="true" className="hidden">
          <button
            type="button"
            onClick={() => onBranchChange('all')}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              selectedBranchId === 'all'
                ? 'border-[#4A1525] bg-[#4A1525] text-white shadow-xs'
                : 'border-[#D6C7BE] bg-white text-[#4A1525] hover:border-[#D97706]'
            }`}
          >
            كل الفروع
          </button>
          {visibleBranches.map((br) => (
            <button
              key={br.id}
              type="button"
              onClick={() => onBranchChange(br.id)}
              className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                selectedBranchId === br.id
                  ? 'border-[#4A1525] bg-[#4A1525] text-white shadow-xs'
                  : 'border-[#D6C7BE] bg-white text-[#4A1525] hover:border-[#D97706]'
              }`}
            >
              {br.name}
            </button>
          ))}
        </div>
      )}

      {/* Loading skeleton */}
      {loading && products.length === 0 ? (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="animate-pulse rounded-2xl border border-[#E7DED8] bg-white p-3">
              <div className="aspect-[4/3] rounded-xl bg-[#F0E9E4]" />
              <div className="mt-3 h-3 w-1/2 rounded bg-[#F0E9E4]" />
              <div className="mt-2 h-4 w-4/5 rounded bg-[#F0E9E4]" />
              <div className="mt-4 h-8 w-full rounded-xl bg-[#F0E9E4]" />
            </div>
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-[#E7DED8] bg-white px-6 py-14 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E7DED8] bg-[#FAF7F5] text-[#4A1525]">
            <Package className="h-7 w-7" />
          </div>
          <h3 className="mt-4 font-display text-lg font-extrabold text-[#1F1216]">
            {allProductsCount === 0
              ? 'جاري تجهيز تشكيلة المنتجات الجديدة'
              : 'لا توجد منتجات مطابقة للبحث'}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#5C474E]">
            {allProductsCount === 0
              ? 'يتم حالياً تحديث كتالوج AYA SALAH GALLERY. يمكنك التواصل معنا مباشرة عبر واتساب لطلب أي منتج أو الدخول إلى لوحة الإدارة لإضافة المنتجات أو استيراد ملف Excel.'
              : 'جربي مسح كلمات البحث أو اختيار قسم آخر لعرض جميع المنتجات المتاحة.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {allProductsCount > 0 ? (
              <button
                type="button"
                onClick={onClearFilters}
                className="rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-110 cursor-pointer"
              >
                عرض كل المنتجات
              </button>
            ) : (
              <>
                <a
                  href={`https://wa.me/${intl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-110"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>تواصل عبر واتساب</span>
                </a>
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-5 py-2.5 text-sm font-bold text-[#4A1525] transition hover:border-[#D97706] cursor-pointer"
                >
                  <Lock className="h-4 w-4" />
                  <span>دخول لوحة الإدارة</span>
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {products.map((product) => {
            const img = getPrimaryProductImage(product);
            const variants = getProductVariants(product);
            const activeVariant =
              variants.find((v) => v.id === selectedVariants[product.id]) || variants[0] || null;
            const pricing = computeEffectivePrice(
              product,
              offers,
              activeVariant,
              categories,
              branches
            );
            const category = categories.find((c) => c.id === product.category_id);
            const isCompared = compareIds.includes(product.id);
            const isWishlisted = wishlistIds.includes(product.id);
            const outOfStock = Number(product.stock_quantity || 0) <= 0;
            const reviewsData = getDeterministicProductReviews(product.id, product.name);

            return (
              <article
                key={product.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[#E7DED8] bg-white shadow-xs transition duration-200 hover:-translate-y-0.5 hover:border-[#D97706] hover:shadow-lg"
              >
                {/* Product image */}
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#FAF7F5] border-b border-[#E7DED8]">
                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    aria-label={`عرض تفاصيل ${product.name}`}
                    className="block h-full w-full text-right cursor-pointer"
                  >
                    {img ? (
                      <img
                        src={img}
                        alt={product.name}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="h-full w-full object-contain p-3 transition duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-4 text-center text-[#B8A59E]">
                        <Package className="h-9 w-9" />
                        <span className="line-clamp-2 text-[11px] font-bold text-[#7A6169]">
                          {product.name}
                        </span>
                      </div>
                    )}

                    {pricing.hasDiscount && pricing.discountPercent > 0 && (
                      <span className="absolute right-3 top-3 rounded-lg bg-gradient-to-l from-[#EA580C] to-[#F97316] px-2.5 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums shadow-sm">
                        -{pricing.discountPercent}%
                      </span>
                    )}

                    {product.is_featured && (
                      <span className="absolute left-3 top-3 rounded-lg bg-[#D97706] px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                        مميز
                      </span>
                    )}

                    <span
                      aria-hidden="true"
                      className="absolute bottom-2.5 left-2.5 flex h-8 w-8 items-center justify-center rounded-full border border-[#E7DED8] bg-white/95 text-[#4A1525] shadow-xs transition group-hover:border-[#D97706] group-hover:text-[#D97706]"
                    >
                      <ZoomIn className="h-4 w-4" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleWishlist(product.id);
                    }}
                    aria-label={isWishlisted ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                    aria-pressed={isWishlisted}
                    title={isWishlisted ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                    className={`absolute bottom-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full border shadow-xs transition cursor-pointer ${
                      isWishlisted
                        ? 'border-[#4A1525] bg-[#FAF7F5] text-[#4A1525]'
                        : 'border-[#E7DED8] bg-white/95 text-[#5C474E] hover:border-[#4A1525] hover:text-[#4A1525]'
                    }`}
                  >
                    <Heart
                      className={`h-4 w-4 ${
                        isWishlisted ? 'fill-[#4A1525] text-[#4A1525]' : ''
                      }`}
                    />
                  </button>
                </div>

                {/* Info */}
                <div className="flex flex-1 flex-col p-4">
                  {/* Savings pill matching 9999.png (non-green coral/amber tone) */}
                  {pricing.hasDiscount && pricing.discountAmount > 0 && (
                    <div className="mb-2 flex items-center justify-start">
                      <span className="inline-flex items-center rounded-md border border-[#FDBA74] bg-[#FFF7ED] px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-[#EA580C] tabular-nums">
                        وفّر {formatCurrency(pricing.discountAmount)}
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="text-right font-display text-sm font-extrabold leading-snug text-[#1F1216] hover:text-[#4A1525] line-clamp-2 cursor-pointer"
                  >
                    {product.name}
                  </button>

                  <p className="mt-1 truncate text-[11px] font-semibold text-[#7A6169]">
                    {category?.name || 'منتج مميز'}
                  </p>

                  {variants.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {variants.slice(0, 3).map((v) => {
                        const selected = activeVariant?.id === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() =>
                              setSelectedVariants((prev) => ({ ...prev, [product.id]: v.id }))
                            }
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                              selected
                                ? 'border-[#4A1525] bg-[#4A1525] text-white'
                                : 'border-[#D6C7BE] text-[#3B242B] hover:border-[#D97706]'
                            }`}
                          >
                            {formatVariantLabel(v) || 'خيار'}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="mt-auto pt-3.5">
                    {/* Prominent current price + strike-through "قبل الخصم" price matching 9999.png */}
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <span className="font-mono text-lg font-extrabold text-[#4A1525] tabular-nums">
                        {formatCurrency(pricing.finalPrice)}
                      </span>
                      {pricing.compareAtPrice && pricing.hasDiscount && (
                        <span className="inline-flex items-baseline gap-1 text-[11px] text-[#7A6169]">
                          <span>قبل الخصم:</span>
                          <span className="font-mono text-xs font-bold text-[#5C474E] line-through decoration-[#E11D48] decoration-2 tabular-nums">
                            {formatCurrency(pricing.compareAtPrice)}
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className={outOfStock ? 'font-bold text-[#E11D48]' : 'font-bold text-[#B45309]'}>
                          {outOfStock ? 'غير متوفر' : 'متوفر'}
                        </span>
                        {product.warranty && (
                          <span className="truncate rounded bg-[#D97706]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#B45309]">
                            {product.warranty}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onToggleCompare(product)}
                          aria-label="إضافة للمقارنة"
                          className={`flex h-7 w-7 items-center justify-center rounded-lg border transition cursor-pointer ${
                            isCompared
                              ? 'border-[#D97706] bg-[#D97706] text-white'
                              : 'border-[#D6C7BE] text-[#5C474E] hover:border-[#D97706] hover:text-[#B45309]'
                          }`}
                        >
                          <Scale className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenProduct(product)}
                          aria-label="عرض التفاصيل"
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#D6C7BE] text-[#5C474E] transition hover:border-[#4A1525] hover:text-[#4A1525] cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => openDirectBuy(product, activeVariant)}
                        className="flex items-center justify-center gap-1 rounded-xl bg-gradient-to-l from-[#D97706] to-[#FBBF24] px-2 py-2.5 text-xs font-extrabold text-[#1F1216] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <Zap className="h-3.5 w-3.5 shrink-0" />
                        <span>اشترِ الآن</span>
                      </button>

                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => onAddToCart(product, activeVariant)}
                        className="flex items-center justify-center gap-1 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-2 py-2.5 text-xs font-bold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                        <span>أضف للسلة</span>
                      </button>
                    </div>

                    {/* Bottom SKU & Rating row matching 9999.png */}
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#F0E9E4] pt-2.5 text-[11px] text-[#7A6169]">
                      <div className="flex items-center gap-1 shrink-0">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`h-3 w-3 ${
                                s <= Math.round(reviewsData.ratingAverage)
                                  ? 'fill-[#F59E0B] text-[#F59E0B]'
                                  : 'text-[#D6C7BE]'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="font-mono font-bold text-[#1F1216] tabular-nums">
                          {reviewsData.ratingAverage}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums">
                          ({reviewsData.reviewCount})
                        </span>
                      </div>

                      <span dir="ltr" className="truncate font-mono text-[10px] text-[#7A6169]">
                        SKU: {product.product_code || '—'}
                      </span>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Direct Single-Product Buy / Checkout Modal (bypasses cart drawer) */}
      {directBuyTarget && directSummary && (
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
                onClick={closeDirectBuy}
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
                    onClick={closeDirectBuy}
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
                      <select
                        value={directGovId}
                        onChange={(e) => setDirectGovId(e.target.value)}
                        className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm focus:border-[#D97706] focus:bg-white focus:outline-none"
                      >
                        <option value="">اختر المحافظة *</option>
                        {directGovs.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} — {formatCurrency(g.shipping_fee)}
                          </option>
                        ))}
                      </select>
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
                        <div className="flex-1 text-sm font-bold text-[#1F1216]">
                          <div className="flex items-center gap-2">
                            <Banknote className="h-4 w-4 text-[#4A1525]" />
                            <span>{codCfg.label}</span>
                          </div>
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
                          <div className="flex-1">
                            <div className="flex items-center gap-2 text-sm font-bold text-[#1F1216]">
                              <Smartphone className="h-4 w-4 text-[#D97706]" />
                              <span>{instapayCfg.label}</span>
                            </div>
                            {directPaymentMethod === 'instapay' && instapayCfg.account_number && (
                              <div className="mt-2 flex items-center justify-between rounded-lg border border-[#D6C7BE] bg-white p-2 text-xs">
                                <span dir="ltr" className="font-mono font-bold text-[#4A1525]">{instapayCfg.account_number}</span>
                                <button
                                  type="button"
                                  onClick={() => void handleDirectCopy(instapayCfg.account_number || '')}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B45309] cursor-pointer"
                                >
                                  {directCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  <span>نسخ</span>
                                </button>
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
                          <div className="flex-1">
                            <div className="flex items-center gap-2 text-sm font-bold text-[#1F1216]">
                              <Wallet className="h-4 w-4 text-[#EA580C]" />
                              <span>{vfCfg.label}</span>
                            </div>
                            {directPaymentMethod === 'vodafone_cash' && vfCfg.account_number && (
                              <div className="mt-2 flex items-center justify-between rounded-lg border border-[#D6C7BE] bg-white p-2 text-xs">
                                <span dir="ltr" className="font-mono font-bold text-[#4A1525]">{vfCfg.account_number}</span>
                                <button
                                  type="button"
                                  onClick={() => void handleDirectCopy(vfCfg.account_number || '')}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B45309] cursor-pointer"
                                >
                                  {directCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  <span>نسخ</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </label>
                    )}

                    {ekCfg.enabled && (
                      <label className={`block cursor-pointer rounded-xl border p-3 transition ${directPaymentMethod === 'easycash' ? 'border-[#4A1525] bg-[#FAF7F5]' : 'border-[#D6C7BE] hover:border-[#D97706]'}`}>
                        <div className="flex items-start gap-3">
                          <input
                            type="radio"
                            name="direct_payment_method"
                            checked={directPaymentMethod === 'easycash'}
                            onChange={() => setDirectPaymentMethod('easycash')}
                            className="mt-1 accent-[#4A1525]"
                          />
                          <div className="flex-1">
                            <div className="flex items-center gap-2 text-sm font-bold text-[#1F1216]">
                              <CreditCard className="h-4 w-4 text-[#6B1D34]" />
                              <span>{ekCfg.label}</span>
                            </div>
                            {directPaymentMethod === 'easycash' && (
                              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                                {DIRECT_EASYKASH_OPTIONS.filter(
                                  (opt) => ekCfg.enabled_options?.[opt.id] !== false
                                ).map((opt) => {
                                  const minAmt = opt.isInstallment
                                    ? getEffectiveInstallmentMinimum(settings, opt.id)
                                    : 0;
                                  const belowMin = opt.isInstallment && directSummary.total < minAmt;
                                  const active = directEasyKashOption === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      disabled={belowMin}
                                      onClick={() => setDirectEasyKashOption(opt.id)}
                                      className={`rounded-lg border p-2 text-right transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                                        active
                                          ? 'border-[#4A1525] bg-[#4A1525] text-white'
                                          : 'border-[#E7DED8] bg-white text-[#1F1216] hover:border-[#D97706]'
                                      }`}
                                    >
                                      <p className="text-[11px] font-bold">{opt.label}</p>
                                      <p className={`mt-0.5 text-[10px] ${active ? 'text-[#FAF7F5]' : 'text-[#5C474E]'}`}>
                                        {belowMin ? `الحد الأدنى ${formatCurrency(minAmt)}` : opt.sub}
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

            {!directSubmitted && (
              <div className="border-t border-[#D6C7BE] bg-white px-5 py-4 shadow-[0_-4px_12px_rgba(74,21,37,0.06)]">
                <div className="space-y-1 text-xs">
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
                    {directPaymentMethod === 'easycash'
                      ? 'المتابعة للدفع الآمن (إيزي كاش)'
                      : 'تأكيد الطلب وإرسال الفاتورة واتساب'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
