import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Printer,
  ShoppingBag,
  Tag,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react';
import type { Expense, Order, StoreSettings } from '../../types';
import { formatCurrency } from '../../lib/pricing';
import { BRAND_NAME } from '../../lib/brand';
import {
  PRINT_PRESET_OPTIONS,
  resolvePrintPageConfig,
  triggerChromePrint,
  type PrintOrientation,
  type PrintPaperPreset,
} from '../../lib/print';

interface FinancialReportsTabProps {
  orders: Order[];
  expenses: Expense[];
  settings: StoreSettings;
}

type RangePreset = 'today' | 'month' | 'year' | 'custom';
type OrderScopeMode = 'delivered' | 'non_cancelled';

const IN_FLIGHT_STATUSES = new Set(['new', 'preparing', 'shipped']);

const CAIRO_TZ = 'Africa/Cairo';
const CAIRO_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function toCairoDateKey(input: Date | string): string {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const ms = Date.parse(trimmed);
    if (Number.isNaN(ms)) return '';
    return CAIRO_DATE_FORMATTER.format(new Date(ms));
  }
  return CAIRO_DATE_FORMATTER.format(input);
}

function summarizeOrders(list: Order[]) {
  let grossSales = 0;
  let discounts = 0;
  let netSales = 0;
  let shipping = 0;
  let costTotal = 0;
  let missingCostItems = 0;
  let ordersMissingItems = 0;
  let uncostedRevenue = 0;
  let itemMismatchCount = 0;
  const sizeMap: Record<string, number> = {};

  for (const o of list) {
    const orderShipping = Math.max(0, Number(o.shipping_fee || 0));
    const orderDiscount = Math.max(0, Number(o.discount_total || 0));
    const orderNetSales = Math.max(
      0,
      Number(o.total_amount || 0) - orderShipping
    );
    const orderGrossSales = orderNetSales + orderDiscount;

    shipping += orderShipping;
    discounts += orderDiscount;
    netSales += orderNetSales;
    grossSales += orderGrossSales;

    const items = o.items || [];
    if (items.length === 0) {
      ordersMissingItems += 1;
      uncostedRevenue += orderNetSales;
      continue;
    }

    let itemsSum = 0;
    for (const item of items) {
      const qty = Math.max(0, Number(item.quantity || 0));
      const unitPrice = Math.max(0, Number(item.unit_price || 0));
      const lineTotalRaw = Number(item.line_total);
      const lineAmount =
        Number.isFinite(lineTotalRaw) && lineTotalRaw >= 0 ? lineTotalRaw : unitPrice * qty;
      itemsSum += lineAmount;

      const rawCost = item.cost_unit_price;
      const numericCost = Number(rawCost);
      if (rawCost === null || rawCost === undefined || !Number.isFinite(numericCost) || numericCost <= 0) {
        if (qty > 0) {
          missingCostItems += 1;
          uncostedRevenue += lineAmount;
        }
      } else {
        costTotal += numericCost * qty;
      }
      if (item.variant_label) {
        const k = `${item.product_name} (${item.variant_label})`;
        sizeMap[k] = (sizeMap[k] || 0) + qty;
      }
    }

    if (Math.abs(itemsSum - orderNetSales) > 1 && Math.abs(itemsSum - orderDiscount - orderNetSales) > 1) {
      itemMismatchCount += 1;
    }
  }

  return {
    count: list.length,
    grossSales,
    discounts,
    netSales,
    shipping,
    costTotal,
    grossProfit: netSales - costTotal,
    missingCostItems,
    ordersMissingItems,
    uncostedRevenue,
    itemMismatchCount,
    sizeEntries: Object.entries(sizeMap).sort((a, b) => b[1] - a[1]),
  };
}

