import React, { useState } from 'react';
import { Lock, X, Loader2, Shield, UserCheck } from 'lucide-react';
import type { AuthSession, PermissionKey } from '../../types';
import { supabase } from '../../lib/supabase';
import { normalizeDigits } from '../../lib/brand';

interface AdminLoginModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (session: AuthSession) => void;
}

function parsePermissions(raw: unknown, actorType: 'admin' | 'staff'): PermissionKey[] {
  if (actorType === 'admin') return ['all'];
  if (Array.isArray(raw)) return raw.map(String) as PermissionKey[];
  if (raw && typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([, v]) => Boolean(v))
      .map(([k]) => k as PermissionKey);
  }
  return [];
}

export const AdminLoginModal: React.FC<AdminLoginModalProps> = ({
  open,
  onClose,
  onSuccess,
}) => {
  const [mode, setMode] = useState<'admin' | 'staff'>('admin');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (mode === 'admin') {
        const { data, error: rpcErr } = await supabase.rpc('auth_login_admin', {
          p_password: password,
        });
        if (rpcErr || !data || data.ok === false) {
          throw new Error(data?.error || rpcErr?.message || 'كلمة المرور غير صحيحة');
        }
        const token = String(data.token || data.session_token || '');
        if (!token) throw new Error('لم يتم إصدار رمز جلسة من الخادم');
        onSuccess({
          token,
          actor_type: 'admin',
          actor_name: String(data.actor_name || 'المدير العام'),
          permissions: ['all'],
          expires_at: data.expires_at || null,
        });
      } else {
        const cleanPhone = normalizeDigits(phone).replace(/[^\d+]/g, '');
        const { data, error: rpcErr } = await supabase.rpc('auth_login_staff', {
          p_phone: cleanPhone,
          p_password: password,
          p_pin: pin,
        });
        if (rpcErr || !data || data.ok === false) {
          throw new Error(data?.error || rpcErr?.message || 'بيانات الموظف غير صحيحة');
        }
        const token = String(data.token || data.session_token || '');
        if (!token) throw new Error('لم يتم إصدار رمز جلسة للموظف');
        onSuccess({
          token,
          actor_type: 'staff',
          actor_name: String(data.full_name || data.actor_name || 'موظف'),
          staff_id: data.staff_id || null,
          permissions: parsePermissions(data.permissions, 'staff'),
          expires_at: data.expires_at || null,
        });
      }
      setPassword('');
      setPin('');
      onClose();
    } catch (err) {
      setError((err as Error).message || 'تعذر تسجيل الدخول');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="دخول الإدارة"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-[#E7DED8] bg-white p-6 text-[#1F1216] shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق"
          className="absolute left-4 top-4 rounded-lg p-1.5 text-[#5C474E] hover:bg-[#FAF7F5] cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] text-white shadow-sm">
            <Lock className="h-5 w-5 text-[#FBBF24]" />
          </div>
          <div>
            <h2 className="font-display text-lg font-extrabold text-[#4A1525]">دخول لوحة الإدارة</h2>
            <p className="text-xs text-[#5C474E]">AYA SALAH GALLERY</p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('admin');
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
              mode === 'admin' ? 'bg-white text-[#4A1525] shadow-sm' : 'text-[#5C474E]'
            }`}
          >
            <Shield className="h-3.5 w-3.5" />
            <span>المدير العام</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('staff');
              setError(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
              mode === 'staff' ? 'bg-white text-[#4A1525] shadow-sm' : 'text-[#5C474E]'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            <span>موظف</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          {mode === 'staff' && (
            <div>
              <label className="mb-1 block text-xs font-bold text-[#3B242B]">رقم الهاتف</label>
              <input
                required
                dir="ltr"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01xxxxxxxxx"
                className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm text-right focus:border-[#D97706] focus:bg-white focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold text-[#3B242B]">كلمة المرور</label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm focus:border-[#D97706] focus:bg-white focus:outline-none"
            />
          </div>

          {mode === 'staff' && (
            <div>
              <label className="mb-1 block text-xs font-bold text-[#3B242B]">
                الرمز الإضافي (PIN)
              </label>
              <input
                required
                dir="ltr"
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="••••"
                className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3.5 py-2.5 text-sm text-right focus:border-[#D97706] focus:bg-white focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] py-3 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>دخول</span>
          </button>
        </form>
      </div>
    </div>
  );
};
