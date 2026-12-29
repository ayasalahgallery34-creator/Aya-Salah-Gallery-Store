import React, { useMemo, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet } from 'lucide-react';
import type { Order, StaffMember, StoreSettings } from '../../types';
import { formatCurrency } from '../../lib/pricing';
import {
  extractStaffDirectory,
  normalizeLookupCode,
  parseOrderAttributionMeta,
} from '../../lib/promoAndStaff';

interface StaffReportPanelProps {
  orders: Order[];
  staffList: StaffMember[];
  settings: StoreSettings;
}

type PeriodKey = 'weekly' | 'monthly' | 'all';

interface StaffMetricRow {
  key: string;
  name: string;
  code: string;
  ordersCount: number;
  customersCount: number;
  totalSales: number;
}

export const StaffReportPanel: React.FC<StaffReportPanelProps> = ({
  orders,
  staffList,
  settings,
}) => {
  const [period, setPeriod] = useState<PeriodKey>('monthly');

  const directory = useMemo(() => extractStaffDirectory(settings), [settings]);

  const rows = useMemo<StaffMetricRow[]>(() => {
    const now = Date.now();
    const cutoffMs =
      period === 'weekly'
        ? now - 7 * 24 * 60 * 60 * 1000
        : period === 'monthly'
        ? now - 30 * 24 * 60 * 60 * 1000
        : 0;

    const map = new Map<
      string,
      { name: string; code: string; ordersCount: number; customers: Set<string>; totalSales: number }
    >();

    // Seed with all staff members + directory entries so zero-order employees appear too
    for (const dir of directory) {
      const k = normalizeLookupCode(dir.employee_code);
      if (!k) continue;
      map.set(k, {
        name: dir.full_name || 'موظف',
        code: dir.employee_code,
        ordersCount: 0,
        customers: new Set<string>(),
        totalSales: 0,
      });
    }
    for (const st of staffList) {
      const dirMatch = directory.find((d) => d.staff_id && d.staff_id === st.id);
      const code = String(st.employee_code || dirMatch?.employee_code || '').trim();
      if (!code) continue;
      const k = normalizeLookupCode(code);
      if (!map.has(k)) {
        map.set(k, {
          name: st.full_name || 'موظف',
          code,
          ordersCount: 0,
          customers: new Set<string>(),
          totalSales: 0,
        });
      }
    }

    for (const order of orders) {
      if (order.status === 'cancelled') continue;
      if (cutoffMs > 0) {
        const createdMs = Date.parse(order.created_at || '');
        if (!Number.isFinite(createdMs) || createdMs < cutoffMs) continue;
      }
      const meta = parseOrderAttributionMeta(order);
      if (!meta.employee_code) continue;
      const k = normalizeLookupCode(meta.employee_code);
      const existing = map.get(k) || {
        name: meta.staff_name || 'موظف',
        code: meta.employee_code,
        ordersCount: 0,
        customers: new Set<string>(),
        totalSales: 0,
      };
      if (!existing.name && meta.staff_name) existing.name = meta.staff_name;
      existing.ordersCount += 1;
      const phoneKey = String(order.customer_phone || '').replace(/[^\d]/g, '');
      if (phoneKey) existing.customers.add(phoneKey);
      existing.totalSales += Math.max(0, Number(order.total_amount || 0));
      map.set(k, existing);
    }

    return Array.from(map.entries())
      .map(([key, v]) => ({
        key,
        name: v.name,
        code: v.code,
        ordersCount: v.ordersCount,
        customersCount: v.customers.size,
        totalSales: Math.round(v.totalSales * 100) / 100,
      }))
      .sort((a, b) => b.totalSales - a.totalSales || b.ordersCount - a.ordersCount);
  }, [orders, staffList, directory, period]);

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          ordersCount: acc.ordersCount + r.ordersCount,
          customersCount: acc.customersCount + r.customersCount,
          totalSales: acc.totalSales + r.totalSales,
        }),
        { ordersCount: 0, customersCount: 0, totalSales: 0 }
      ),
    [rows]
  );

  const periodLabel = period === 'weekly' ? 'أسبوعي' : period === 'monthly' ? 'شهري' : 'الكل';

  const exportRows = () =>
    rows.map((r) => ({
      'اسم الموظف': r.name,
      'كود الموظف': r.code,
      'عدد الطلبات': r.ordersCount,
      'عدد العملاء الفريدين': r.customersCount,
      'إجمالي المبيعات (ج.م)': r.totalSales,
      الفترة: periodLabel,
    }));

  const handleExportCsv = () => {
    const data = exportRows();
    const headers = [
      'اسم الموظف',
      'كود الموظف',
      'عدد الطلبات',
      'عدد العملاء الفريدين',
      'إجمالي المبيعات (ج.م)',
      'الفترة',
    ];
    const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const csv = [
      headers.map(escapeCsv).join(','),
      ...data.map((row) => headers.map((h) => escapeCsv(row[h as keyof typeof row])).join(',')),
    ].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `staff-report-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = async () => {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(exportRows());
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'تقرير الموظفين');
    XLSX.writeFile(wb, `staff-report-${period}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7DED8] bg-white p-5 shadow-xs">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-[#1F1216]">
            <BarChart3 className="h-5 w-5 text-[#D97706]" />
            <span>تقرير الموظفين</span>
          </h2>
          <p className="mt-0.5 text-xs text-[#5C474E]">
            متابعة أداء الموظفين بناءً على كود الموظف المسجل في الطلبات (بدون روابط إحالة).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as PeriodKey)}
            aria-label="فترة التقرير"
            className="min-h-[38px] rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 text-xs font-bold text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
          >
            <option value="weekly">أسبوعي (آخر 7 أيام)</option>
            <option value="monthly">شهري (آخر 30 يوم)</option>
            <option value="all">الكل</option>
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 text-xs font-bold text-[#4A1525] transition hover:bg-[#EAE0D5] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>تصدير CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#4A1525] px-3.5 text-xs font-bold text-[#FBBF24] transition hover:bg-[#350D19] cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>تصدير Excel</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#E7DED8] bg-white p-4 shadow-xs">
          <p className="text-[11px] font-bold text-[#5C474E]">إجمالي الطلبات المنسوبة</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-[#4A1525] tabular-nums">
            {totals.ordersCount}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E7DED8] bg-white p-4 shadow-xs">
          <p className="text-[11px] font-bold text-[#5C474E]">إجمالي العملاء</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-[#1F1216] tabular-nums">
            {totals.customersCount}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E7DED8] bg-white p-4 shadow-xs">
          <p className="text-[11px] font-bold text-[#5C474E]">إجمالي المبيعات</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-[#15803D] tabular-nums">
            {formatCurrency(totals.totalSales)}
          </p>
        </div>
      </div>

      {/* Report Table */}
      <div className="overflow-x-auto rounded-2xl border border-[#E7DED8] bg-white shadow-xs">
        <table className="w-full min-w-[600px] text-right text-xs">
          <thead className="border-b border-[#E7DED8] bg-[#FAF7F5] text-[11px] font-extrabold text-[#4A1525]">
            <tr>
              <th className="px-4 py-3">اسم الموظف</th>
              <th className="px-4 py-3">كود الموظف</th>
              <th className="px-4 py-3">عدد الطلبات</th>
              <th className="px-4 py-3">العملاء الفريدون</th>
              <th className="px-4 py-3">إجمالي المبيعات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0E9E4]">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-[#5C474E]">
                  لا توجد بيانات موظفين أو طلبات منسوبة ضمن هذه الفترة.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.key} className="hover:bg-[#FAF7F5]/60">
                  <td className="px-4 py-3 font-extrabold text-[#1F1216]">{row.name}</td>
                  <td className="px-4 py-3">
                    <span
                      dir="ltr"
                      className="inline-block rounded-md border border-[#D6C7BE] bg-[#FAF7F5] px-2 py-0.5 font-mono font-bold text-[#4A1525]"
                    >
                      {row.code}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono font-bold text-[#1F1216] tabular-nums">
                    {row.ordersCount}
                  </td>
                  <td className="px-4 py-3 font-mono font-bold text-[#1F1216] tabular-nums">
                    {row.customersCount}
                  </td>
                  <td className="px-4 py-3 font-mono font-extrabold text-[#15803D] tabular-nums">
                    {formatCurrency(row.totalSales)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
