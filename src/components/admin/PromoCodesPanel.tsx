import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Save, Tag, Trash2 } from 'lucide-react';
import type { PromoCodeEntry, PromoDiscountTier, StoreSettings } from '../../types';
import {
  PROMO_CODES_META_KEY,
  extractPromoCodesConfig,
  normalizeLookupCode,
} from '../../lib/promoAndStaff';
import {
  extractRpcError,
  loadLatestPaymentMethodsMap,
  mergeNestedMetaKeys,
  supabase,
} from '../../lib/supabase';

interface PromoCodesPanelProps {
  settings: StoreSettings;
  sessionToken: string;
  onSaved: () => Promise<void>;
  notify: (msg: string) => void;
}

const PRESET_TIER_PERCENTS = [1, 2, 5, 10, 15, 20, 25];

export const PromoCodesPanel: React.FC<PromoCodesPanelProps> = ({
  settings,
  sessionToken,
  onSaved,
  notify,
}) => {
  const initialTiers = useMemo(() => extractPromoCodesConfig(settings).tiers, [settings]);
  const [tiers, setTiers] = useState<PromoDiscountTier[]>(initialTiers);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const [tierFilter, setTierFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [newTierPercent, setNewTierPercent] = useState<string>('5');
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!dirty) {
      setTiers(initialTiers);
    }
  }, [initialTiers, dirty]);

  const markTiers = (updater: (prev: PromoDiscountTier[]) => PromoDiscountTier[]) => {
    setTiers((prev) => updater(prev));
    setDirty(true);
  };

  const handleAddTier = () => {
    const num = Math.round(Number(newTierPercent) * 100) / 100;
    if (!Number.isFinite(num) || num <= 0 || num > 100) {
      notify('يرجى إدخال نسبة خصم صالحة بين 0.1% و 100%.');
      return;
    }
    if (tiers.some((t) => Math.abs(t.percent - num) < 0.001)) {
      notify(`شريحة الخصم ${num}% موجودة بالفعل.`);
      return;
    }
    markTiers((prev) => [
      ...prev,
      { id: `tier-${Date.now()}`, percent: num, is_active: true, codes: [] },
    ]);
    setTierFilter('all');
  };

  const handleDeleteTier = (tierId: string) => {
    markTiers((prev) => prev.filter((t) => t.id !== tierId));
    if (tierFilter === tierId) setTierFilter('all');
  };

  const handleUpdateTierPercent = (tierId: string, rawVal: string) => {
    const num = Math.round(Number(rawVal) * 100) / 100;
    if (!Number.isFinite(num) || num <= 0 || num > 100) return;
    markTiers((prev) => prev.map((t) => (t.id === tierId ? { ...t, percent: num } : t)));
  };

  const handleAddCode = (tierId: string) => {
    const rawCode = String(codeInputs[tierId] || '').trim();
    if (!rawCode) {
      notify('اكتب كود الخصم أولاً ثم اضغط +.');
      return;
    }
    const needle = normalizeLookupCode(rawCode);
    const duplicate = tiers.some((t) =>
      t.codes.some((c) => normalizeLookupCode(c.code) === needle)
    );
    if (duplicate) {
      notify(`الكود "${rawCode}" مستخدم بالفعل في إحدى الشرائح.`);
      return;
    }
    const entry: PromoCodeEntry = {
      id: `code-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      code: rawCode,
      is_active: true,
      created_at: new Date().toISOString(),
    };
    markTiers((prev) =>
      prev.map((t) => (t.id === tierId ? { ...t, codes: [...t.codes, entry] } : t))
    );
    setCodeInputs((prev) => ({ ...prev, [tierId]: '' }));
  };

  const handleToggleCode = (tierId: string, codeId: string) => {
    markTiers((prev) =>
      prev.map((t) =>
        t.id === tierId
          ? {
              ...t,
              codes: t.codes.map((c) =>
                c.id === codeId ? { ...c, is_active: !c.is_active } : c
              ),
            }
          : t
      )
    );
  };

  const handleDeleteCode = (tierId: string, codeId: string) => {
    markTiers((prev) =>
      prev.map((t) =>
        t.id === tierId ? { ...t, codes: t.codes.filter((c) => c.id !== codeId) } : t
      )
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const cleanedTiers = tiers
        .filter((t) => Number.isFinite(t.percent) && t.percent > 0 && t.percent <= 100)
        .sort((a, b) => a.percent - b.percent);
      const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
      const livePm = await loadLatestPaymentMethodsMap(localPm);
      const updatedPaymentMethods = mergeNestedMetaKeys(livePm, localPm, {
        [PROMO_CODES_META_KEY]: { tiers: cleanedTiers },
      });
      const { data, error } = await supabase.rpc('admin_update_settings', {
        p_token: sessionToken,
        p_data: {
          payment_methods: updatedPaymentMethods,
          updated_at: new Date().toISOString(),
        },
      });
      const logicErr = extractRpcError(data);
      if (error || logicErr) {
        throw new Error(error?.message || logicErr || 'تعذر حفظ أكواد الخصم');
      }
      setTiers(cleanedTiers);
      setDirty(false);
      await onSaved();
      notify('تم حفظ شرائح وأكواد الخصم بنجاح.');
    } catch (err) {
      notify((err as Error).message || 'تعذر حفظ أكواد الخصم');
    } finally {
      setSaving(false);
    }
  };

  const visibleTiers = tiers
    .filter((t) => (tierFilter === 'all' ? true : t.id === tierFilter))
    .filter((t) =>
      statusFilter === 'all'
        ? true
        : statusFilter === 'active'
        ? t.is_active
        : !t.is_active
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E7DED8] bg-white p-5 shadow-xs">
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-[#1F1216]">
            <Tag className="h-5 w-5 text-[#D97706]" />
            <span>أكواد الخصم</span>
          </h2>
          <p className="mt-0.5 text-xs text-[#5C474E]">
            أنشئي شرائح نسب الخصم وأضيفي أكواداً داخل كل شريحة. الكود اختياري تماماً للعميل عند إتمام الطلب.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#4A1525] px-5 py-2.5 text-xs font-extrabold text-[#FBBF24] shadow-xs transition hover:bg-[#350D19] disabled:opacity-60 cursor-pointer"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          <span>{dirty ? 'حفظ التغييرات' : 'محفوظ'}</span>
        </button>
      </div>

      {/* Filters & Add Tier Controls */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E7DED8] bg-white p-4 shadow-xs sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <label className="block text-[11px] font-bold text-[#3B242B]">تصفية حسب الشريحة</label>
          <select
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            className="min-h-[40px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 text-xs font-semibold text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
          >
            <option value="all">جميع الشرائح ({tiers.length})</option>
            {tiers.map((t) => (
              <option key={t.id} value={t.id}>
                خصم {t.percent}% ({t.codes.length} كود)
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-bold text-[#3B242B]">تصفية حسب الحالة</label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
            className="min-h-[40px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 text-xs font-semibold text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
          >
            <option value="all">الكل</option>
            <option value="active">نشط فقط</option>
            <option value="inactive">موقوف فقط</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-bold text-[#3B242B]">اختيار سريع لنسبة جديدة</label>
          <select
            value={PRESET_TIER_PERCENTS.includes(Number(newTierPercent)) ? newTierPercent : ''}
            onChange={(e) => {
              if (e.target.value) setNewTierPercent(e.target.value);
            }}
            className="min-h-[40px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 text-xs font-semibold text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
          >
            <option value="">اختر نسبة...</option>
            {PRESET_TIER_PERCENTS.map((p) => (
              <option key={p} value={String(p)}>
                {p}%
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-bold text-[#3B242B]">إضافة شريحة خصم (%)</label>
          <div className="flex gap-2">
            <input
              type="number"
              min="0.1"
              max="100"
              step="0.5"
              dir="ltr"
              value={newTierPercent}
              onChange={(e) => setNewTierPercent(e.target.value)}
              placeholder="%"
              className="min-h-[40px] w-full rounded-xl border border-[#D6C7BE] bg-white px-3 text-right font-mono text-xs font-bold text-[#1F1216] focus:border-[#D97706] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddTier}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl bg-[#4A1525] px-3.5 text-xs font-extrabold text-white transition hover:bg-[#350D19] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>إضافة</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tier Cards */}
      {visibleTiers.length === 0 ? (
        <div className="rounded-2xl border border-[#E7DED8] bg-white p-8 text-center text-xs text-[#5C474E]">
          لا توجد شرائح مطابقة للفلتر الحالي.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {visibleTiers.map((tier) => (
            <div
              key={tier.id}
              className="flex flex-col space-y-3 rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0E9E4] pb-3">
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-2 text-xs font-bold text-[#1F1216] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tier.is_active}
                      onChange={() =>
                        markTiers((prev) =>
                          prev.map((t) =>
                            t.id === tier.id ? { ...t, is_active: !t.is_active } : t
                          )
                        )
                      }
                      className="h-4 w-4 accent-[#4A1525]"
                    />
                    <span>شريحة خصم</span>
                  </label>
                  <input
                    type="number"
                    min="0.1"
                    max="100"
                    step="0.5"
                    dir="ltr"
                    value={tier.percent}
                    onChange={(e) => handleUpdateTierPercent(tier.id, e.target.value)}
                    aria-label="نسبة الخصم"
                    className="w-16 rounded-lg border border-[#D6C7BE] bg-[#FAF7F5] px-2 py-1 text-center font-mono text-xs font-extrabold text-[#4A1525] focus:border-[#D97706] focus:bg-white focus:outline-none"
                  />
                  <span className="text-xs font-extrabold text-[#4A1525]">%</span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
                      tier.is_active ? 'bg-[#4A1525]' : 'bg-[#E11D48]'
                    }`}
                  >
                    {tier.is_active ? 'نشط' : 'موقوف'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => handleDeleteTier(tier.id)}
                  aria-label="حذف الشريحة"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E7DED8] text-[#E11D48] transition hover:bg-[#FFF1F2] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Add Code Input */}
              <div className="flex gap-2">
                <input
                  dir="ltr"
                  value={codeInputs[tier.id] || ''}
                  onChange={(e) =>
                    setCodeInputs((prev) => ({ ...prev, [tier.id]: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCode(tier.id);
                    }
                  }}
                  placeholder={`أضف كود خصم لشريحة ${tier.percent}%`}
                  className="min-h-[38px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 text-right font-mono text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleAddCode(tier.id)}
                  aria-label="إضافة كود"
                  className="inline-flex min-h-[38px] w-10 shrink-0 items-center justify-center rounded-xl bg-[#D97706] text-white transition hover:brightness-105 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {/* Code Chips */}
              <div className="flex flex-wrap gap-2">
                {tier.codes.length === 0 ? (
                  <p className="text-[11px] text-[#7A6169]">لا توجد أكواد داخل هذه الشريحة بعد.</p>
                ) : (
                  tier.codes
                    .filter((c) =>
                      statusFilter === 'all'
                        ? true
                        : statusFilter === 'active'
                        ? c.is_active
                        : !c.is_active
                    )
                    .map((entry) => (
                      <div
                        key={entry.id}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                          entry.is_active
                            ? 'border-[#D6C7BE] bg-[#FAF7F5] text-[#4A1525]'
                            : 'border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239] line-through'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleCode(tier.id, entry.id)}
                          title={entry.is_active ? 'انقر للإيقاف' : 'انقر للتفعيل'}
                          className="font-mono tracking-wide cursor-pointer"
                          dir="ltr"
                        >
                          {entry.code}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCode(tier.id, entry.id)}
                          aria-label={`حذف الكود ${entry.code}`}
                          className="text-[#E11D48] hover:text-[#9F1239] cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
