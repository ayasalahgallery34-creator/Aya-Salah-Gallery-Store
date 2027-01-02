import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Heart, Package, ShoppingBag, X } from 'lucide-react';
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
  extractPromoMarqueeConfig,
  getCategoryCardImageUrl,
  getDefaultStoreSettings,
  isValidHttpsImageUrl,
  resolveStoreCategories,
} from './lib/brand';
import { readCatalogCache, writeCatalogCache } from './lib/catalogCache';
import {
  extractRpcError,
  fetchPublicCatalog,
  fetchStorePulse,
  loadLatestPaymentMethodsMap,
  mergeNestedMetaKeys,
  supabase,
} from './lib/supabase';
import { broadcastCatalogInvalidation, subscribeCatalogSync } from './lib/realtimeSync';
import { filterAndSortProducts, type ProductSortKey } from './lib/storeFilters';
import { computeEffectivePrice, formatCurrency } from './lib/pricing';
import { getPrimaryProductImage } from './lib/productMedia';
import { TopCategoryBar } from './components/TopCategoryBar';
import { StoreHeader } from './components/StoreHeader';
import { HeaderBannerCarousel } from './components/HeaderBannerCarousel';
import { StoreTrustStrip, BottomTrustCards } from './components/BridesShelfHero';
import { PromoCountdownBanner } from './components/PromoCountdownBanner';
import { PromoMarqueeStrip } from './components/PromoMarqueeStrip';
import { PromoOffersStrip } from './components/PromoOffersStrip';
import { CategoryCarousel } from './components/CategoryCarousel';
import { StorefrontCatalog } from './components/StorefrontCatalog';
import { ProductDetailPage } from './components/ProductDetailPage';
import { CompareModal } from './components/CompareModal';
import { CartDrawer } from './components/CartDrawer';
import { DirectBuyModal, type DirectBuyTarget } from './components/DirectBuyModal';
import { PaymentResultPage } from './components/PaymentResultPage';
import { FloatingWhatsAppButton } from './components/FloatingWhatsAppButton';
import { Footer } from './components/Footer';
import { OfflineIndicator } from './components/PWAInstallButton';
import { AdminLoginModal } from './components/admin/AdminLoginModal';
import { ImageUploadField } from './components/admin/ImageUploadField';

const AdminDashboard = lazy(() =>
  import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);

const CART_STORAGE_KEY = 'aya_salah_gallery_cart_v1';
const WISHLIST_STORAGE_KEY = 'aya_salah_gallery_wishlist_v1';
const NAV_STATE_STORAGE_KEY = 'aya_salah_gallery_nav_state_v1';
const SCROLL_STATE_STORAGE_KEY = 'aya_salah_gallery_scroll_v1';
const ADMIN_SESSION_STORAGE_KEY = 'aya_salah_gallery_admin_session_v1';

