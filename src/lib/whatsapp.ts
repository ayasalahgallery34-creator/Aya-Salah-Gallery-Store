import type { Order, OrderItem, StoreSettings } from '../types';
import { BRAND_NAME, BRAND_WHATSAPP_INTL, BRAND_WHATSAPP_NUMBER, getPaymentMethodConfig } from './brand';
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
  _channel: string | null | undefined,
  settings: StoreSettings | null | undefined
): string {
  if (method === 'cod') return getPaymentMethodConfig(settings, 'cod').label;
  if (method === 'instapay') return getPaymentMethodConfig(settings, 'instapay').label;
  if (method === 'vodafone_cash') return getPaymentMethodConfig(settings, 'vodafone_cash').label;
  if (method === 'kashier') return getPaymentMethodConfig(settings, 'kashier').label;
  return method;
}

export function buildWhatsAppInvoiceMessage(
  order: Order,
  items: OrderItem[],
  settings: StoreSettings | null | undefined
): string {
  const storeName = settings?.store_name || BRAND_NAME;
  const shippingStopped = isStoreShippingStopped(settings);
  const round2 = (val: number) => Math.round(val * 100) / 100;
  const itemsSubtotal = round2(
    items.reduce((sum, item) => {
      const qty = Math.max(1, Math.round(Number(item.quantity || 1)));
      const unitPrice = Math.max(0, Number(item.unit_price || 0));
      const rawLine = item.line_total !== undefined && item.line_total !== null
        ? Number(item.line_total)
        : unitPrice * qty;
      return sum + (Number.isFinite(rawLine) ? Math.max(0, rawLine) : round2(unitPrice * qty));
    }, 0)
  );
  const rawSubtotal = itemsSubtotal > 0 ? itemsSubtotal : Math.max(0, Number(order.subtotal || 0));
  const discountTotal = Math.max(0, Number(order.discount_total || 0));
  const preDiscountSubtotal = round2(rawSubtotal + discountTotal);
  const promoDiscount = Math.max(0, Number(order.promo_discount_amount || 0));
  const subtotalAfterPromo = Math.max(0, round2(rawSubtotal - promoDiscount));
  const effectiveShipping = shippingStopped ? 0 : Math.max(0, Number(order.shipping_fee || 0));
  const effectiveTotal = Math.max(0, round2(subtotalAfterPromo + effectiveShipping));

  const lines: string[] = [];

  lines.push(`*فاتورة طلب جديدة — ${storeName}*`);
  if (settings?.address) lines.push(`العنوان: ${settings.address}`);
  lines.push(`واتساب المتجر: ${settings?.whatsapp_number?.trim() || BRAND_WHATSAPP_NUMBER}`);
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
  if (order.employee_code) {
    lines.push(
      `كود الموظف: ${order.employee_code}${order.staff_name ? ` (${order.staff_name})` : ''}`
    );
  }
  if (order.notes) lines.push(`ملاحظات: ${order.notes}`);
  lines.push('━━━━━━━━━━━━━━━━━━');
  lines.push('*المنتجات المطلوبة:*');

  items.forEach((item, idx) => {
    const resolvedCode = resolveDisplayProductCode(item);
    const codePart = resolvedCode ? ` [${resolvedCode}]` : '';
    const variantPart = item.variant_label ? ` (${item.variant_label})` : '';
    const qty = Math.max(1, Math.round(Number(item.quantity || 1)));
    const unitPrice = Math.max(0, Number(item.unit_price || 0));
    const rawLine = item.line_total !== undefined && item.line_total !== null
      ? Number(item.line_total)
      : unitPrice * qty;
    const lineTotal = Number.isFinite(rawLine) ? Math.max(0, rawLine) : round2(unitPrice * qty);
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
  if (order.promo_code && (order.promo_discount_amount ?? 0) > 0) {
    const pctPart =
      order.promo_percent && Number(order.promo_percent) > 0 ? ` (${order.promo_percent}%)` : '';
    lines.push(
      `كود الخصم: ${order.promo_code}${pctPart} = -${Math.round(Number(order.promo_discount_amount || 0))} ج.م`
    );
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
  } else if (order.payment_method === 'kashier') {
    const cfg = getPaymentMethodConfig(settings, 'kashier');
    const kashierNote = (cfg.customer_instructions || cfg.instructions || '').trim();
    if (kashierNote) lines.push(kashierNote);
  }

  return lines.join('\n');
}

export function normalizeWhatsAppDigits(raw: string | null | undefined): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  const stripped = digits.startsWith('00') ? digits.slice(2) : digits;
  if (
    stripped.startsWith('20') ||
    stripped.startsWith('01') ||
    stripped.startsWith('9661')
  ) {
    return BRAND_WHATSAPP_INTL;
  }
  if (stripped.startsWith('0')) {
    const sa = `966${stripped.slice(1)}`;
    return sa.startsWith('9661') ? BRAND_WHATSAPP_INTL : sa;
  }
  if (stripped.startsWith('966') && stripped.length < 11) {
    return BRAND_WHATSAPP_INTL;
  }
  return stripped;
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

export const ORDER_INVOICE_WHATSAPP_LOCAL = '01555089792';
export const ORDER_INVOICE_WHATSAPP_INTL = '201555089792';

export function buildWhatsAppUrl(phoneIntl: string | undefined, message: string): string {
  const normalized = normalizeWhatsAppDigits(phoneIntl) || BRAND_WHATSAPP_INTL;
  const encoded = encodeURIComponent(message);
  return `https://wa.me/${normalized}?text=${encoded}`;
}

export function buildOrderWhatsAppUrl(message: string): string {
  const encoded = encodeURIComponent(message);
  return `https://wa.me/${ORDER_INVOICE_WHATSAPP_INTL}?text=${encoded}`;
}