export const FinancialReportsTab: React.FC<FinancialReportsTabProps> = ({
  orders,
  expenses,
  settings,
}) => {
  const todayStr = useMemo(() => toCairoDateKey(new Date()), []);
  const monthStartStr = useMemo(() => {
    const [y, m] = toCairoDateKey(new Date()).split('-');
    return `${y}-${m}-01`;
  }, []);

  const [range, setRange] = useState<RangePreset>('month');
  const [orderScope, setOrderScope] = useState<OrderScopeMode>('delivered');
  const [fromDate, setFromDate] = useState(monthStartStr);
  const [toDate, setToDate] = useState(todayStr);
  const [paperPreset, setPaperPreset] = useState<PrintPaperPreset>('a4');
  const [customWidthMm, setCustomWidthMm] = useState(80);
  const [customHeightMm, setCustomHeightMm] = useState(0);
  const [orientation, setOrientation] = useState<PrintOrientation>('portrait');
  const [includeSizesSummary, setIncludeSizesSummary] = useState(true);

  const bounds = useMemo(() => {
    const [yStr, mStr] = todayStr.split('-');
    const yearNum = Number(yStr);
    const monthNum = Number(mStr);
    if (range === 'today') {
      return {
        startKey: todayStr,
        endKey: todayStr,
        label: `تقرير اليوم (${todayStr} · بتوقيت القاهرة)`,
      };
    }
    if (range === 'month') {
      const lastDay = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
      const startKey = `${yStr}-${mStr}-01`;
      const endKey = `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`;
      return {
        startKey,
        endKey,
        label: `تقرير الشهر الحالي (${yStr}-${mStr} · بتوقيت القاهرة)`,
      };
    }
    if (range === 'year') {
      return {
        startKey: `${yStr}-01-01`,
        endKey: `${yStr}-12-31`,
        label: `تقرير السنة (${yStr} · بتوقيت القاهرة)`,
      };
    }
    const cleanFrom = /^\d{4}-\d{2}-\d{2}$/.test(fromDate) ? fromDate : '0000-01-01';
    const cleanTo = /^\d{4}-\d{2}-\d{2}$/.test(toDate) ? toDate : '9999-12-31';
    const startKey = cleanFrom <= cleanTo ? cleanFrom : cleanTo;
    const endKey = cleanFrom <= cleanTo ? cleanTo : cleanFrom;
    return {
      startKey,
      endKey,
      label: `من ${startKey} إلى ${endKey} (بتوقيت القاهرة)`,
    };
  }, [range, fromDate, toDate, todayStr]);

  const stats = useMemo(() => {
    const inRangeOrders = orders.filter((o) => {
      const key = toCairoDateKey(o.created_at);
      return Boolean(key) && key >= bounds.startKey && key <= bounds.endKey;
    });

    const cancelledOrders = inRangeOrders.filter((o) => o.status === 'cancelled');
    const inRangeNonCancelled = inRangeOrders.filter((o) => o.status !== 'cancelled');

    const realizedOrders = inRangeNonCancelled.filter((o) => o.status === 'delivered');
    const inFlightOrders = inRangeNonCancelled.filter((o) => IN_FLIGHT_STATUSES.has(o.status));

    const activeOrders = orderScope === 'delivered' ? realizedOrders : inRangeNonCancelled;
    const activeSummary = summarizeOrders(activeOrders);
    const realizedSummary = summarizeOrders(realizedOrders);
    const inFlightSummary = summarizeOrders(inFlightOrders);
    const cancelledSummary = summarizeOrders(cancelledOrders);

    const filteredExpenses = expenses.filter((e) => {
      const key = toCairoDateKey(e.expense_date);
      return Boolean(key) && key >= bounds.startKey && key <= bounds.endKey;
    });

    const expensesTotal = filteredExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const grossProfit = activeSummary.netSales - activeSummary.costTotal;
    const netProfit = grossProfit - expensesTotal;

    return {
      ordersCount: activeSummary.count,
      grossSales: activeSummary.grossSales,
      discounts: activeSummary.discounts,
      sales: activeSummary.netSales,
      shipping: activeSummary.shipping,
      costTotal: activeSummary.costTotal,
      grossProfit,
      missingCostItems: activeSummary.missingCostItems,
      ordersMissingItems: activeSummary.ordersMissingItems,
      uncostedRevenue: activeSummary.uncostedRevenue,
      itemMismatchCount: activeSummary.itemMismatchCount,
      expensesTotal,
      netProfit,
      sizeEntries: activeSummary.sizeEntries,
      realized: realizedSummary,
      inFlight: inFlightSummary,
      cancelled: cancelledSummary,
    };
  }, [orders, expenses, bounds, orderScope]);

  const pageConfig = useMemo(
    () => resolvePrintPageConfig(paperPreset, customWidthMm, customHeightMm, orientation),
    [paperPreset, customWidthMm, customHeightMm, orientation]
  );

  const canChooseOrientation =
    paperPreset === 'a5' ||
    paperPreset === 'a4' ||
    (paperPreset === 'custom' && customHeightMm > 0);

  const scopeLabel =
    orderScope === 'delivered'
      ? 'الطلبات المسلّمة (مبيعات محققة)'
      : 'كل الطلبات غير الملغاة (شاملة قيد التنفيذ)';

  return (
    <div className="min-w-0 space-y-5">
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-[#E7DED8] bg-white p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['today', 'اليوم'],
                ['month', 'هذا الشهر'],
                ['year', 'هذا العام'],
                ['custom', 'فترة مخصصة'],
              ] as [RangePreset, string][]
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRange(k)}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  range === k
                    ? 'bg-[#4A1525] text-white'
                    : 'bg-[#FAF7F5] text-[#4A1525] hover:border-[#D97706]'
                }`}
              >
                {lbl}
              </button>
            ))}
            {range === 'custom' && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="min-h-[36px] rounded-lg border border-[#E7DED8] px-2 py-1 text-xs"
                />
                <span className="text-xs text-[#5C474E]">إلى</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="min-h-[36px] rounded-lg border border-[#E7DED8] px-2 py-1 text-xs"
                />
              </div>
            )}
          </div>

          {/* Realized vs In-flight scope filter */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-1">
            <button
              type="button"
              onClick={() => setOrderScope('delivered')}
              className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                orderScope === 'delivered'
                  ? 'bg-[#4A1525] text-white shadow-xs'
                  : 'text-[#5C474E] hover:text-[#4A1525]'
              }`}
            >
              محققة (مسلّمة فقط: {stats.realized.count})
            </button>
            <button
              type="button"
              onClick={() => setOrderScope('non_cancelled')}
              className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                orderScope === 'non_cancelled'
                  ? 'bg-[#D97706] text-white shadow-xs'
                  : 'text-[#5C474E] hover:text-[#4A1525]'
              }`}
            >
              الكل غير الملغى ({stats.realized.count + stats.inFlight.count})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#F0E9E4] pt-3">
          <select
            aria-label="مقاس ورق الطباعة"
            value={paperPreset}
            onChange={(e) => setPaperPreset(e.target.value as PrintPaperPreset)}
            className="min-h-[36px] rounded-lg border border-[#E7DED8] bg-[#FAF7F5] px-2.5 py-1.5 text-xs font-semibold"
          >
            {PRINT_PRESET_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {paperPreset === 'custom' && (
            <>
              <label className="flex items-center gap-1 text-[11px] font-semibold text-[#5C474E]">
                <span>العرض (mm)</span>
                <input
                  type="number"
                  min={40}
                  max={350}
                  value={customWidthMm}
                  onChange={(e) => setCustomWidthMm(Number(e.target.value) || 80)}
                  className="w-16 rounded-lg border border-[#E7DED8] px-2 py-1.5 text-xs font-mono"
                />
              </label>
              <label
                className="flex items-center gap-1 text-[11px] font-semibold text-[#5C474E]"
                title="0 = رول حراري متصل بارتفاع تلقائي"
              >
                <span>الطول (mm)</span>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={customHeightMm}
                  onChange={(e) => setCustomHeightMm(Math.max(0, Number(e.target.value) || 0))}
                  placeholder="0"
                  className="w-16 rounded-lg border border-[#E7DED8] px-2 py-1.5 text-xs font-mono"
                />
              </label>
            </>
          )}

          {canChooseOrientation && (
            <select
              aria-label="اتجاه الطباعة"
              value={orientation}
              onChange={(e) => setOrientation(e.target.value as PrintOrientation)}
              className="min-h-[36px] rounded-lg border border-[#E7DED8] bg-[#FAF7F5] px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value="portrait">طولي (Portrait)</option>
              <option value="landscape">عرضي (Landscape)</option>
            </select>
          )}

          <label className="flex items-center gap-1.5 text-xs text-[#5C474E]">
            <input
              type="checkbox"
              checked={includeSizesSummary}
              onChange={(e) => setIncludeSizesSummary(e.target.checked)}
              className="accent-[#4A1525]"
            />
            <span>ملخص المقاسات</span>
          </label>
          <button
            type="button"
            onClick={() => triggerChromePrint(pageConfig, '#financial-report-print-area')}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-4 py-2 text-xs font-bold text-white cursor-pointer hover:brightness-110 sm:mr-auto"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>طباعة التقرير</span>
          </button>
        </div>

        <p className="w-full text-[11px] text-[#5C474E]">
          مقاس الطباعة الفعّال:{' '}
          <strong className="font-mono text-[#4A1525]">
            {pageConfig.widthMm}mm × {pageConfig.heightMm > 0 ? `${pageConfig.heightMm}mm` : 'تلقائي (رول حراري)'}
          </strong>
          {!pageConfig.isThermalRoll && (
            <span> · {pageConfig.orientation === 'landscape' ? 'عرضي' : 'طولي'}</span>
          )}
          {paperPreset === 'custom' && ' · اترك الطول 0 للرول الحراري المتصل.'}
        </p>
      </div>

      {/* Warning when cost_unit_price, items, or line sums need attention */}
      {(stats.missingCostItems > 0 || stats.ordersMissingItems > 0 || stats.itemMismatchCount > 0) && (
        <div
          role="alert"
          className="no-print flex items-start gap-2.5 rounded-2xl border border-[#F59E0B]/60 bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
          <div className="space-y-0.5">
            <p className="font-bold">تنبيه دقة حساب الأرباح</p>
            <p className="leading-relaxed">
              {stats.missingCostItems > 0 && (
                <span>
                  يوجد <strong className="font-mono tabular-nums">{stats.missingCostItems}</strong> بند بدون سعر تكلفة مسجّل (<code className="font-mono">cost_unit_price</code>).
                </span>
              )}
              {stats.missingCostItems > 0 && stats.ordersMissingItems > 0 && ' '}
              {stats.ordersMissingItems > 0 && (
                <span>
                  ويوجد <strong className="font-mono tabular-nums">{stats.ordersMissingItems}</strong> طلب بدون تفاصيل أصناف محمّلة.
                </span>
              )}
              {stats.uncostedRevenue > 0 && (
                <span>
                  {' '}إجمالي الإيراد غير محسوب التكلفة: <strong className="font-mono tabular-nums">{formatCurrency(stats.uncostedRevenue)}</strong> (قد يبدو صافي الربح أعلى من الفعلي).
                </span>
              )}
              {stats.itemMismatchCount > 0 && (
                <span>
                  {' '}ملاحظة مراجعة: <strong className="font-mono tabular-nums">{stats.itemMismatchCount}</strong> طلب يختلف فيه مجموع الأصناف عن صافي الطلب بأكثر من 1 ج.م.
                </span>
              )}
            </p>
          </div>
        </div>
      )}

      {/* Realized vs In-flight vs Cancelled reconciliation banner */}
      <div className="no-print grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#D6C7BE] bg-white px-4 py-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#4A1525]">طلبات محققة (تم التسليم)</span>
            <span className="font-mono font-extrabold text-[#4A1525] tabular-nums">
              {stats.realized.count} طلب
            </span>
          </div>
          <p className="mt-1 font-mono text-sm font-extrabold text-[#1F1216] tabular-nums">
            {formatCurrency(stats.realized.netSales)}
          </p>
        </div>
        <div className="rounded-xl border border-[#FDBA74] bg-[#FFF7ED] px-4 py-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#9A3412]">
              قيد التنفيذ (جديد / تجهيز / شحن)
            </span>
            <span className="font-mono font-extrabold text-[#9A3412] tabular-nums">
              {stats.inFlight.count} طلب
            </span>
          </div>
          <p className="mt-1 font-mono text-sm font-extrabold text-[#9A3412] tabular-nums">
            {formatCurrency(stats.inFlight.netSales)}
          </p>
        </div>
        <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#BE123C]">
              طلبات ملغاة (مستبعدة من الربح)
            </span>
            <span className="font-mono font-extrabold text-[#BE123C] tabular-nums">
              {stats.cancelled.count} طلب
            </span>
          </div>
          <p className="mt-1 font-mono text-sm font-extrabold text-[#BE123C] tabular-nums">
            {formatCurrency(stats.cancelled.netSales)}
          </p>
        </div>
      </div>

      {/* KPI cards */}
      <div className="no-print grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#5C474E]">
            <span>إجمالي المبيعات (قبل الخصم)</span>
            <ShoppingBag className="h-4 w-4 text-[#4A1525]" />
          </div>
          <p className="mt-2 font-mono text-lg font-extrabold text-[#1F1216] tabular-nums">
            {formatCurrency(stats.grossSales)}
          </p>
          <p className="mt-1 text-[11px] text-[#5C474E] tabular-nums">
            {stats.ordersCount} طلب ضمن الفلتر
          </p>
        </div>

        <div className="rounded-2xl border border-[#FDBA74] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#5C474E]">
            <span>الخصومات</span>
            <Tag className="h-4 w-4 text-[#EA580C]" />
          </div>
          <p className="mt-2 font-mono text-lg font-extrabold text-[#EA580C] tabular-nums">
            {stats.discounts > 0 ? `-${formatCurrency(stats.discounts)}` : formatCurrency(0)}
          </p>
          <p className="mt-1 text-[11px] text-[#5C474E] tabular-nums">
            الصافي: {formatCurrency(stats.sales)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#5C474E]">
            <span>تكلفة البضاعة المباعة</span>
            <Wallet className="h-4 w-4 text-[#B45309]" />
          </div>
          <p className="mt-2 font-mono text-lg font-extrabold text-[#1F1216] tabular-nums">
            {formatCurrency(stats.costTotal)}
          </p>
          <p className="mt-1 text-[11px] text-[#5C474E] tabular-nums">
            مجمل الربح: {formatCurrency(stats.grossProfit)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#5C474E]">
            <span>المصروفات التشغيلية</span>
            <Wallet className="h-4 w-4 text-[#EA580C]" />
          </div>
          <p className="mt-2 font-mono text-lg font-extrabold text-[#1F1216] tabular-nums">
            {formatCurrency(stats.expensesTotal)}
          </p>
          <p className="mt-1 text-[11px] text-[#5C474E]">
            عن كامل الفترة المختارة
          </p>
        </div>

        <div className="rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#5C474E]">
            <span>إجمالي الشحن (منفصل)</span>
            <Truck className="h-4 w-4 text-[#D97706]" />
          </div>
          <p className="mt-2 font-mono text-lg font-extrabold text-[#1F1216] tabular-nums">
            {formatCurrency(stats.shipping)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#350D19] bg-gradient-to-l from-[#350D19] to-[#4A1525] p-4 text-white shadow-sm">
          <div className="flex items-center justify-between text-xs text-white/90">
            <span>صافي الربح</span>
            <TrendingUp className="h-4 w-4 text-[#FBBF24]" />
          </div>
          <p className="mt-2 font-mono text-lg font-extrabold tabular-nums">
            {formatCurrency(stats.netProfit)}
          </p>
          <p className="mt-1 text-[11px] text-white/80">
            مجمل الربح − المصروفات
          </p>
        </div>
      </div>

      {/* Dedicated Printable Area */}
      <div
        id="financial-report-print-area"
        className="print-area mx-auto w-full rounded-2xl border border-[#E7DED8] bg-white p-4 text-[#1F1216] sm:p-6"
        style={{ maxWidth: `${pageConfig.widthMm}mm` }}
      >
        <div className="border-b border-[#E7DED8] pb-3 text-center">
          <h3 className="font-display text-lg font-extrabold text-[#4A1525]">
            {settings.store_name || BRAND_NAME}
          </h3>
          <p className="text-xs text-[#5C474E]">{bounds.label}</p>
          <p className="mt-0.5 text-[11px] font-semibold text-[#7A6169]">{scopeLabel}</p>
        </div>

        <dl className="mt-4 divide-y divide-[#F0E9E4] text-xs">
          <div className="print-break-avoid flex justify-between gap-2 py-2">
            <dt>عدد الطلبات ضمن التقرير</dt>
            <dd className="font-mono font-bold tabular-nums">{stats.ordersCount}</dd>
          </div>
          <div className="print-break-avoid flex justify-between gap-2 py-2 text-[#5C474E]">
            <dt>الطلبات المسلّمة (محققة)</dt>
            <dd className="font-mono tabular-nums">
              {stats.realized.count} ({formatCurrency(stats.realized.netSales)})
            </dd>
          </div>
          <div className="print-break-avoid flex justify-between gap-2 py-2 text-[#9A3412]">
            <dt>قيد التنفيذ (جديد/تجهيز/شحن)</dt>
            <dd className="font-mono tabular-nums">
              {stats.inFlight.count} ({formatCurrency(stats.inFlight.netSales)})
            </dd>
          </div>
          <div className="print-break-avoid flex justify-between gap-2 py-2 text-[#BE123C]">
            <dt>طلبات ملغاة (مستبعدة من الربح)</dt>
            <dd className="font-mono tabular-nums">
              {stats.cancelled.count} ({formatCurrency(stats.cancelled.netSales)})
            </dd>
          </div>
          <div className="print-break-avoid flex justify-between gap-2 py-2">
            <dt>إجمالي المبيعات (قبل الخصم)</dt>
            <dd className="font-mono font-bold tabular-nums">{formatCurrency(stats.grossSales)}</dd>
          </div>
          <div className="print-break-avoid flex justify-between gap-2 py-2 text-[#B45309]">
            <dt>إجمالي الخصومات</dt>
            <dd className="font-mono font-bold tabular-nums">
              {stats.discounts > 0 ? `-${formatCurrency(stats.discounts)}` : formatCurrency(0)}
            </dd>
          </div>
          <div className="print-break-avoid flex justify-between gap-2 py-2">
            <dt>صافي المبيعات (بدون شحن)</dt>
            <dd className="font-mono font-bold tabular-nums">{formatCurrency(stats.sales)}</dd>
          </div>
          <div className="print-break-avoid flex justify-between gap-2 py-2">
            <dt>تكلفة البضاعة المباعة</dt>
            <dd className="font-mono font-bold tabular-nums">{formatCurrency(stats.costTotal)}</dd>
          </div>
          <div className="print-break-avoid flex justify-between gap-2 py-2 font-bold text-[#350D19]">
            <dt>مجمل الربح (المبيعات − التكلفة)</dt>
            <dd className="font-mono tabular-nums">{formatCurrency(stats.grossProfit)}</dd>
          </div>
          <div className="print-break-avoid flex justify-between gap-2 py-2">
            <dt>المصروفات التشغيلية (عن كامل الفترة)</dt>
            <dd className="font-mono font-bold tabular-nums">{formatCurrency(stats.expensesTotal)}</dd>
          </div>
          <div className="print-break-avoid flex justify-between gap-2 py-2 text-sm font-extrabold text-[#4A1525]">
            <dt>صافي الربح (مجمل الربح − المصروفات)</dt>
            <dd className="font-mono tabular-nums">{formatCurrency(stats.netProfit)}</dd>
          </div>
          <div className="print-break-avoid flex justify-between gap-2 py-2 text-[#5C474E]">
            <dt>إجمالي الشحن (محصّل منفصل)</dt>
            <dd className="font-mono tabular-nums">{formatCurrency(stats.shipping)}</dd>
          </div>
        </dl>

        {(stats.missingCostItems > 0 || stats.ordersMissingItems > 0 || stats.itemMismatchCount > 0) && (
          <p className="print-break-avoid mt-3 rounded-lg border border-[#F59E0B]/50 bg-[#FFFBEB] p-2 text-[10px] font-semibold text-[#92400E]">
            تنبيه: {stats.missingCostItems} بند بدون تكلفة (cost_unit_price) و
            {stats.ordersMissingItems} طلب بدون أصناف محمّلة
            {stats.uncostedRevenue > 0 ? ` — إيراد غير محسوب التكلفة: ${formatCurrency(stats.uncostedRevenue)}` : ''}
            {stats.itemMismatchCount > 0 ? ` — ${stats.itemMismatchCount} طلب به فرق مجموع أصناف > 1 ج.م` : ''}.
          </p>
        )}

        {includeSizesSummary && stats.sizeEntries.length > 0 && (
          <div className="mt-5 border-t border-[#E7DED8] pt-3">
            <h4 className="mb-2 font-display text-xs font-bold">ملخص المقاسات والأصناف المباعة</h4>
            <ul className="space-y-1 text-[11px]">
              {stats.sizeEntries.map(([label, qty]) => (
                <li key={label} className="print-break-avoid flex justify-between gap-2">
                  <span className="min-w-0 truncate">{label}</span>
                  <span className="shrink-0 font-mono font-bold tabular-nums">×{qty}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};
