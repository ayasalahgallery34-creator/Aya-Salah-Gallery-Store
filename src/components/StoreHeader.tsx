import React, { useState } from 'react';
import { Heart, Lock, Search, ShoppingBag, Scale, X } from 'lucide-react';
import type { StoreSettings } from '../types';
import { BRAND_LOGO_URL, BRAND_NAME } from '../lib/brand';
import { PWAInstallButton } from './PWAInstallButton';

interface StoreHeaderProps {
  settings: StoreSettings;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  cartCount: number;
  compareCount: number;
  wishlistCount: number;
  onOpenCart: () => void;
  onOpenCompare: () => void;
  onOpenWishlist: () => void;
  onOpenAdmin: () => void;
  isAdminLoggedIn: boolean;
}

export const StoreHeader: React.FC<StoreHeaderProps> = ({
  settings,
  searchQuery,
  onSearchChange,
  cartCount,
  compareCount,
  wishlistCount,
  onOpenCart,
  onOpenCompare,
  onOpenWishlist,
  onOpenAdmin,
  isAdminLoggedIn,
}) => {
  const [logoFailed, setLogoFailed] = useState(false);
  const logoSrc = !logoFailed ? settings.logo_url || BRAND_LOGO_URL : '';

  return (
    <header className="sticky top-0 z-40 border-b border-[#E2D5C8] bg-[#F4EDE6] text-[#350D19] shadow-xs">
      <div className="mx-auto flex w-full max-w-7xl min-w-0 items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 lg:gap-8">
        {/* Brand lockup */}
        <a
          href="#top"
          className="flex min-w-0 items-center gap-2 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] sm:gap-2.5"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#D97706]/70 bg-white shadow-xs sm:h-10 sm:w-10">
            {logoSrc ? (
              <img
                src={logoSrc}
                alt={settings.store_name || BRAND_NAME}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="font-display text-xs font-extrabold text-[#4A1525]">AS</span>
            )}
          </div>
          <span
            dir="ltr"
            className="min-w-0 truncate font-display text-xs font-extrabold tracking-wide text-[#350D19] min-[420px]:text-sm sm:text-base"
          >
            {settings.store_name || BRAND_NAME}
          </span>
        </a>

        {/* Search input (desktop) */}
        <div className="relative hidden flex-1 max-w-md md:block">
          <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A6169]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="ابحثي عن منتج، كود، أو قسم..."
            className="w-full rounded-xl border border-[#D6C7BE] bg-white py-2 pr-10 pl-9 text-sm text-[#1F1216] placeholder:text-[#7A6169] shadow-xs transition focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#D97706]/30"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="مسح البحث"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#7A6169] hover:text-[#1F1216]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <PWAInstallButton />

          {compareCount > 0 && (
            <button
              type="button"
              onClick={onOpenCompare}
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1 rounded-xl border border-[#D6C7BE] bg-white px-2 py-2 text-xs font-bold text-[#350D19] shadow-xs transition hover:bg-[#EAE0D5] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] sm:px-3 sm:gap-1.5"
              title="مقارنة المنتجات"
            >
              <Scale className="h-4 w-4 text-[#B45309]" />
              <span className="tabular-nums">{compareCount}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#D6C7BE] bg-white px-2.5 py-2 text-xs font-bold text-[#350D19] shadow-xs transition hover:bg-[#EAE0D5] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] sm:px-3"
            aria-label={isAdminLoggedIn ? 'لوحة الإدارة' : 'الإدارة'}
            title={isAdminLoggedIn ? 'لوحة الإدارة' : 'الإدارة'}
          >
            <Lock className="h-4 w-4 text-[#B45309]" />
            <span className="hidden sm:inline">الإدارة</span>
          </button>

          <button
            type="button"
            onClick={onOpenWishlist}
            className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1 rounded-xl border border-[#D6C7BE] bg-white px-2 py-2 text-xs font-bold text-[#350D19] shadow-xs transition hover:bg-[#EAE0D5] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] sm:gap-1.5 sm:px-3"
            aria-label="المفضلة"
            title="المفضلة"
          >
            <Heart
              className={`h-4 w-4 ${
                wishlistCount > 0 ? 'fill-[#4A1525] text-[#4A1525]' : 'text-[#4A1525]'
              }`}
            />
            <span className="rounded-md bg-[#EAE0D5] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#350D19] tabular-nums">
              {wishlistCount}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenCart}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-2xl bg-[#FBD148] px-3 py-1.5 text-xs font-extrabold text-[#11221A] shadow-xs transition hover:bg-[#F5C52C] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] sm:gap-2 sm:px-3.5 sm:text-[13px]"
            aria-label="سلة التسوق"
          >
            <ShoppingBag className="h-4 w-4 text-[#11221A]" strokeWidth={2.2} />
            <span>السلة</span>
            <span className="inline-flex min-w-[24px] items-center justify-center rounded-full bg-[#0B241A] px-2 py-0.5 font-mono text-[11px] font-extrabold text-white tabular-nums">
              {cartCount}
            </span>
          </button>
        </div>
      </div>

      {/* Compact mobile search row */}
      <div className="border-t border-[#E2D5C8] px-4 py-2 md:hidden">
        <div className="relative">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A6169]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="ابحثي عن منتج أو كود..."
            className="w-full rounded-lg border border-[#D6C7BE] bg-white py-1.5 pr-9 pl-8 text-xs text-[#1F1216] placeholder:text-[#7A6169] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#D97706]/30"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="مسح البحث"
              className="absolute left-2 top-1/2 -translate-y-1/2 text-[#7A6169]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
