import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type {
  AuthSession,
  Branch,
  CartItem,
  Category,
  Governorate,
  Offer,
  Product,
  ProductVariant,
  StoreSettings,
} from './types';
import {
  extractCategoryImageOverrides,
  getCategoryCardImageUrl,
  getDefaultStoreSettings,
  resolveStoreCategories,
} from './lib/brand';
import { readCatalogCache, writeCatalogCache } from './lib/catalogCache';
import { fetchPublicCatalog, fetchStorePulse, supabase } from './lib/supabase';
import { broadcastCatalogInvalidation, subscribeCatalogSync } from './lib/realtimeSync';
import { filterAndSortProducts, type ProductSortKey } from './lib/storeFilters';
import { TopCategoryBar } from './components/TopCategoryBar';
import { StoreHeader } from './components/StoreHeader';
import { HeaderBannerCarousel } from './components/HeaderBannerCarousel';
import { BridesShelfHero } from './components/BridesShelfHero';
import { PromoCountdownBanner } from './components/PromoCountdownBanner';
import { PromoOffersStrip } from './components/PromoOffersStrip';
import { CategoryCarousel } from './components/CategoryCarousel';
import { StorefrontCatalog } from './components/StorefrontCatalog';
import { ProductDetailModal } from './components/ProductDetailModal';
import { CompareModal } from './components/CompareModal';
import { CartDrawer } from './components/CartDrawer';
import { EasyKashReturnBanner } from './components/EasyKashReturnBanner';
import { FloatingWhatsAppButton } from './components/FloatingWhatsAppButton';
import { Footer } from './components/Footer';
import { OfflineIndicator } from './components/PWAInstallButton';
import { AdminLoginModal } from './components/admin/AdminLoginModal';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { ImageUploadField } from './components/admin/ImageUploadField';

const CART_STORAGE_KEY = 'aya_salah_gallery_cart_v1';

