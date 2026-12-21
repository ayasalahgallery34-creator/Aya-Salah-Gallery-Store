import React, { useMemo, useState } from 'react';
import { Printer, TrendingUp, Wallet, ShoppingBag, Truck } from 'lucide-react';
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

export const FinancialReportsTab: React.FC<FinancialReportsTabProps> = ({
  orders,
  expenses,
  settings,
}) => {
  const todayStr = new Date().toISOString().slice(0, 10);
  const [range, setRange] = useState<RangePreset>('month');
  const [fromDate, setFromDate] = useState(todayStr.slice(0, 8) + '01');
  const [toDate, setToDate] = useState(todayStr);
  const [paperPreset, setPaperPreset] = useState<PrintPaperPreset>('a4');
  const [customWidthMm, setCustomWidthMm] = useState(80);
  const [customHeightMm, setCustomHeightMm] = useState(0);
  const [orientation, setOrientation] = useState<PrintOrientation>('portrait');
  const [includeSizesSummary, setIncludeSizesSummary] = useState(true);

  const bounds = useMemo(() => {
    const now = new Date();
    if (range === 'today') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      return { start, end: start + 86400000 - 1, label: `تقرير اليوم (${todayStr})` };
    }
    if (range === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime();
      return { start, end, label: `تقرير الشهر الحالي` };
    }
    if (range === 'year') {
      const start = new Date(now.getFullYear(), 0, 1).getTime();
      const end = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999).getTime();
      return { start, end, label: `تقرير السنة (${now.getFullYear()})` };
    }
    const start = Date.parse(`${fromDate}T00:00:00`);
    const end = Date.parse(`${toDate}T23:59:59`);
    return { start, end, label: `من ${fromDate} إلى ${toDate}` };
  }, [range, fromDate, toDate, todayStr]);

  const stats = useMemo(() => {
    const validOrders = orders.filter((o) => {
      if (o.status === 'cancelled') return false;
      const ms = Date.parse(o.created_at);
      return !Number.isNaN(ms) && ms >= bounds.start && ms <= bounds.end;
    });

    const filteredExpenses = expenses.filter((e) => {
      const ms = Date.parse(`${e.expense_date}T12:00:00`);
      return !Number.isNaN(ms) && ms >= bounds.start && ms <= bounds.end;
    });

    let sales = 0;
    let shipping = 0;
    let costTotal = 0;
    const sizeMap: Record<string, number> = {};

    for (const o of validOrders) {
      shipping += Number(o.shipping_fee || 0);
      sales += Math.max(0, Number(o.total_amount || 0) - Number(o.shipping_fee || 0));
      for (const item of o.items || []) {
        costTotal += Number(item.cost_unit_price || 0) * Number(item.quantity || 0);
        if (item.variant_label) {
          const k = `${item.product_name} (${item.variant_label})`;
          sizeMap[k] = (sizeMap[k] || 0) + Number(item.quantity || 0);
        }
      }
    }

    const expensesTotal = filteredExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const netProfit = sales - costTotal - expensesTotal;

    return {
      ordersCount: validOrders.length,
      sales,
      shipping,
      costTotal,
      expensesTotal,
      netProfit,
      sizeEntries: Object.entries(sizeMap).sort((a, b) => b[1] - a[1]),
    };
  }, [orders, expenses, bounds]);

  const pageConfig = useMemo(
    () => resolvePrintPageConfig(paperPreset, customWidthMm, customHeightMm, orientation),
    [paperPreset, customWidthMm, customHeightMm, orientation]
  );

  const canChooseOrientation =
    paperPreset === 'a5' ||
    paperPreset === 'a4' ||
    (paperPreset === 'custom' && customHeightMm > 0);

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-[#E7DED8] bg-white p-4">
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
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                range === k ? 'bg-[#4A1525] text-white' : 'bg-[#FAF7F5] text-[#4A1525] hover:border-[#D97706]'
              }`}
            >
              {lbl}
            </button>
          ))}
          {range === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-lg border border-[#E7DED8] px-2 py-1 text-xs"
              />
              <span className="text-xs">إلى</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-lg border border-[#E7DED8] px-2 py-1 text-xs"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="مقاس ورق الطباعة"
            value={paperPreset}
            onChange={(e) => setPaperPreset(e.target.value as PrintPaperPreset)}
            className="rounded-lg border border-[#E7DED8] bg-[#FAF7F5] px-2.5 py-1.5 text-xs font-semibold"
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
              className="rounded-lg border border-[#E7DED8] bg-[#FAF7F5] px-2.5 py-1.5 text-xs font-semibold"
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
            onClick={() => triggerChromePrint(pageConfig)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-4 py-2 text-xs font-bold text-white cursor-pointer hover:brightness-110"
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

      <div className="no-print grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#5C474E]">
            <span>صافي المبيعات (دون الشحن)</span>
            <ShoppingBag className="h-4 w-4 text-[#4A1525]" />
          </div>
          <p className="mt-2 font-mono text-xl font-extrabold text-[#1F1216] tabular-nums">
            {formatCurrency(stats.sales)}
          </p>
          <p className="mt-1 text-[11px] text-[#5C474E] tabular-nums">
            {stats.ordersCount} طلب فعّال
          </p>
        </div>

        <div className="rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#5C474E]">
            <span>إجمالي الشحن (منفصل)</span>
            <Truck className="h-4 w-4 text-[#D97706]" />
          </div>
          <p className="mt-2 font-mono text-xl font-extrabold text-[#1F1216] tabular-nums">
            {formatCurrency(stats.shipping)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-[#5C474E]">
            <span>التكلفة والمصروفات</span>
            <Wallet className="h-4 w-4 text-[#EA580C]" />
          </div>
          <p className="mt-2 font-mono text-xl font-extrabold text-[#1F1216] tabular-nums">
            {formatCurrency(stats.costTotal + stats.expensesTotal)}
          </p>
          <p className="mt-1 text-[11px] text-[#5C474E] tabular-nums">
            تكلفة {formatCurrency(stats.costTotal)} · مصروفات {formatCurrency(stats.expensesTotal)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#350D19] bg-gradient-to-l from-[#350D19] to-[#4A1525] p-4 text-white shadow-sm">
          <div className="flex items-center justify-between text-xs text-white/90">
            <span>صافي الربح</span>
            <TrendingUp className="h-4 w-4 text-[#FBBF24]" />
          </div>
          <p className="mt-2 font-mono text-xl font-extrabold tabular-nums">
            {formatCurrency(stats.netProfit)}
          </p>
        </div>
      </div>

      <div
        className="print-area mx-auto rounded-2xl border border-[#E7DED8] bg-white p-6 text-[#1F1216]"
        style={{ maxWidth: `${pageConfig.widthMm}mm` }}
      >
        <div className="border-b border-[#E7DED8] pb-3 text-center">
          <h3 className="font-display text-lg font-extrabold text-[#4A1525]">
            {settings.store_name || BRAND_NAME}
          </h3>
          <p className="text-xs text-[#5C474E]">{bounds.label}</p>
        </div>

        <dl className="mt-4 divide-y divide-[#F0E9E4] text-xs">
          <div className="print-break-avoid flex justify-between py-2">
            <dt>عدد الطلبات غير الملغاة</dt>
            <dd className="font-mono font-bold tabular-nums">{stats.ordersCount}</dd>
          </div>
          <div className="print-break-avoid flex justify-between py-2">
            <dt>إجمالي المبيعات (بدون شحن)</dt>
            <dd className="font-mono font-bold tabular-nums">{formatCurrency(stats.sales)}</dd>
          </div>
          <div className="print-break-avoid flex justify-between py-2">
            <dt>تكلفة البضاعة المباعة</dt>
            <dd className="font-mono font-bold tabular-nums">{formatCurrency(stats.costTotal)}</dd>
          </div>
          <div className="print-break-avoid flex justify-between py-2">
            <dt>المصروفات التشغيلية</dt>
            <dd className="font-mono font-bold tabular-nums">{formatCurrency(stats.expensesTotal)}</dd>
          </div>
          <div className="print-break-avoid flex justify-between py-2 text-sm font-extrabold text-[#4A1525]">
            <dt>صافي الربح</dt>
            <dd className="font-mono tabular-nums">{formatCurrency(stats.netProfit)}</dd>
          </div>
          <div className="print-break-avoid flex justify-between py-2 text-[#5C474E]">
            <dt>إجمالي الشحن (محصّل منفصل)</dt>
            <dd className="font-mono tabular-nums">{formatCurrency(stats.shipping)}</dd>
          </div>
        </dl>

        {includeSizesSummary && stats.sizeEntries.length > 0 && (
          <div className="mt-5 border-t border-[#E7DED8] pt-3">
            <h4 className="mb-2 font-display text-xs font-bold">ملخص المقاسات والأصناف المباعة</h4>
            <ul className="space-y-1 text-[11px]">
              {stats.sizeEntries.map(([label, qty]) => (
                <li key={label} className="print-break-avoid flex justify-between">
                  <span>{label}</span>
                  <span className="font-mono font-bold tabular-nums">×{qty}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};