function readSavedAdminSession(): AuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ADMIN_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed || typeof parsed !== 'object' || !parsed.token) {
      window.sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
      return null;
    }
    if (parsed.expires_at && Date.parse(String(parsed.expires_at)) <= Date.now()) {
      window.sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isAdminHash(): boolean {
  if (typeof window === 'undefined') return false;
  return /^#admin(\/|$)/i.test(window.location.hash || '');
}

interface SavedNavState {
  selectedCategoryId?: string | 'all';
  selectedBranchId?: string | 'all';
  searchQuery?: string;
  sortBy?: ProductSortKey;
  discountedOnly?: boolean;
  activeProductId?: string | null;
}

const VALID_SORT_KEYS: ProductSortKey[] = [
  'default',
  'newest',
  'price_asc',
  'price_desc',
  'discounted',
];

function readSavedNavState(): SavedNavState {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(NAV_STATE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SavedNavState;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function readInitialNavState(): SavedNavState {
  const saved = readSavedNavState();
  if (typeof window === 'undefined') return saved;
  try {
    const params = new URLSearchParams(window.location.search);
    const urlCat = params.get('category');
    const urlOffers = params.get('offers');
    const urlSort = params.get('sort') as ProductSortKey | null;
    return {
      selectedCategoryId: urlCat || saved.selectedCategoryId || 'all',
      selectedBranchId: saved.selectedBranchId || 'all',
      searchQuery: typeof saved.searchQuery === 'string' ? saved.searchQuery : '',
      sortBy:
        urlSort && VALID_SORT_KEYS.includes(urlSort)
          ? urlSort
          : saved.sortBy && VALID_SORT_KEYS.includes(saved.sortBy)
          ? saved.sortBy
          : 'default',
      discountedOnly: urlOffers === '1' ? true : Boolean(saved.discountedOnly),
      activeProductId: saved.activeProductId || null,
    };
  } catch {
    return saved;
  }
}

function readSavedScrollY(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.sessionStorage.getItem(SCROLL_STATE_STORAGE_KEY);
    if (!raw) return 0;
    const val = Number(raw);
    return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
  } catch {
    return 0;
  }
}

export default function App() {
  const initialNavRef = useRef<SavedNavState | null>(null);
  if (initialNavRef.current === null) {
    initialNavRef.current = readInitialNavState();
  }
  const initialScrollRef = useRef<number>(readSavedScrollY());
  const didRestoreScrollRef = useRef<boolean>(false);

  const [settings, setSettings] = useState<StoreSettings>(() => getDefaultStoreSettings());
  const [categories, setCategories] = useState<Category[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [governorates, setGovernorates] = useState<Governorate[]>([]);
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | 'all'>(
    () => initialNavRef.current?.selectedCategoryId || 'all'
  );
  const [selectedBranchId, setSelectedBranchId] = useState<string | 'all'>(
    () => initialNavRef.current?.selectedBranchId || 'all'
  );
  const [searchQuery, setSearchQuery] = useState<string>(
    () => initialNavRef.current?.searchQuery || ''
  );
  const [sortBy, setSortBy] = useState<ProductSortKey>(
    () => initialNavRef.current?.sortBy || 'default'
  );
  const [discountedOnly, setDiscountedOnly] = useState<boolean>(
    () => Boolean(initialNavRef.current?.discountedOnly)
  );

  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [directBuyTarget, setDirectBuyTarget] = useState<DirectBuyTarget | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Tab-scoped admin session persisted across reloads in sessionStorage (cleared on tab close or logout)
  const [adminSession, setAdminSession] = useState<AuthSession | null>(() => readSavedAdminSession());
  const [loginOpen, setLoginOpen] = useState<boolean>(
    () => isAdminHash() && !readSavedAdminSession()
  );
  const [dashboardOpen, setDashboardOpen] = useState<boolean>(
    () => isAdminHash() && Boolean(readSavedAdminSession())
  );
  const [editingCategoryImage, setEditingCategoryImage] = useState<Category | null>(null);

  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((i): i is CartItem => Boolean(i && i.key && i.product && i.product.id))
        .map((i) => ({
          ...i,
          quantity: Math.max(1, Math.round(Number(i.quantity) || 1)),
        }));
    } catch (err) {
      console.error('[cart] failed to restore cart:', (err as Error).message);
      return [];
    }
  });

  const [wishlistIds, setWishlistIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(WISHLIST_STORAGE_KEY);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(wishlistIds));
    } catch {
      // ignore quota errors
    }
  }, [wishlistIds]);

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
    async (force = false): Promise<string | null> => {
      let hasCached = false;
      try {
        if (!force) {
          const cached = await readCatalogCache();
          if (cached) {
            hasCached = true;
            applySnapshot(cached);
            setLoading(false);
            setCatalogError(null);
          }

          const remotePulse = await fetchStorePulse();
          const shouldFetchFresh =
            !cached || !remotePulse || remotePulse.seq !== cached.pulse;

          if (shouldFetchFresh) {
            const fresh = await fetchPublicCatalog(remotePulse?.seq);
            applySnapshot(fresh);
            setCatalogError(null);
            await writeCatalogCache(fresh);
          }
        } else {
          const remotePulse = await fetchStorePulse();
          const fresh = await fetchPublicCatalog(remotePulse?.seq);
          applySnapshot(fresh);
          setCatalogError(null);
          await writeCatalogCache(fresh);
        }
        return null;
      } catch (err) {
        const msg = (err as Error).message || 'تعذر تحميل بيانات المتجر';
        console.error('[catalog] loadCatalog error:', msg);
        if (!hasCached && !force) {
          setCatalogError(msg);
        }
        if (force) showToast(msg);
        return msg;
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
    const syncProductFromUrl = (ev?: PopStateEvent) => {
      if (products.length === 0) return;
      const params = new URLSearchParams(window.location.search);
      const fromQuery = params.get('product');
      const hashMatch = window.location.hash.match(/product=([^&]+)/);
      const explicitTarget = fromQuery || (hashMatch ? decodeURIComponent(hashMatch[1]) : '');
      const isPop = Boolean(ev);
      if (isPop && !explicitTarget && initialNavRef.current) {
        initialNavRef.current.activeProductId = null;
      }
      const targetId =
        explicitTarget || (!isPop ? initialNavRef.current?.activeProductId || '' : '');
      if (targetId) {
        const match = products.find(
          (p) => p.id === targetId || (p.product_code && p.product_code === targetId)
        );
        setActiveProduct(match || null);
      } else {
        setActiveProduct(null);
      }
    };
    const syncAdminFromHash = () => {
      if (isAdminHash()) {
        const currentSession = adminSession || readSavedAdminSession();
        if (currentSession) {
          if (!adminSession) setAdminSession(currentSession);
          setDashboardOpen(true);
          setLoginOpen(false);
        } else {
          setDashboardOpen(false);
          setLoginOpen(true);
        }
      }
    };
    syncProductFromUrl();
    syncAdminFromHash();
    window.addEventListener('popstate', syncProductFromUrl);
    window.addEventListener('hashchange', syncAdminFromHash);
    return () => {
      window.removeEventListener('popstate', syncProductFromUrl);
      window.removeEventListener('hashchange', syncAdminFromHash);
    };
  }, [products, adminSession]);

  // Persist current route/view/filter state across reloads (never touches auth or cart)
  useEffect(() => {
    if (typeof window === 'undefined' || loading) return;
    try {
      const payload: SavedNavState = {
        selectedCategoryId,
        selectedBranchId,
        searchQuery,
        sortBy,
        discountedOnly,
        activeProductId: activeProduct ? activeProduct.product_code || activeProduct.id : null,
      };
      window.sessionStorage.setItem(NAV_STATE_STORAGE_KEY, JSON.stringify(payload));

      // Keep shareable/reloadable URL params in sync while preserving ?product and #admin/... hash
      const url = new URL(window.location.href);
      if (selectedCategoryId && selectedCategoryId !== 'all') {
        url.searchParams.set('category', selectedCategoryId);
      } else {
        url.searchParams.delete('category');
      }
      if (discountedOnly) url.searchParams.set('offers', '1');
      else url.searchParams.delete('offers');
      if (sortBy && sortBy !== 'default') url.searchParams.set('sort', sortBy);
      else url.searchParams.delete('sort');
      if (activeProduct) {
        url.searchParams.set('product', activeProduct.product_code || activeProduct.id);
      }

      if (url.toString() !== window.location.href) {
        window.history.replaceState(window.history.state, '', url.toString());
      }
    } catch {
      // ignore storage/history restrictions
    }
  }, [loading, selectedCategoryId, selectedBranchId, searchQuery, sortBy, discountedOnly, activeProduct]);

  // Track and restore scroll position safely across F5 / refresh
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prevRestoration = window.history.scrollRestoration;
    try {
      window.history.scrollRestoration = 'manual';
    } catch {
      // ignore unsupported browsers
    }

    let rafId = 0;
    const saveScroll = () => {
      try {
        window.sessionStorage.setItem(
          SCROLL_STATE_STORAGE_KEY,
          String(Math.max(0, Math.round(window.scrollY || 0)))
        );
      } catch {
        // ignore quota errors
      }
    };
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        saveScroll();
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', saveScroll);
    window.addEventListener('beforeunload', saveScroll);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', saveScroll);
      window.removeEventListener('beforeunload', saveScroll);
      try {
        window.history.scrollRestoration = prevRestoration;
      } catch {
        // ignore
      }
    };
  }, []);

  useEffect(() => {
    if (didRestoreScrollRef.current) return;
    if (loading) return;
    didRestoreScrollRef.current = true;
    const targetY = initialScrollRef.current;
    if (targetY <= 0) return;

    const applyScroll = () => {
      window.scrollTo({ top: targetY, behavior: 'auto' });
    };
    const raf = window.requestAnimationFrame(applyScroll);
    const timer = window.setTimeout(applyScroll, 180);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [loading]);

  // Keep persisted cart product snapshots synced with live Supabase catalog & stock
  useEffect(() => {
    if (products.length === 0) return;
    setCartItems((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next = prev.map((item) => {
        const live = products.find((p) => p.id === item.product.id);
        if (!live) {
          if (item.product.is_active !== false) {
            changed = true;
            return { ...item, product: { ...item.product, is_active: false } };
          }
          return item;
        }
        const stockNum = Number(live.stock_quantity ?? 0);
        const clampedQty =
          Number.isFinite(stockNum) && stockNum > 0
            ? Math.min(item.quantity, stockNum)
            : item.quantity;
        if (
          clampedQty !== item.quantity ||
          live.sale_price !== item.product.sale_price ||
          live.stock_quantity !== item.product.stock_quantity ||
          live.updated_at !== item.product.updated_at
        ) {
          changed = true;
          return { ...item, product: live, quantity: clampedQty };
        }
        return item;
      });
      return changed ? next : prev;
    });
  }, [products]);

  const handleOpenProductPage = useCallback((product: Product) => {
    setActiveProduct(product);
    if (initialNavRef.current) {
      initialNavRef.current.activeProductId = product.product_code || product.id;
    }
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('product', product.product_code || product.id);
      window.history.pushState({ productId: product.id }, '', url.toString());
    }
  }, []);

  const handleCloseProductPage = useCallback(() => {
    setActiveProduct(null);
    if (initialNavRef.current) {
      initialNavRef.current.activeProductId = null;
    }
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('product');
      window.history.pushState({}, '', url.toString());
    }
  }, []);

  const handleToggleWishlist = useCallback((productId: string) => {
    setWishlistIds((prev) => {
      const exists = prev.includes(productId);
      const next = exists ? prev.filter((id) => id !== productId) : [...prev, productId];
      showToast(exists ? 'تمت الإزالة من المفضلة' : 'تمت الإضافة إلى المفضلة');
      return next;
    });
  }, []);

  const categoryImageOverrides = useMemo(
    () => extractCategoryImageOverrides(settings),
    [settings]
  );

  const promoMarquee = useMemo(
    () => extractPromoMarqueeConfig(settings),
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

  const wishlistedProducts = useMemo(
    () => products.filter((p) => wishlistIds.includes(p.id)),
    [products, wishlistIds]
  );

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const handleAddToCart = (
    product: Product,
    variant: ProductVariant | null = null,
    qty = 1
  ) => {
    const stockNum = Number(product.stock_quantity ?? 0);
    if (Number.isFinite(stockNum) && stockNum <= 0) {
      showToast(`عذراً، "${product.name}" نفدت كميته حالياً`);
      return;
    }
    const safeQty = Math.max(1, Math.round(qty || 1));
    const key = `${product.id}::${variant?.id || 'default'}`;
    let clampedWarning = false;
    setCartItems((prev) => {
      const existing = prev.find((i) => i.key === key);
      if (existing) {
        const desired = existing.quantity + safeQty;
        const finalQty =
          Number.isFinite(stockNum) && stockNum > 0 ? Math.min(desired, stockNum) : desired;
        if (finalQty < desired) clampedWarning = true;
        return prev.map((i) =>
          i.key === key ? { ...i, product, variant: variant ?? i.variant, quantity: finalQty } : i
        );
      }
      const finalQty =
        Number.isFinite(stockNum) && stockNum > 0 ? Math.min(safeQty, stockNum) : safeQty;
      if (finalQty < safeQty) clampedWarning = true;
      return [...prev, { key, product, variant, quantity: finalQty }];
    });
    showToast(
      clampedWarning
        ? `تمت إضافة الحد المتاح بالمخزون (${stockNum}) من "${product.name}"`
        : `تمت إضافة "${product.name}" إلى السلة`
    );
  };

  const handleBuyNow = (
    product: Product,
    variant: ProductVariant | null = null,
    qty = 1
  ) => {
    const stockNum = Number(product.stock_quantity ?? 0);
    if (Number.isFinite(stockNum) && stockNum <= 0) {
      showToast(`عذراً، "${product.name}" نفدت كميته حالياً`);
      return;
    }
    setDirectBuyTarget({ product, variant, initialQuantity: qty });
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
      showToast('لا يُسمح بحفظ صور base64 أو blob، استخدم رفع الصورة أو رابط HTTPS.');
      return;
    }
    if (cleanUrl && !isValidHttpsImageUrl(cleanUrl)) {
      showToast('يجب أن يكون رابط الصورة رابط HTTPS صالحاً.');
      return;
    }

    const dbCat = categories.find((c) => c.id === catId || c.slug === catId);
    const currentSaved = (categoryImageOverrides[catId] || (dbCat ? categoryImageOverrides[dbCat.id] : '') || '').trim();
    if (currentSaved === cleanUrl) {
      return; // No-op guard: never write or bump store_pulse when unchanged
    }

    const nextMap = { ...categoryImageOverrides };
    if (cleanUrl) {
      nextMap[catId] = cleanUrl;
      if (dbCat) nextMap[dbCat.id] = cleanUrl;
    } else {
      delete nextMap[catId];
      if (dbCat) delete nextMap[dbCat.id];
    }
    if (!adminSession?.token) {
      showToast('انتهت الجلسة، يرجى تسجيل الدخول كمدير أولاً.');
      return;
    }
    const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
    const livePm = await loadLatestPaymentMethodsMap(localPm);
    const updatedPaymentMethods = mergeNestedMetaKeys(livePm, localPm, {
      __category_images__: nextMap,
    });
    const { data: rpcData, error: settingsErr } = await supabase.rpc('admin_update_settings', {
      p_token: adminSession.token,
      p_data: {
        payment_methods: updatedPaymentMethods,
        updated_at: new Date().toISOString(),
      },
    });
    const rpcLogicErr = extractRpcError(rpcData);
    if (settingsErr || rpcLogicErr) {
      const msg =
        settingsErr?.message ||
        rpcLogicErr ||
        'تعذر حفظ صورة القسم في قاعدة البيانات';
      showToast(`تعذر حفظ صورة القسم: ${msg}`);
      return;
    }
    broadcastCatalogInvalidation({ notifySameTab: false });
    const refreshErr = await loadCatalog(true);
    if (refreshErr) {
      showToast(`تم الحفظ لكن تعذر تحديث العرض: ${refreshErr}`);
      return;
    }
    showToast('تم حفظ صورة القسم في قاعدة البيانات بنجاح.');
  };

  const handleSelectCategoryAndScroll = (catId: string) => {
    setSelectedCategoryId(catId);
    setSelectedBranchId('all');
    setDiscountedOnly(false);
    scrollToCatalog();
  };

  if (
    typeof window !== 'undefined' &&
    window.location.pathname.replace(/\/+$/, '') === '/payment-result'
  ) {
    return <PaymentResultPage />;
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#FAF7F5] text-[#1F1216]">
      {!activeProduct && promoMarquee.enabled && promoMarquee.phrases.length > 0 && (
        <PromoMarqueeStrip
          phrases={promoMarquee.phrases}
          speedSeconds={promoMarquee.speed_seconds}
          visibilityMode={promoMarquee.visibility_mode}
          durationSeconds={promoMarquee.duration_seconds}
          variant="global"
        />
      )}

      <PromoOffersStrip
        offers={offers}
        onFilterDiscounted={() => {
          setSelectedCategoryId('all');
          setSelectedBranchId('all');
          setDiscountedOnly(true);
          scrollToCatalog();
        }}
      />

      <StoreHeader
        settings={settings}
        categories={storeCategories}
        selectedCategoryId={selectedCategoryId}
        discountedOnly={discountedOnly}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSelectCategory={handleSelectCategoryAndScroll}
        onSelectOffers={() => {
          setSelectedCategoryId('all');
          setSelectedBranchId('all');
          setDiscountedOnly(true);
          scrollToCatalog();
        }}
        onClearFilters={() => {
          setSelectedCategoryId('all');
          setSelectedBranchId('all');
          setSearchQuery('');
          setDiscountedOnly(false);
          setSortBy('default');
        }}
        cartCount={cartCount}
        compareCount={compareIds.length}
        wishlistCount={wishlistIds.length}
        onOpenCart={() => setCartOpen(true)}
        onOpenCompare={() => setCompareOpen(true)}
        onOpenWishlist={() => setWishlistOpen(true)}
        onOpenAdmin={handleOpenAdmin}
        isAdminLoggedIn={Boolean(adminSession)}
      />

      {catalogError && !loading && (
        <div
          role="alert"
          className="mx-auto max-w-7xl px-4 pt-4 sm:px-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 shadow-xs">
            <span>{catalogError}</span>
            <button
              type="button"
              onClick={() => {
                setCatalogError(null);
                setLoading(true);
                void loadCatalog(true);
              }}
              className="shrink-0 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-4 py-2 text-xs font-bold text-white transition hover:brightness-110 cursor-pointer"
            >
              إعادة المحاولة
            </button>
          </div>
        </div>
      )}

      {activeProduct ? (
        <main className="w-full max-w-full min-w-0">
          <ProductDetailPage
            product={activeProduct}
            settings={settings}
            categories={storeCategories}
            branches={branches}
            offers={offers}
            isCompared={compareIds.includes(activeProduct.id)}
            isWishlisted={wishlistIds.includes(activeProduct.id)}
            onBack={handleCloseProductPage}
            onAddToCart={handleAddToCart}
            onBuyNow={handleBuyNow}
            onToggleCompare={handleToggleCompare}
            onToggleWishlist={handleToggleWishlist}
          />
        </main>
      ) : (
        <main className="w-full max-w-full min-w-0">
          <HeaderBannerCarousel settings={settings} />

          <TopCategoryBar
            categories={storeCategories}
            selectedCategoryId={selectedCategoryId}
            discountedOnly={discountedOnly}
            onSelectCategory={handleSelectCategoryAndScroll}
            onSelectAll={() => {
              setSelectedCategoryId('all');
              setSelectedBranchId('all');
              setDiscountedOnly(false);
              scrollToCatalog();
            }}
            onSelectOffers={() => {
              setSelectedCategoryId('all');
              setSelectedBranchId('all');
              setDiscountedOnly(true);
              scrollToCatalog();
            }}
          />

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

          <StoreTrustStrip settings={settings} />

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
            wishlistIds={wishlistIds}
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
            onOpenProduct={handleOpenProductPage}
            onBuyNow={(p, v) => handleBuyNow(p, v, 1)}
            onAddToCart={(p, v) => handleAddToCart(p, v, 1)}
            onToggleCompare={handleToggleCompare}
            onToggleWishlist={handleToggleWishlist}
            onOpenAdmin={handleOpenAdmin}
          />

          <BottomTrustCards />
        </main>
      )}

      <Footer
        settings={settings}
        categories={storeCategories}
        onOpenAdmin={handleOpenAdmin}
        onSelectCategory={handleSelectCategoryAndScroll}
        onSelectOffers={() => {
          setSelectedCategoryId('all');
          setSelectedBranchId('all');
          setDiscountedOnly(true);
          scrollToCatalog();
        }}
        onOpenCart={() => setCartOpen(true)}
        onOpenWishlist={() => setWishlistOpen(true)}
        onGoHome={() => {
          setActiveProduct(null);
          setSelectedCategoryId('all');
          setSelectedBranchId('all');
          setDiscountedOnly(false);
          setSearchQuery('');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
      <FloatingWhatsAppButton settings={settings} hasBottomBar={Boolean(activeProduct)} />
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
              label="صورة القسم"
              value={getCategoryCardImageUrl(editingCategoryImage, categoryImageOverrides)}
              sessionToken={adminSession.token}
              onChange={(url) => void handleSaveCategoryCardImage(editingCategoryImage.id, url)}
            />
          </div>
        </div>
      )}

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

      {wishlistOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="المفضلة"
        >
          <div className="fixed inset-y-0 left-0 flex h-full w-full max-w-md flex-col border-r border-[#D6C7BE] bg-[#FAF7F5] text-[#1F1216] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#D97706]/35 bg-gradient-to-l from-[#350D19] via-[#4A1525] to-[#6B1D34] px-5 py-4 text-white">
              <div className="flex items-center gap-2">
                <Heart className="h-5 w-5 text-white" />
                <div>
                  <h2 className="font-display text-base font-extrabold text-white">المفضلة</h2>
                  <p className="text-[11px] text-white/80 tabular-nums">
                    {wishlistedProducts.length} منتج محفوظ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWishlistOpen(false)}
                aria-label="إغلاق المفضلة"
                className="rounded-lg p-1.5 text-white/90 hover:bg-white/15 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {wishlistedProducts.length === 0 ? (
                <div className="py-16 text-center">
                  <Heart className="mx-auto h-11 w-11 text-[#B8A59E]" />
                  <p className="mt-3 font-display text-base font-bold text-[#1F1216]">
                    قائمة المفضلة فارغة
                  </p>
                  <p className="mt-1 text-xs text-[#5C474E]">
                    اضغطي على أيقونة القلب في أي منتج لحفظه هنا.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {wishlistedProducts.map((p) => {
                    const img = getPrimaryProductImage(p);
                    const pricing = computeEffectivePrice(p, offers, null, categories, branches);
                    const outOfStock = Number(p.stock_quantity || 0) <= 0;
                    return (
                      <div
                        key={p.id}
                        className="flex gap-3 rounded-xl border border-[#E7DED8] bg-white p-3"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setWishlistOpen(false);
                            handleOpenProductPage(p);
                          }}
                          className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-[#E7DED8] bg-[#FAF7F5] cursor-pointer"
                        >
                          {img ? (
                            <img
                              src={img}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#D6C7BE]">
                              <Package className="h-5 w-5" />
                            </div>
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => {
                              setWishlistOpen(false);
                              handleOpenProductPage(p);
                            }}
                            className="block w-full truncate text-right font-display text-xs font-bold text-[#1F1216] hover:text-[#4A1525] cursor-pointer"
                          >
                            {p.name}
                          </button>
                          <p className="mt-1 font-mono text-xs font-bold text-[#4A1525] tabular-nums">
                            {formatCurrency(pricing.finalPrice)}
                          </p>
                          <div className="mt-2 flex items-center gap-2">
                            <button
                              type="button"
                              disabled={outOfStock}
                              onClick={() => handleAddToCart(p, null, 1)}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-gradient-to-l from-[#350D19] to-[#4A1525] px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:brightness-110 disabled:opacity-50 cursor-pointer"
                            >
                              <ShoppingBag className="h-3 w-3" />
                              <span>أضف للسلة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleWishlist(p.id)}
                              aria-label="إزالة من المفضلة"
                              className="inline-flex items-center justify-center rounded-lg border border-[#D6C7BE] p-1.5 text-[#5C474E] hover:border-[#4A1525] hover:text-[#4A1525] cursor-pointer"
                            >
                              <Heart className="h-3.5 w-3.5 fill-[#4A1525] text-[#4A1525]" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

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
          setCartItems((prev) =>
            prev.map((i) => {
              if (i.key !== key) return i;
              const stockNum = Number(i.product.stock_quantity ?? 0);
              const safeQty = Math.max(1, Math.round(Number(qty) || 1));
              const clamped =
                Number.isFinite(stockNum) && stockNum > 0 ? Math.min(safeQty, stockNum) : safeQty;
              if (clamped < safeQty) {
                showToast(`المتوفر بالمخزون ${stockNum} قطعة فقط`);
              }
              return { ...i, quantity: clamped };
            })
          )
        }
        onRemoveItem={(key) => setCartItems((prev) => prev.filter((i) => i.key !== key))}
        onClearCart={() => setCartItems([])}
      />

      <DirectBuyModal
        target={directBuyTarget}
        settings={settings}
        categories={storeCategories}
        branches={branches}
        offers={offers}
        governorates={governorates}
        onClose={() => setDirectBuyTarget(null)}
      />

      <AdminLoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSuccess={(session) => {
          try {
            window.sessionStorage.setItem(ADMIN_SESSION_STORAGE_KEY, JSON.stringify(session));
          } catch {
            // ignore storage restrictions
          }
          setAdminSession(session);
          setDashboardOpen(true);
        }}
      />

      {dashboardOpen && adminSession && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#FAF7F5] text-sm font-bold text-[#4A1525]">
              جاري تحميل لوحة التحكم...
            </div>
          }
        >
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
              try {
                window.sessionStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
              } catch {
                // ignore storage restrictions
              }
              setAdminSession(null);
              setDashboardOpen(false);
            }}
            onRefreshCatalog={() => loadCatalog(true)}
          />
        </Suspense>
      )}
    </div>
  );
}
