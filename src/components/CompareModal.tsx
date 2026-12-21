import React from 'react';
import { X, Trash2, ShoppingBag, Package } from 'lucide-react';
import type { Branch, Category, Offer, Product } from '../types';
import { computeEffectivePrice, formatCurrency, getVisibleProductSpecs } from '../lib/pricing';
import { getPrimaryProductImage } from '../lib/productMedia';

interface CompareModalProps {
  open: boolean;
  products: Product[];
  categories: Category[];
  branches: Branch[];
  offers: Offer[];
  onClose: () => void;
  onRemove: (productId: string) => void;
  onAddToCart: (product: Product) => void;
}

export const CompareModal: React.FC<CompareModalProps> = ({
  open,
  products,
  categories,
  branches,
  offers,
  onClose,
  onRemove,
  onAddToCart,
}) => {
  if (!open) return null;

  const specKeys = Array.from(
    new Set(products.flatMap((p) => getVisibleProductSpecs(p).map((s) => s.key)))
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="مقارنة المنتجات"
    >
      <div className="my-auto max-h-[90vh] w-full max-w-5xl overflow-auto rounded-2xl border border-[#E7DED8] bg-[#FAF7F5] p-5 text-[#1F1216] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E7DED8] pb-3">
          <h2 className="font-display text-lg font-extrabold text-[#4A1525]">
            مقارنة المنتجات ({products.length})
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-lg p-1.5 hover:bg-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {products.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">
            لم يتم اختيار منتجات للمقارنة بعد.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-sm">
              <thead>
                <tr>
                  <th className="w-36 border-b border-[#E7DED8] p-3 text-right text-xs font-bold text-[#5C474E]">
                    البند
                  </th>
                  {products.map((p) => {
                    const img = getPrimaryProductImage(p);
                    return (
                      <th key={p.id} className="border-b border-[#E7DED8] p-3 text-center align-top">
                        <div className="relative mx-auto h-24 w-24 overflow-hidden rounded-xl border border-[#E7DED8] bg-white p-1">
                          {img ? (
                            <img
                              src={img}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#D6C7BE]">
                              <Package className="h-7 w-7" />
                            </div>
                          )}
                        </div>
                        <p className="mt-2 font-display text-xs font-bold line-clamp-2">{p.name}</p>
                        <button
                          type="button"
                          onClick={() => onRemove(p.id)}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#E11D48] hover:underline cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>إزالة</span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7DED8] bg-white">
                <tr>
                  <td className="p-3 text-xs font-bold text-[#5C474E]">السعر النهائي</td>
                  {products.map((p) => {
                    const pr = computeEffectivePrice(p, offers, null, categories, branches);
                    return (
                      <td key={p.id} className="p-3 text-center font-mono font-bold text-[#4A1525] tabular-nums">
                        {formatCurrency(pr.finalPrice)}
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td className="p-3 text-xs font-bold text-slate-600">الضمان</td>
                  {products.map((p) => (
                    <td key={p.id} className="p-3 text-center text-xs">
                      {p.warranty || '—'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 text-xs font-bold text-slate-600">التوفر</td>
                  {products.map((p) => (
                    <td key={p.id} className="p-3 text-center text-xs">
                      {p.stock_quantity > 0 ? `متوفر (${p.stock_quantity})` : 'غير متوفر'}
                    </td>
                  ))}
                </tr>
                {specKeys.map((key) => (
                  <tr key={key}>
                    <td className="p-3 text-xs font-bold text-slate-600">{key}</td>
                    {products.map((p) => {
                      const found = getVisibleProductSpecs(p).find((s) => s.key === key);
                      return (
                        <td key={p.id} className="p-3 text-center text-xs">
                          {found?.value || '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr>
                  <td className="p-3 text-xs font-bold text-slate-600">إجراء</td>
                  {products.map((p) => (
                    <td key={p.id} className="p-3 text-center">
                      <button
                        type="button"
                        disabled={p.stock_quantity <= 0}
                        onClick={() => onAddToCart(p)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#4A1525] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#6B1D34] disabled:opacity-50 cursor-pointer"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" />
                        <span>أضف للسلة</span>
                      </button>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
