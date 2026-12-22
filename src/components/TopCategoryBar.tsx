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
      aria-label="شريط الأقسام"
      className="relative z-30 w-full max-w-full min-w-0 border-y border-[#E2D5C8] bg-[#F4EDE6] text-[#350D19] shadow-xs"
    >
      <div className="mx-auto flex w-full max-w-7xl min-w-0 items-center justify-between gap-2 overflow-x-auto px-4 py-2 sm:px-6 no-scrollbar">
        <div className="flex items-center gap-1.5 shrink-0">
          {categories.map((cat) => {
            const active = selectedCategoryId === cat.id && !discountedOnly;
            return (
              <button
                key={`top-cat-${cat.id}`}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectCategory(cat.id)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold transition whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] ${
                  active
                    ? 'bg-[#4A1525] text-white shadow-sm ring-1 ring-[#D97706]/60'
                    : 'text-[#350D19] hover:bg-[#EAE0D5] hover:text-[#4A1525]'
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
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition whitespace-nowrap cursor-pointer shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] ${
            discountedOnly
              ? 'bg-gradient-to-l from-[#EA580C] to-[#D97706] text-white ring-2 ring-[#4A1525]/30'
              : 'bg-gradient-to-l from-[#EA580C] to-[#F97316] text-white hover:brightness-105'
          }`}
        >
          <span>العروض</span>
          <Percent className="h-3.5 w-3.5" />
        </button>
      </div>
    </nav>
  );
};
