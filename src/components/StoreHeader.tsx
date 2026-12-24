import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Heart,
  Lock,
  Menu,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import type { Category, StoreSettings } from '../types';
import { BRAND_LOGO_URL, BRAND_NAME } from '../lib/brand';
import { PWAInstallButton } from './PWAInstallButton';

interface StoreHeaderProps {
  settings: StoreSettings;
  categories?: Category[];
  selectedCategoryId?: string | 'all';
  discountedOnly?: boolean;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelectCategory?: (categoryId: string) => void;
  onSelectOffers?: () => void;
  onClearFilters?: () => void;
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
  categories = [],
  selectedCategoryId = 'all',
  searchQuery,
  onSearchChange,
  onSelectCategory,
  onClearFilters,
  cartCount,
  wishlistCount,
  onOpenCart,
  onOpenWishlist,
  onOpenAdmin,
  isAdminLoggedIn,
}) => {
  const [logoFailed, setLogoFailed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [desktopCatMenuOpen, setDesktopCatMenuOpen] = useState(false);
  const [mobileCatMenuOpen, setMobileCatMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const desktopMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);

  const logoSrc = !logoFailed ? settings.logo_url || BRAND_LOGO_URL : '';

  const selectedCategoryName =
    selectedCategoryId !== 'all'
      ? categories.find((c) => c.id === selectedCategoryId)?.name || 'الكل'
      : 'الكل';

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (headerRef.current && !headerRef.current.contains(target)) {
        setDrawerOpen(false);
      }
      if (desktopMenuRef.current && !desktopMenuRef.current.contains(target)) {
        setDesktopCatMenuOpen(false);
      }
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(target)) {
        setMobileCatMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDesktopCatMenuOpen(false);
        setMobileCatMenuOpen(false);
        setDrawerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const handleChooseCategory = (catId: string | 'all') => {
    setDesktopCatMenuOpen(false);
    setMobileCatMenuOpen(false);
    setDrawerOpen(false);
    if (catId === 'all') {
      if (onClearFilters) {
        onClearFilters();
      } else {
        onSelectCategory?.('all');
      }
    } else {
      onSelectCategory?.(catId);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const el = document.getElementById('catalog');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <>
      <header ref={headerRef} className="sticky top-0 z-40 border-b border-[#E2D5C8] bg-[#F4EDE6] text-[#350D19] shadow-xs">
        <div className="mx-auto flex w-full max-w-7xl min-w-0 items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 lg:gap-6">
          {/* Right side (RTL start): Hamburger menu + Brand lockup */}
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen((prev) => !prev)}
              aria-expanded={drawerOpen}
              aria-label={drawerOpen ? 'إغلاق القائمة' : 'فتح القائمة'}
              title={drawerOpen ? 'إغلاق القائمة' : 'القائمة'}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D6C7BE] bg-white text-[#350D19] transition hover:bg-[#EAE0D5] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
            >
              {drawerOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <a
              href="#top"
              onClick={(e) => {
                if (onClearFilters) {
                  e.preventDefault();
                  onClearFilters();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              className="flex min-w-0 items-center gap-2 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] sm:gap-2.5"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#D97706]/70 bg-white shadow-xs sm:h-10 sm:w-10">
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
              <div className="min-w-0">
                <span
                  dir="ltr"
                  className="block truncate font-display text-xs font-extrabold tracking-wide text-[#350D19] min-[420px]:text-sm sm:text-base"
                >
                  {settings.store_name || BRAND_NAME}
                </span>
                <span className="hidden truncate text-[10px] font-medium text-[#5C474E] lg:block">
                  {settings.brand_subtitle}
                </span>
              </div>
            </a>
          </div>

          {/* Search bar with "تحديد الفئة: الكل" dropdown (desktop) */}
          <form
            onSubmit={handleSearchSubmit}
            className="relative hidden flex-1 max-w-2xl md:flex items-stretch rounded-xl border border-[#D6C7BE] bg-white shadow-xs"
          >
            <div className="relative flex flex-1 items-center">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="البحث عن المنتجات..."
                className="w-full rounded-r-xl bg-transparent py-2.5 pr-4 pl-8 text-sm text-[#1F1216] placeholder:text-[#7A6169] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="مسح البحث"
                  className="absolute left-2 top-1/2 -translate-y-1/2 rounded p-1 text-[#7A6169] hover:text-[#1F1216] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Category dropdown ("تحديد الفئة: الكل") */}
            <div
              ref={desktopMenuRef}
              className="relative flex items-center border-r border-[#E2D5C8]"
            >
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={desktopCatMenuOpen}
                onClick={() => setDesktopCatMenuOpen((prev) => !prev)}
                className="flex h-full items-center gap-2 px-3.5 text-xs font-bold text-[#350D19] whitespace-nowrap transition hover:bg-[#FAF7F5] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D97706]"
              >
                <span className="max-w-[140px] truncate">
                  {selectedCategoryId === 'all' ? 'تحديد الفئة: الكل' : selectedCategoryName}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-[#7A6169] transition-transform ${
                    desktopCatMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {desktopCatMenuOpen && (
                <div
                  role="listbox"
                  aria-label="تحديد الفئة"
                  className="absolute left-0 top-[calc(100%+6px)] z-50 w-56 max-h-80 overflow-y-auto rounded-xl border border-[#D6C7BE] bg-white py-1.5 text-right text-sm text-[#1F1216] shadow-2xl"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedCategoryId === 'all'}
                    onClick={() => handleChooseCategory('all')}
                    className={`flex w-full items-center justify-between px-4 py-2 text-xs font-bold transition cursor-pointer ${
                      selectedCategoryId === 'all'
                        ? 'bg-[#F4EDE6] text-[#4A1525]'
                        : 'text-[#3B242B] hover:bg-[#FAF7F5]'
                    }`}
                  >
                    <span>تحديد الفئة: الكل</span>
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={`hdr-desk-cat-${cat.id}`}
                      type="button"
                      role="option"
                      aria-selected={selectedCategoryId === cat.id}
                      onClick={() => handleChooseCategory(cat.id)}
                      className={`flex w-full items-center justify-between px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                        selectedCategoryId === cat.id
                          ? 'bg-[#F4EDE6] text-[#4A1525] font-bold'
                          : 'text-[#3B242B] hover:bg-[#FAF7F5]'
                      }`}
                    >
                      <span className="truncate">{cat.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              aria-label="بحث"
              className="inline-flex shrink-0 items-center justify-center rounded-l-xl bg-[#4A1525] px-4 text-white transition hover:bg-[#350D19] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
            >
              <Search className="h-4 w-4" strokeWidth={2.5} />
            </button>
          </form>

          {/* Left side (RTL end): Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <PWAInstallButton variant="light" />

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
              {wishlistCount > 0 && (
                <span className="rounded-md bg-[#EAE0D5] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#350D19] tabular-nums">
                  {wishlistCount}
                </span>
              )}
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

        {/* Mobile search row with "الكل" category dropdown */}
        <div className="px-3 pb-2.5 md:hidden">
          <form
            onSubmit={handleSearchSubmit}
            className="relative flex w-full items-stretch rounded-full border border-[#D6C7BE] bg-white shadow-xs"
          >
            <div className="relative flex flex-1 min-w-0 items-center">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="ابحثي عن منتج أو كود..."
                className="w-full min-w-0 rounded-r-full bg-transparent py-2 pr-4 pl-7 text-xs text-[#1F1216] placeholder:text-[#7A6169] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="مسح البحث"
                  className="absolute left-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#7A6169] hover:text-[#1F1216] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              ref={mobileMenuRef}
              className="relative flex shrink-0 items-center border-r border-[#E2D5C8]"
            >
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={mobileCatMenuOpen}
                onClick={() => setMobileCatMenuOpen((prev) => !prev)}
                className="flex h-full items-center gap-1 px-2.5 text-xs font-extrabold text-[#350D19] whitespace-nowrap cursor-pointer"
              >
                <span className="max-w-[78px] truncate">{selectedCategoryName}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-[#7A6169] transition-transform ${
                    mobileCatMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {mobileCatMenuOpen && (
                <div
                  role="listbox"
                  aria-label="تحديد الفئة"
                  className="absolute left-0 top-[calc(100%+6px)] z-50 w-52 max-h-72 overflow-y-auto rounded-xl border border-[#D6C7BE] bg-white py-1.5 text-right text-xs text-[#1F1216] shadow-2xl"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedCategoryId === 'all'}
                    onClick={() => handleChooseCategory('all')}
                    className={`flex w-full items-center justify-between px-4 py-2.5 font-bold transition cursor-pointer ${
                      selectedCategoryId === 'all'
                        ? 'bg-[#F4EDE6] text-[#4A1525]'
                        : 'text-[#3B242B] hover:bg-[#FAF7F5]'
                    }`}
                  >
                    <span>الكل</span>
                  </button>
                  {categories.map((cat) => (
                    <button
                      key={`hdr-mob-cat-${cat.id}`}
                      type="button"
                      role="option"
                      aria-selected={selectedCategoryId === cat.id}
                      onClick={() => handleChooseCategory(cat.id)}
                      className={`flex w-full items-center justify-between px-4 py-2.5 font-semibold transition cursor-pointer ${
                        selectedCategoryId === cat.id
                          ? 'bg-[#F4EDE6] text-[#4A1525] font-bold'
                          : 'text-[#3B242B] hover:bg-[#FAF7F5]'
                      }`}
                    >
                      <span className="truncate">{cat.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="submit"
              aria-label="بحث"
              className="inline-flex shrink-0 items-center justify-center rounded-l-full bg-[#4A1525] px-3.5 text-white transition hover:bg-[#350D19] cursor-pointer"
            >
              <Search className="h-4 w-4" strokeWidth={2.5} />
            </button>
          </form>
        </div>
        {/* Expandable 2-column categories dropdown panel (opened by ☰ button) */}
        {drawerOpen && (
          <div
            role="region"
            aria-label="أقسام وفروع المتجر"
            className="absolute left-0 right-0 top-full z-50 border-t border-b border-[#E2D5C8] bg-[#F4EDE6] shadow-xl"
          >
            <div className="mx-auto max-w-7xl px-3 py-3.5 sm:px-6">
              <h3 className="mb-3 text-xs font-extrabold text-[#4A1525]">أقسام وفروع المتجر</h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                {categories.map((cat) => {
                  const active = selectedCategoryId === cat.id;
                  return (
                    <button
                      key={`menu-grid-cat-${cat.id}`}
                      type="button"
                      onClick={() => handleChooseCategory(cat.id)}
                      className={`w-full truncate rounded-xl border px-3.5 py-2.5 text-right text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] ${
                        active
                          ? 'border-[#4A1525] bg-[#4A1525] text-white'
                          : 'border-[#D6C7BE] bg-white text-[#350D19] hover:bg-[#EAE0D5] hover:text-[#4A1525]'
                      }`}
                    >
                      {cat.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </header>
    </>
  );
};
