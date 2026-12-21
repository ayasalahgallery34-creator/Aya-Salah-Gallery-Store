import React from 'react';
import { Percent } from 'lucide-react';
import type { Category } from '../types';

interface TopCategoryBarProps {
  categories: Category[];
  selectedCategoryId: string | 'all';
  discountedOnly: boolean;
  onSelectCategory: (categoryId: string) => void;
  onSelectOffers: () => void;
}

export const TopCategoryBar: React.FC<TopCategoryBarProps> = ({
  categories,
  selectedCategoryId,
  discountedOnly,
  onSelectCategory,
  onSelectOffers,
}) => {
  return (
    <nav
      aria-label="شريط الأقسام العلوي"
      className="relative z-40 border-b border-white/15 bg-[#172554] text-white"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 overflow-x-auto px-4 py-2 sm:px-6 no-scrollbar">
        <div className="flex items-center gap-1.5 shrink-0">
          {categories.map((cat) => {
            const active = selectedCategoryId === cat.id && !discountedOnly;
            return (
              <button
                key={`top-cat-${cat.id}`}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectCategory(cat.id)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold transition whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-sm ring-1 ring-[#38BDF8]/70'
                    : 'text-slate-100 hover:bg-white/12 hover:text-white'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-pressed={discountedOnly}
          onClick={onSelectOffers}
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition whitespace-nowrap cursor-pointer shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] ${
            discountedOnly
              ? 'bg-gradient-to-l from-[#EA580C] to-[#F97316] text-white ring-2 ring-white/80'
              : 'bg-gradient-to-l from-[#F97316] to-[#EA580C] text-white hover:brightness-105'
          }`}
        >
          <span>العروض</span>
          <Percent className="h-3.5 w-3.5" />
        </button>
      </div>
    </nav>
  );
};
