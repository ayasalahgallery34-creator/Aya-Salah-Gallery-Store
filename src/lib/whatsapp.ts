import type { Order, OrderItem, StoreSettings } from '../types';
import { BRAND_NAME, BRAND_WHATSAPP_INTL, getPaymentMethodConfig } from './brand';
import { isStoreShippingStopped } from './pricing';
import { resolveDisplayProductCode } from './productCode';

export function formatCairoDateTime(iso?: string | null): string {
  const date = iso ? new Date(iso) : new Date();
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleString('ar-EG');
  }
}

export function getPaymentMethodLabel(
  method: string,
  channel: string | null | undefined,
  settings: StoreSettings | null | undefined
): string {
  if (method === 'cod') return getPaymentMethodConfig(settings, 'cod').label;
  if (method === 'instapay') return getPaymentMethodConfig(settings, 'instapay').label;
  if (method === 'vodafone_cash') return getPaymentMethodConfig(settings, 'vodafone_cash').label;
  if (method === 'easycash') {
    const channelMap: Record<string, string> = {
      card: 'بطاقة بنكية (إيزي كاش)',
      cards: 'بطاقات بنكية (إيزي كاش)',
      apple_pay: 'Apple Pay (إيزي كاش)',
      meeza: 'بطاقة ميزة (إيزي كاش)',
      mobile_wallets: 'محفظة إلكترونية (إيزي كاش)',
      fawry: 'فوري (إيزي كاش)',
      aman_cash: 'أمان كاش (إيزي كاش)',
      valu: 'تقسيط فاليو (إيزي كاش)',
      valu_direct: 'تقسيط فاليو (إيزي كاش)',
      souhoola: 'تقسيط سهولة (إيزي كاش)',
      aman_installments: 'تقسيط أمان (إيزي كاش)',
      klivvr: 'تقسيط كليفر (إيزي كاش)',
      tru: 'تقسيط ترو (إيزي كاش)',
      contact: 'تقسيط كونتكت (إيزي كاش)',
      nbe_12m: 'تقسيط البنك الأهلي ١٢ شهر (إيزي كاش)',
      nbe_18m: 'تقسيط البنك الأهلي ١٨ شهر (إيزي كاش)',
      unified: 'بوابة إيزي كاش',
    };
    return channelMap[channel || ''] || getPaymentMethodConfig(settings, 'easycash').label;
  }
  return method;
}

