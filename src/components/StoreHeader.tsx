import React, { useState } from 'react';
import { Lock, Search, ShoppingBag, Scale, X } from 'lucide-react';
import type { StoreSettings } from '../types';
import { BRAND_LOGO_URL, BRAND_NAME } from '../lib/brand';
import { PWAInstallButton } from './PWAInstallButton';

interface StoreHeaderProps {
  settings: StoreSettings;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  cartCount: number;
  compareCount: number;
  onOpenCart: () => void;
  onOpenCompare: () => void;
  onOpenAdmin: () => void;
  isAdminLoggedIn: boolean;
}

export const StoreHeader: React.FC<StoreHeaderProps> = ({
  settings,
  searchQuery,
  onSearchChange,
  cartCount,
  compareCount,
  onOpenCart,
  onOpenCompare,
  onOpenAdmin,
  isAdminLoggedIn,
}) => {
  const [logoFailed, setLogoFailed] = useState(false);
  const logoSrc = !logoFailed ? settings.logo_url || BRAND_LOGO_URL : '';

  return (
    <header className="sticky top-0 z-40 border-b border-[#E2E8F0] bg-white/95 text-[#1E293B] shadow-sm backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:gap-8">
        {/* Brand lockup */}
        <a
          href="#top"
          className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus:outline-none"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#DBEAFE] bg-[#F0F9FF]">
            {logoSrc ? (
              <img
                src={logoSrc}
                alt={settings.store_name || BRAND_NAME}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="font-display text-xs font-extrabold text-[#1D4ED8]">AS</span>
            )}
          </div>
          <span
            dir="ltr"
            className="font-display text-sm font-extrabold tracking-wide text-[#1D4ED8] sm:text-base whitespace-nowrap shrink-0"
          >
            {settings.store_name || BRAND_NAME}
          </span>
        </a>

        {/* Search input (desktop) */}
        <div className="relative hidden flex-1 max-w-md md:block">
          <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="ابحثي عن منتج، كود، أو قسم..."
            className="w-full rounded-xl border border-[#DBEAFE] bg-[#F0F9FF]/70 py-2 pr-10 pl-9 text-sm text-[#1E293B] placeholder:text-slate-400 transition focus:border-[#2563EB] focus:bg-white focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="مسح البحث"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-[#1E293B]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden lg:block">
            <PWAInstallButton />
          </div>

          {compareCount > 0 && (
            <button
              type="button"
              onClick={onOpenCompare}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DBEAFE] bg-[#F0F9FF] px-3 py-2 text-xs font-semibold text-[#1D4ED8] transition hover:border-[#2563EB] whitespace-nowrap shrink-0 cursor-pointer"
              title="مقارنة المنتجات"
            >
              <Scale className="h-4 w-4 text-[#06B6D4]" />
              <span className="tabular-nums">{compareCount}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#1E293B] transition hover:border-[#2563EB] hover:text-[#1D4ED8] whitespace-nowrap shrink-0 cursor-pointer"
            title={isAdminLoggedIn ? 'لوحة الإدارة' : 'دخول الإدارة'}
          >
            <Lock className="h-4 w-4" />
            <span className="hidden sm:inline">{isAdminLoggedIn ? 'الإدارة' : 'دخول'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenCart}
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 cursor-pointer"
            aria-label="سلة التسوق"
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="hidden sm:inline">السلة</span>
            <span className="font-mono text-xs font-bold tabular-nums">({cartCount})</span>
          </button>
        </div>
      </div>

      {/* Compact mobile search row */}
      <div className="border-t border-[#E2E8F0]/70 px-4 py-2 md:hidden">
        <div className="relative">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="ابحثي عن منتج أو كود..."
            className="w-full rounded-lg border border-[#DBEAFE] bg-[#F0F9FF] py-1.5 pr-9 pl-8 text-xs text-[#1E293B] placeholder:text-slate-400 focus:border-[#2563EB] focus:bg-white focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="مسح البحث"
              className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
