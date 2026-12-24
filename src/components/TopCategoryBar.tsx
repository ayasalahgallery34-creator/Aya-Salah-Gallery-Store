import React from 'react';
import { Percent } from 'lucide-react';
import type { Category } from '../types';

interface TopCategoryBarProps {
  categories: Category[];
  selectedCategoryId: string | 'all';
  discountedOnly: boolean;
  onSelectCategory: (categoryId: string) => void;
  onSelectOffers: () => void;
  onSelectAll?: () => void;
}

export const TopCategoryBar: React.FC<TopCategoryBarProps> = ({
  categories,
  selectedCategoryId,
  discountedOnly,
  onSelectCategory,
  onSelectOffers,
  onSelectAll,
}) => {
  const isAllActive = selectedCategoryId === 'all' && !discountedOnly;

  return (
    <nav
      aria-label="شريط الأقسام"
      className="relative z-30 w-full max-w-full min-w-0 border-y border-[#E2D5C8] bg-[#F4EDE6] text-[#350D19] shadow-xs"
    >
      <div className="mx-auto flex w-full max-w-7xl min-w-0 items-center justify-start gap-2 overflow-x-auto px-3 py-2.5 sm:px-6 no-scrollbar">
        {/* Red Offers pill first */}
        <button
          type="button"
          aria-pressed={discountedOnly}
          onClick={onSelectOffers}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition whitespace-nowrap cursor-pointer shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FBD148] ${
            discountedOnly
              ? 'bg-gradient-to-l from-[#B91C1C] to-[#E11D48] text-white ring-2 ring-[#FBD148]'
              : 'bg-gradient-to-l from-[#B91C1C] to-[#DC2626] text-white hover:brightness-110'
          }`}
        >
          <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white text-[#B91C1C]">
            <Percent className="h-2.5 w-2.5" strokeWidth={3} />
          </span>
          <span>العروض</span>
        </button>

        {/* All pill */}
        <button
          type="button"
          aria-pressed={isAllActive}
          onClick={() => (onSelectAll ? onSelectAll() : onSelectCategory('all'))}
          className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-extrabold transition whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] ${
            isAllActive
              ? 'bg-[#4A1525] text-white shadow-sm ring-1 ring-[#D97706]/60'
              : 'border border-[#D6C7BE] bg-white text-[#350D19] hover:bg-[#EAE0D5] hover:text-[#4A1525]'
          }`}
        >
          الكل
        </button>

        {/* Categories */}
        <div className="flex items-center gap-1.5 shrink-0">
          {categories.map((cat) => {
            const active = selectedCategoryId === cat.id && !discountedOnly;
            return (
              <button
                key={`top-cat-${cat.id}`}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectCategory(cat.id)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706] ${
                  active
                    ? 'bg-[#4A1525] text-white shadow-sm ring-1 ring-[#D97706]/60'
                    : 'border border-[#D6C7BE] bg-white text-[#350D19] hover:bg-[#EAE0D5] hover:text-[#4A1525] md:border-transparent md:bg-transparent md:hover:bg-[#EAE0D5]'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
};