export function buildWhatsAppInvoiceMessage(
  order: Order,
  items: OrderItem[],
  settings: StoreSettings | null | undefined
): string {
  const storeName = settings?.store_name || BRAND_NAME;
  const shippingStopped = isStoreShippingStopped(settings);
  const rawSubtotal = Math.max(0, Number(order.subtotal || 0));
  const discountTotal = Math.max(0, Number(order.discount_total || 0));
  const preDiscountSubtotal = rawSubtotal + discountTotal;
  const effectiveShipping = shippingStopped ? 0 : Math.max(0, Number(order.shipping_fee || 0));
  const effectiveTotal = shippingStopped
    ? rawSubtotal
    : Math.max(0, Number(order.total_amount ?? rawSubtotal + effectiveShipping));

  const lines: string[] = [];

  lines.push(`*فاتورة طلب جديدة — ${storeName}*`);
  if (settings?.address) lines.push(`العنوان: ${settings.address}`);
  lines.push('━━━━━━━━━━━━━━━━━━');
  if (order.order_number) lines.push(`رقم الطلب: #${order.order_number}`);
  if (order.invoice_code) lines.push(`كود الفاتورة: ${order.invoice_code}`);
  if (!order.order_number && !order.invoice_code && order.id) {
    lines.push(`الرقم المرجعي للطلب: ${order.id}`);
  }
  lines.push(`التاريخ (بتوقيت القاهرة): ${formatCairoDateTime(order.created_at)}`);
  lines.push('━━━━━━━━━━━━━━━━━━');
  lines.push(`العميل: ${order.customer_name}`);
  lines.push(`الهاتف: ${order.customer_phone}`);
  if (order.customer_phone_2) lines.push(`هاتف إضافي: ${order.customer_phone_2}`);
  if (order.governorate_name) lines.push(`المحافظة: ${order.governorate_name}`);
  if (order.address) lines.push(`العنوان بالتفصيل: ${order.address}`);
  if (order.notes) lines.push(`ملاحظات: ${order.notes}`);
  lines.push('━━━━━━━━━━━━━━━━━━');
  lines.push('*المنتجات المطلوبة:*');

  items.forEach((item, idx) => {
    const resolvedCode = resolveDisplayProductCode(item);
    const codePart = resolvedCode ? ` [${resolvedCode}]` : '';
    const variantPart = item.variant_label ? ` (${item.variant_label})` : '';
    const qty = Math.max(1, Math.round(Number(item.quantity || 1)));
    const unitPrice = Math.max(0, Number(item.unit_price || 0));
    const lineTotal = Math.max(0, Number(item.line_total ?? unitPrice * qty));
    lines.push(`${idx + 1}. ${item.product_name}${variantPart}${codePart}`);
    const origPart =
      item.original_price && Number(item.original_price) > unitPrice
        ? ` (بدلاً من ${Math.round(Number(item.original_price))} ج.م)`
        : '';
    lines.push(
      `   الكمية: ${qty} × ${Math.round(unitPrice)} ج.م${origPart} = ${Math.round(lineTotal)} ج.م`
    );
  });

  lines.push('━━━━━━━━━━━━━━━━━━');
  if (discountTotal > 0) {
    lines.push(`الإجمالي قبل الخصم: ${Math.round(preDiscountSubtotal)} ج.م`);
    lines.push(`إجمالي الخصم: -${Math.round(discountTotal)} ج.م`);
    lines.push(`المجموع بعد الخصم: ${Math.round(rawSubtotal)} ج.م`);
  } else {
    lines.push(`المجموع الفرعي: ${Math.round(rawSubtotal)} ج.م`);
  }
  if (!shippingStopped) {
    lines.push(
      effectiveShipping > 0
        ? `الشحن: ${Math.round(effectiveShipping)} ج.م`
        : 'الشحن: مجاني'
    );
  }
  lines.push(`*الإجمالي النهائي: ${Math.round(effectiveTotal)} ج.م*`);
  lines.push('━━━━━━━━━━━━━━━━━━');

  const pmLabel = getPaymentMethodLabel(order.payment_method, order.payment_channel, settings);
  lines.push(`طريقة الدفع: ${pmLabel}`);

  if (order.payment_method === 'instapay' || order.payment_method === 'vodafone_cash') {
    const cfg = getPaymentMethodConfig(settings, order.payment_method);
    if (cfg.account_name) lines.push(`اسم الحساب: ${cfg.account_name}`);
    if (cfg.account_number) lines.push(`رقم التحويل: ${cfg.account_number}`);
    lines.push('يرجى إرسال صورة إيصال التحويل لتأكيد الطلب.');
  } else if (order.payment_method === 'easycash') {
    const statusAr =
      order.payment_status === 'paid'
        ? 'تم الدفع بنجاح'
        : order.payment_status === 'failed'
        ? 'فشل / ملغي'
        : 'قيد الانتظار';
    lines.push(`حالة الدفع: ${statusAr}`);
    if (order.payment_reference) lines.push(`الرقم المرجعي: ${order.payment_reference}`);
  }

  return lines.join('\n');
}

export function normalizeWhatsAppDigits(raw: string | null | undefined): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('20')) return digits;
  if (digits.startsWith('0')) return `2${digits}`;
  return digits;
}

export function resolveStoreWhatsAppNumber(
  settings: Partial<Pick<StoreSettings, 'whatsapp_intl' | 'whatsapp_number'>> | null | undefined
): string {
  const fromIntl = normalizeWhatsAppDigits(settings?.whatsapp_intl);
  if (fromIntl) return fromIntl;
  const fromLocal = normalizeWhatsAppDigits(settings?.whatsapp_number);
  if (fromLocal) return fromLocal;
  return BRAND_WHATSAPP_INTL;
}

export function buildWhatsAppUrl(phoneIntl: string | undefined, message: string): string {
  const normalized = normalizeWhatsAppDigits(phoneIntl) || BRAND_WHATSAPP_INTL;
  const encoded = encodeURIComponent(message);
  return `https://wa.me/${normalized}?text=${encoded}`;
}