export default function App() {
  const [settings, setSettings] = useState<StoreSettings>(() => getDefaultStoreSettings());
  const [categories, setCategories] = useState<Category[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [governorates, setGovernorates] = useState<Governorate[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | 'all'>('all');
  const [selectedBranchId, setSelectedBranchId] = useState<string | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<ProductSortKey>('default');
  const [discountedOnly, setDiscountedOnly] = useState(false);

  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Admin auth session strictly held in React memory (never persisted to localStorage)
  const [adminSession, setAdminSession] = useState<AuthSession | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [editingCategoryImage, setEditingCategoryImage] = useState<Category | null>(null);

  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
    } catch {
      // ignore quota errors
    }
  }, [cartItems]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2400);
  };

  const applySnapshot = useCallback(
    (snap: {
      settings: StoreSettings;
      categories: Category[];
      branches: Branch[];
      products: Product[];
      offers: Offer[];
      governorates: Governorate[];
    }) => {
      setSettings(snap.settings);
      setCategories(snap.categories);
      setBranches(snap.branches);
      setProducts(snap.products);
      setOffers(snap.offers);
      setGovernorates(snap.governorates);
    },
    []
  );

  const loadCatalog = useCallback(
    async (force = false) => {
      try {
        const cached = await readCatalogCache();
        if (cached) {
          applySnapshot(cached);
          setLoading(false);
        }

        const remotePulse = await fetchStorePulse();
        const shouldFetchFresh =
          force || !cached || !remotePulse || remotePulse.seq !== cached.pulse;

        if (shouldFetchFresh) {
          const fresh = await fetchPublicCatalog(remotePulse?.seq);
          applySnapshot(fresh);
          await writeCatalogCache(fresh);
        }
      } catch {
        // Keep cached or default UI if offline
      } finally {
        setLoading(false);
      }
    },
    [applySnapshot]
  );

  useEffect(() => {
    void loadCatalog(false);
    const unsubscribe = subscribeCatalogSync(() => {
      void loadCatalog(true);
    });
    return unsubscribe;
  }, [loadCatalog]);

  useEffect(() => {
    if (products.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('product');
    const hashMatch = window.location.hash.match(/product=([^&]+)/);
    const targetId = fromQuery || (hashMatch ? decodeURIComponent(hashMatch[1]) : '');
    if (targetId) {
      const match = products.find(
        (p) => p.id === targetId || (p.product_code && p.product_code === targetId)
      );
      if (match) setActiveProduct(match);
    }
  }, [products]);

  const categoryImageOverrides = useMemo(
    () => extractCategoryImageOverrides(settings),
    [settings]
  );

  const storeCategories = useMemo(
    () => resolveStoreCategories(categories),
    [categories]
  );

  const filteredProducts = useMemo(
    () =>
      filterAndSortProducts(products, offers, {
        categoryId: selectedCategoryId,
        branchId: selectedBranchId,
        searchQuery,
        sortBy,
        discountedOnly,
      }),
    [products, offers, selectedCategoryId, selectedBranchId, searchQuery, sortBy, discountedOnly]
  );

  const comparedProducts = useMemo(
    () => products.filter((p) => compareIds.includes(p.id)),
    [products, compareIds]
  );

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const handleAddToCart = (product: Product, variant: ProductVariant | null = null) => {
    const key = `${product.id}::${variant?.id || 'default'}`;
    setCartItems((prev) => {
      const existing = prev.find((i) => i.key === key);
      if (existing) {
        return prev.map((i) => (i.key === key ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [...prev, { key, product, variant, quantity: 1 }];
    });
    showToast(`تمت إضافة "${product.name}" إلى السلة`);
  };

  const handleToggleCompare = (product: Product) => {
    setCompareIds((prev) => {
      if (prev.includes(product.id)) {
        return prev.filter((id) => id !== product.id);
      }
      if (prev.length >= 4) {
        showToast('يمكنك مقارنة حتى 4 منتجات في نفس الوقت');
        return prev;
      }
      return [...prev, product.id];
    });
  };

  const scrollToCatalog = () => {
    const el = document.getElementById('catalog');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  const handleOpenAdmin = () => {
    if (adminSession) {
      setDashboardOpen(true);
    } else {
      setLoginOpen(true);
    }
  };

  const handleSaveCategoryCardImage = async (catId: string, url: string) => {
    const cleanUrl = url.trim();
    if (cleanUrl.startsWith('data:') || cleanUrl.startsWith('blob:')) {
      showToast('لا يُسمح بحفظ صور base64 أو blob، استخدم رفع ImgBB أو رابط صورة خارجي.');
      return;
    }
    const nextMap = { ...categoryImageOverrides };
    if (cleanUrl) nextMap[catId] = cleanUrl;
    else delete nextMap[catId];
    const existingPm = (settings.payment_methods || {}) as Record<string, unknown>;
    const { error } = await supabase
      .from('store_settings')
      .update({
        payment_methods: {
          ...existingPm,
          __category_images__: nextMap,
        },
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
    if (error) {
      showToast(`تعذر حفظ صورة القسم: ${error.message}`);
      return;
    }
    broadcastCatalogInvalidation();
    await loadCatalog(true);
    showToast('تم تحديث صورة القسم بنجاح.');
  };

  const handleSelectCategoryAndScroll = (catId: string) => {
    setSelectedCategoryId(catId);
    setSelectedBranchId('all');
    setDiscountedOnly(false);
    scrollToCatalog();
  };

  return (
    <div className="min-h-screen bg-[#FAF7F5] text-[#1F1216]">
      <PromoCountdownBanner
        settings={settings}
        offers={offers}
        onShopOffers={() => {
          setSelectedCategoryId('all');
          setSelectedBranchId('all');
          setDiscountedOnly(true);
          scrollToCatalog();
        }}
      />

      <StoreHeader
        settings={settings}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        cartCount={cartCount}
        compareCount={compareIds.length}
        onOpenCart={() => setCartOpen(true)}
        onOpenCompare={() => setCompareOpen(true)}
        onOpenAdmin={handleOpenAdmin}
        isAdminLoggedIn={Boolean(adminSession)}
      />

      <TopCategoryBar
        categories={storeCategories}
        selectedCategoryId={selectedCategoryId}
        discountedOnly={discountedOnly}
        onSelectCategory={handleSelectCategoryAndScroll}
        onSelectOffers={() => {
          setSelectedCategoryId('all');
          setSelectedBranchId('all');
          setDiscountedOnly(true);
          scrollToCatalog();
        }}
      />

      <main>
        <HeaderBannerCarousel settings={settings} />

        <BridesShelfHero settings={settings} onScrollToCatalog={scrollToCatalog} />

        <PromoOffersStrip
          offers={offers}
          onFilterDiscounted={() => {
            setDiscountedOnly(true);
            scrollToCatalog();
          }}
        />

        <CategoryCarousel
          categories={storeCategories}
          products={products}
          selectedCategoryId={selectedCategoryId}
          discountedOnly={discountedOnly}
          categoryImageOverrides={categoryImageOverrides}
          isAdminLoggedIn={Boolean(adminSession)}
          onSelectCategory={handleSelectCategoryAndScroll}
          onEditCategoryImage={(cat) => setEditingCategoryImage(cat)}
        />

        <StorefrontCatalog
          settings={settings}
          products={filteredProducts}
          allProductsCount={products.length}
          categories={storeCategories}
          branches={branches}
          offers={offers}
          selectedCategoryId={selectedCategoryId}
          selectedBranchId={selectedBranchId}
          sortBy={sortBy}
          discountedOnly={discountedOnly}
          compareIds={compareIds}
          loading={loading}
          onBranchChange={setSelectedBranchId}
          onSortChange={setSortBy}
          onToggleDiscountedOnly={() => setDiscountedOnly((v) => !v)}
          onClearFilters={() => {
            setSelectedCategoryId('all');
            setSelectedBranchId('all');
            setSearchQuery('');
            setDiscountedOnly(false);
            setSortBy('default');
          }}
          onOpenProduct={setActiveProduct}
          onAddToCart={handleAddToCart}
          onToggleCompare={handleToggleCompare}
          onOpenAdmin={handleOpenAdmin}
        />
      </main>

      <Footer settings={settings} onOpenAdmin={handleOpenAdmin} />
      <FloatingWhatsAppButton settings={settings} />
      <OfflineIndicator />

      {toast && (
        <div className="fixed bottom-20 left-1/2 z-[80] -translate-x-1/2 rounded-xl border border-[#D97706]/50 bg-[#4A1525] px-5 py-2.5 text-xs font-bold text-white shadow-xl whitespace-nowrap">
          {toast}
        </div>
      )}

      {/* Quick Category Image Edit Modal for Admins */}
      {editingCategoryImage && adminSession && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-md rounded-2xl border border-[#E7DED8] bg-white p-5 shadow-2xl">
            <button
              type="button"
              onClick={() => setEditingCategoryImage(null)}
              aria-label="إغلاق"
              className="absolute left-3 top-3 rounded-lg p-1.5 text-[#5C474E] hover:bg-[#FAF7F5] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
            <h3 className="font-display text-base font-extrabold text-[#4A1525] mb-3">
              تعديل صورة قسم: {editingCategoryImage.name}
            </h3>
            <ImageUploadField
              label="صورة القسم (ImgBB أو رابط)"
              value={getCategoryCardImageUrl(editingCategoryImage, categoryImageOverrides)}
              sessionToken={adminSession.token}
              onChange={(url) => void handleSaveCategoryCardImage(editingCategoryImage.id, url)}
            />
          </div>
        </div>
      )}

      <ProductDetailModal
        product={activeProduct}
        categories={categories}
        branches={branches}
        offers={offers}
        isCompared={activeProduct ? compareIds.includes(activeProduct.id) : false}
        onClose={() => setActiveProduct(null)}
        onAddToCart={(p, v) => {
          handleAddToCart(p, v);
          setActiveProduct(null);
        }}
        onToggleCompare={handleToggleCompare}
      />

      <CompareModal
        open={compareOpen}
        products={comparedProducts}
        categories={categories}
        branches={branches}
        offers={offers}
        onClose={() => setCompareOpen(false)}
        onRemove={(id) => setCompareIds((prev) => prev.filter((x) => x !== id))}
        onAddToCart={(p) => handleAddToCart(p, null)}
      />

      <CartDrawer
        open={cartOpen}
        items={cartItems}
        settings={settings}
        categories={categories}
        branches={branches}
        offers={offers}
        governorates={governorates}
        onClose={() => setCartOpen(false)}
        onUpdateQty={(key, qty) =>
          setCartItems((prev) => prev.map((i) => (i.key === key ? { ...i, quantity: qty } : i)))
        }
        onRemoveItem={(key) => setCartItems((prev) => prev.filter((i) => i.key !== key))}
        onClearCart={() => setCartItems([])}
      />

      <EasyKashReturnBanner />

      <AdminLoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSuccess={(session) => {
          setAdminSession(session);
          setDashboardOpen(true);
        }}
      />

      {dashboardOpen && adminSession && (
        <AdminDashboard
          session={adminSession}
          settings={settings}
          categories={categories}
          branches={branches}
          products={products}
          offers={offers}
          governorates={governorates}
          onClose={() => setDashboardOpen(false)}
          onLogout={() => {
            setAdminSession(null);
            setDashboardOpen(false);
          }}
          onRefreshCatalog={() => loadCatalog(true)}
        />
      )}
    </div>
  );
}
