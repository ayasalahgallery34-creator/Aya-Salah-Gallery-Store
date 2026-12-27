import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  LogOut,
  ShoppingCart,
  FolderTree,
  Package,
  Tag,
  Truck,
  Wallet,
  BarChart3,
  Users,
  ScrollText,
  Settings,
  Plus,
  Trash2,
  Download,
  Upload,
  RefreshCw,
  Loader2,
  Save,
  CheckCheck,
  AlertCircle,
  CheckCircle2,
  Power,
  Lock,
  Bell,
  Menu,
  Copy,
  Search,
  Layers,
  Sparkles,
  FileSpreadsheet,
  Pencil,
  Image as ImageIcon,
  ImagePlus,
  ArrowRight,
  ArrowLeft,
  Printer,
} from 'lucide-react';
import type {
  ActivityLog,
  AuthSession,
  Branch,
  Category,
  Expense,
  Governorate,
  Offer,
  Order,
  OrderItem,
  OrderStatus,
  PermissionKey,
  Product,
  ProductPromoMarqueeMode,
  ProductVariant,
  StaffMember,
  StoreSettings,
} from '../../types';
import {
  extractRpcError,
  loadLatestPaymentMethodsMap as fetchLatestPaymentMethodsMap,
  mergeNestedMetaKeys,
  supabase,
} from '../../lib/supabase';
import { broadcastCatalogInvalidation } from '../../lib/realtimeSync';
import {
  DEFAULT_PROMO_MARQUEE,
  PROMO_MARQUEE_DURATION_OPTIONS,
  PROMO_MARQUEE_MODE_SPEC_KEY,
  PROMO_MARQUEE_TEXT_SPEC_KEY,
  extractCategoryImageOverrides,
  extractHeaderBanners,
  extractProductPromoMarquee,
  extractPromoBannerConfig,
  extractPromoMarqueeConfig,
  getCategoryCardImageUrl,
  getPaymentMethodConfig,
  isValidHttpsImageUrl,
  normalizeArabicText,
  normalizeDigits,
  normalizeStoreSettings,
  parsePromoMarqueeLines,
  resolveStoreCategories,
} from '../../lib/brand';
import {
  formatCurrency,
  formatVariantLabel,
  getProductBeforeDiscountPrice,
  getProductVariants,
  getVisibleProductSpecs,
  isStoreShippingStopped,
} from '../../lib/pricing';
import { getPrimaryProductImage, isSafeMediaUrl } from '../../lib/productMedia';
import { formatCairoDateTime, getPaymentMethodLabel } from '../../lib/whatsapp';
import {
  buildCatalogCsvWithBom,
  buildCatalogManifestJson,
  buildProductExtraSpecsPayload,
  downloadProductsExcelTemplate,
  downloadSamplePerCategoryExcel,
  parseProductsSpreadsheetFile,
} from '../../lib/excel';
import { ImageUploadField } from './ImageUploadField';
import { FinancialReportsTab } from './FinancialReportsTab';
import { PromoCodesPanel } from './PromoCodesPanel';
import { StaffReportPanel } from './StaffReportPanel';
import {
  STAFF_DIRECTORY_META_KEY,
  extractStaffDirectory,
  normalizeLookupCode,
} from '../../lib/promoAndStaff';
import { uploadImageViaProxy } from '../../lib/imgbb';
import {
  PRINT_PRESET_OPTIONS,
  resolvePrintPageConfig,
  triggerChromePrint,
  type PrintOrientation,
  type PrintPaperPreset,
} from '../../lib/print';
import {
  ensureUniqueProductCode,
  normalizeProductCode,
  resolveDisplayProductCode,
} from '../../lib/productCode';

interface AdminDashboardProps {
  session: AuthSession;
  settings: StoreSettings;
  categories: Category[];
  branches: Branch[];
  products: Product[];
  offers: Offer[];
  governorates: Governorate[];
  onClose: () => void;
  onLogout: () => void;
  onRefreshCatalog: () => Promise<string | null | void>;
}

type AdminTab =
  | 'orders'
  | 'categories'
  | 'products'
  | 'offers'
  | 'promocodes'
  | 'shipping'
  | 'expenses'
  | 'reports'
  | 'staff'
  | 'staffreport'
  | 'logs'
  | 'settings';

const PERMISSION_KEYS: { key: PermissionKey; label: string }[] = [
  { key: 'categories', label: 'الأقسام' },
  { key: 'branches', label: 'الفروع' },
  { key: 'products', label: 'المنتجات و Excel' },
  { key: 'offers', label: 'العروض الترويجية' },
  { key: 'orders', label: 'الأوردرات' },
  { key: 'shipping', label: 'المحافظات والشحن' },
  { key: 'expenses', label: 'المصاريف' },
  { key: 'reports', label: 'التقارير المالية' },
  { key: 'staff', label: 'الموظفين' },
  { key: 'logs', label: 'النشاط والإشعارات' },
  { key: 'settings', label: 'الإعدادات والدفع' },
];

const WARRANTY_PRESETS = [
  'ضمان عام',
  'ضمان عامين',
  'ضمان الوكيل سنتان',
  'ضمان دولي',
  'ضمان دولي عام',
  'ضمان دولي عامين',
];

const formatDbError = (err: unknown, context: string): string => {
  const e = err as {
    code?: string | null;
    message?: string | null;
    details?: string | null;
    hint?: string | null;
  } | null;
  const code = e?.code ? String(e.code).trim() : '';
  const message = e?.message ? String(e.message).trim() : '';
  const details = e?.details ? String(e.details).trim() : '';
  const hint = e?.hint ? String(e.hint).trim() : '';
  const parts: string[] = [];
  if (code) parts.push(`code=${code}`);
  if (message) parts.push(`message=${message}`);
  if (details) parts.push(`details=${details}`);
  if (hint) parts.push(`hint=${hint}`);
  const exact = parts.length > 0 ? parts.join(' | ') : 'خطأ غير متوقع';
  const lower = `${message} ${details}`.toLowerCase();
  if (
    code === '42501' ||
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('rls')
  ) {
    return `${context}: تم رفض العملية بسبب صلاحيات قاعدة البيانات (RLS) — ${exact}`;
  }
  return `${context}: ${exact}`;
};

const extractRpcRows = <T,>(raw: unknown, preferredKeys: string[] = []): T[] => {
  if (Array.isArray(raw)) return raw as T[];
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    for (const key of [...preferredKeys, 'rows', 'data', 'items']) {
      if (Array.isArray(obj[key])) return obj[key] as T[];
    }
  }
  return [];
};

const extractRpcId = (raw: unknown): string => {
  if (!raw) return '';
  if (typeof raw === 'string' || typeof raw === 'number') return String(raw);
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (obj.id) return String(obj.id);
    if (obj.data && typeof obj.data === 'object' && (obj.data as Record<string, unknown>).id) {
      return String((obj.data as Record<string, unknown>).id);
    }
    if (obj.row && typeof obj.row === 'object' && (obj.row as Record<string, unknown>).id) {
      return String((obj.row as Record<string, unknown>).id);
    }
  }
  return '';
};

type RefreshScope =
  | 'all'
  | 'orders'
  | 'expenses'
  | 'logs'
  | 'staff'
  | 'shipping'
  | 'products'
  | 'offers';

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'جديد',
  preparing: 'قيد التجهيز',
  shipped: 'تم الشحن',
  delivered: 'تم التسليم',
  cancelled: 'ملغي',
};

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  session,
  settings,
  categories,
  branches,
  products,
  offers,
  governorates,
  onClose,
  onLogout,
  onRefreshCatalog,
}) => {
  const can = useCallback(
    (perm: PermissionKey) =>
      session.permissions.includes('all') || session.permissions.includes(perm),
    [session.permissions]
  );

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode; perm: PermissionKey }[] = [
    { id: 'orders', label: 'الأوردرات', icon: <ShoppingCart className="h-4 w-4" />, perm: 'orders' },
    { id: 'categories', label: 'الأقسام والفروع والهيرو', icon: <FolderTree className="h-4 w-4" />, perm: 'categories' },
    { id: 'products', label: 'المنتجات و Excel', icon: <Package className="h-4 w-4" />, perm: 'products' },
    { id: 'offers', label: 'العروض الترويجية', icon: <Tag className="h-4 w-4" />, perm: 'offers' },
    { id: 'promocodes', label: 'أكواد الخصم', icon: <Tag className="h-4 w-4" />, perm: 'offers' },
    { id: 'shipping', label: 'المحافظات والشحن', icon: <Truck className="h-4 w-4" />, perm: 'shipping' },
    { id: 'expenses', label: 'المصاريف', icon: <Wallet className="h-4 w-4" />, perm: 'expenses' },
    { id: 'reports', label: 'التقارير والأرباح', icon: <BarChart3 className="h-4 w-4" />, perm: 'reports' },
    { id: 'staff', label: 'الموظفين', icon: <Users className="h-4 w-4" />, perm: 'staff' },
    { id: 'staffreport', label: 'تقرير الموظفين', icon: <BarChart3 className="h-4 w-4" />, perm: 'staff' },
    { id: 'logs', label: 'النشاط والإشعارات', icon: <ScrollText className="h-4 w-4" />, perm: 'logs' },
    { id: 'settings', label: 'الإعدادات والدفع', icon: <Settings className="h-4 w-4" />, perm: 'settings' },
  ];

  const allowedTabs = tabs.filter((t) => can(t.perm));
  const allowedTabIds = allowedTabs.map((t) => t.id);

  const readTabFromHash = useCallback((): AdminTab | null => {
    if (typeof window === 'undefined') return null;
    const m = window.location.hash.match(/^#admin\/([a-z]+)$/i);
    const candidate = m?.[1]?.toLowerCase() as AdminTab | undefined;
    if (candidate && allowedTabIds.includes(candidate)) {
      return candidate;
    }
    return null;
  }, [allowedTabIds.join(',')]);

  const [activeTab, setActiveTabState] = useState<AdminTab>(
    () => readTabFromHash() || allowedTabs[0]?.id || 'orders'
  );

  const setActiveTab = useCallback((tab: AdminTab) => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined') {
      const nextHash = `#admin/${tab}`;
      if (window.location.hash !== nextHash) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}${nextHash}`
        );
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.location.hash.startsWith('#admin/')) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}#admin/${activeTab}`
      );
    }
    const onHashChange = () => {
      const fromHash = readTabFromHash();
      if (fromHash) setActiveTabState(fromHash);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [activeTab, readTabFromHash]);

  const clearAdminHash = useCallback(() => {
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#admin/')) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`
      );
    }
  }, []);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [adminLoadErrors, setAdminLoadErrors] = useState<string[]>([]);
  const [headerRefreshing, setHeaderRefreshing] = useState(false);
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [orderPrintPreset, setOrderPrintPreset] = useState<PrintPaperPreset>('80mm');
  const [orderPrintCustomW, setOrderPrintCustomW] = useState(80);
  const [orderPrintCustomH, setOrderPrintCustomH] = useState(0);
  const [orderPrintOrientation, setOrderPrintOrientation] = useState<PrintOrientation>('portrait');

  const buildSettingsForm = useCallback((src: StoreSettings) => {
    const banners = extractHeaderBanners(src);
    const cod = getPaymentMethodConfig(src, 'cod');
    const vf = getPaymentMethodConfig(src, 'vodafone_cash');
    const ipa = getPaymentMethodConfig(src, 'instapay');
    const kashier = getPaymentMethodConfig(src, 'kashier');
    return {
      store_name: src.store_name,
      brand_subtitle: src.brand_subtitle,
      hero_welcome_text: src.hero_welcome_text,
      logo_url: src.logo_url,
      header_slot_1: banners.slot_1,
      header_slot_2: banners.slot_2,
      header_slot_3: banners.slot_3,
      address: src.address,
      whatsapp_number: src.whatsapp_number,
      whatsapp_intl: src.whatsapp_intl,
      facebook_url: src.facebook_url,
      instagram_url: src.instagram_url,
      free_shipping_enabled: src.free_shipping_enabled,
      free_shipping_threshold: src.free_shipping_threshold,
      // COD
      cod_enabled: Boolean(cod.enabled),
      cod_instructions: cod.instructions || '',
      cod_badge_enabled: Boolean(cod.badge_enabled),
      cod_badge: cod.badge ?? 'شحن مجاني',
      // Vodafone Cash
      vf_enabled: Boolean(vf.enabled),
      vf_account_number: vf.account_number || '',
      vf_account_name: vf.account_name || '',
      vf_instructions: vf.instructions || '',
      vf_badge_enabled: Boolean(vf.badge_enabled),
      vf_badge: vf.badge ?? 'شحن مجاني بدون حد أدنى',
      // InstaPay
      ipa_enabled: Boolean(ipa.enabled),
      ipa_account_number: ipa.account_number || '',
      ipa_account_name: ipa.account_name || '',
      ipa_instructions: ipa.instructions || '',
      ipa_badge_enabled: Boolean(ipa.badge_enabled),
      ipa_badge: ipa.badge ?? 'تحويل فوري',
      // Kashier
      kashier_enabled: Boolean(kashier.enabled),
      kashier_label: kashier.label || 'كاشير (Kashier)',
      kashier_merchant_id: kashier.merchant_id || '',
      kashier_mode: (kashier.mode === 'live' ? 'live' : 'test') as 'test' | 'live',
      kashier_customer_instructions: kashier.customer_instructions ?? kashier.instructions ?? '',
      kashier_key_note:
        kashier.key_note ||
        'تُحفظ المفاتيح السرية (API Key / Secret) على الخادم فقط في متغيرات البيئة ولا تُكتب في الواجهة.',
      kashier_badge_enabled: Boolean(kashier.badge_enabled),
      kashier_badge: kashier.badge ?? 'دفع إلكتروني آمن',
    };
  }, []);

  const codCfg = getPaymentMethodConfig(settings, 'cod');
  const vfCfg = getPaymentMethodConfig(settings, 'vodafone_cash');
  const ipaCfg = getPaymentMethodConfig(settings, 'instapay');
  const kashierCfg = getPaymentMethodConfig(settings, 'kashier');
  const easycashCfg = getPaymentMethodConfig(settings, 'easycash');

  const [settingsForm, setSettingsForm] = useState(() => buildSettingsForm(settings));
  const [savedBaselineJson, setSavedBaselineJson] = useState(() =>
    JSON.stringify(buildSettingsForm(settings))
  );
  const [currentAdminPassword, setCurrentAdminPassword] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');

  const isSettingsDirty =
    JSON.stringify(settingsForm) !== savedBaselineJson ||
    Boolean(newAdminPassword.trim()) ||
    Boolean(currentAdminPassword.trim());

  // Re-sync settings form from latest Supabase settings when there are no unsaved edits
  useEffect(() => {
    const incoming = buildSettingsForm(settings);
    const incomingJson = JSON.stringify(incoming);
    if (incomingJson !== savedBaselineJson && JSON.stringify(settingsForm) === savedBaselineJson) {
      setSettingsForm(incoming);
      setSavedBaselineJson(incomingJson);
    }
  }, [settings, buildSettingsForm, savedBaselineJson, settingsForm]);

  // Shipping controls (re-synced from Supabase settings on reload/update)
  const lastPositiveThresholdRef = useRef<number>(
    Number(settings.free_shipping_threshold) > 0
      ? Number(settings.free_shipping_threshold)
      : 15000
  );
  const lastFreeEnabledBeforeStopRef = useRef<boolean>(
    isStoreShippingStopped(settings) ? false : Boolean(settings.free_shipping_enabled)
  );
  const [shippingThresholdDraft, setShippingThresholdDraft] = useState(
    Number(settings.free_shipping_threshold) > 0
      ? String(settings.free_shipping_threshold)
      : '15000'
  );
  const [freeShippingEnabledDraft, setFreeShippingEnabledDraft] = useState(
    isStoreShippingStopped(settings) ? false : Boolean(settings.free_shipping_enabled)
  );
  const [newGovName, setNewGovName] = useState('');
  const [newGovFee, setNewGovFee] = useState('70');
  const [newGovActive, setNewGovActive] = useState(true);
  const [editingGovId, setEditingGovId] = useState<string | null>(null);
  const [editingGovDraft, setEditingGovDraft] = useState({
    name: '',
    shipping_fee: '0',
    is_active: true,
  });
  const [allGovernorates, setAllGovernorates] = useState<Governorate[]>(governorates);
  const [allGovernoratesLoaded, setAllGovernoratesLoaded] = useState(false);

  useEffect(() => {
    const stoppedNow = isStoreShippingStopped(settings);
    const threshold = Number(settings.free_shipping_threshold ?? 0);
    if (!stoppedNow && threshold > 0) {
      lastPositiveThresholdRef.current = threshold;
      lastFreeEnabledBeforeStopRef.current = Boolean(settings.free_shipping_enabled);
      setShippingThresholdDraft(String(threshold));
      setFreeShippingEnabledDraft(Boolean(settings.free_shipping_enabled));
    } else if (stoppedNow) {
      setFreeShippingEnabledDraft(false);
    }
  }, [settings.free_shipping_enabled, settings.free_shipping_threshold]);

  useEffect(() => {
    if (!allGovernoratesLoaded) {
      setAllGovernorates(governorates);
    }
  }, [governorates, allGovernoratesLoaded]);

  const [categoryImages, setCategoryImages] = useState<Record<string, string>>(() =>
    extractCategoryImageOverrides(settings)
  );

  useEffect(() => {
    setCategoryImages(extractCategoryImageOverrides(settings));
  }, [settings]);

  const shelfCategories = useMemo(
    () => resolveStoreCategories(categories),
    [categories]
  );

  // Products & Excel live state (includes inactive products)
  const [adminProducts, setAdminProducts] = useState<Product[]>(products);
  const [adminProductsLoaded, setAdminProductsLoaded] = useState(false);
  const [productCostsMap, setProductCostsMap] = useState<Record<string, number>>({});
  const [prodSearch, setProdSearch] = useState('');
  const [excelBusy, setExcelBusy] = useState<
    'sync' | 'import' | 'refresh' | 'drive_push' | 'drive_pull' | null
  >(null);
  const [driveStatus, setDriveStatus] = useState<{
    type: 'success' | 'error';
    message: string;
    folderUrl?: string;
  } | null>(null);
  const productFormRef = useRef<HTMLFormElement | null>(null);

  type SpecRowDraft = { id: string; key: string; value: string };
  const makeEmptyProdDraft = (defaultCategoryId = '') => ({
    id: '',
    product_code: '',
    name: '',
    category_id: defaultCategoryId,
    branch_id: '',
    sale_price: '',
    before_discount_price: '',
    cost_price: '',
    stock_quantity: '10',
    warranty: 'ضمان عامين',
    description: '',
    images: [] as string[],
    specsRows: [] as SpecRowDraft[],
    is_featured: false,
    is_active: true,
    variants: [] as ProductVariant[],
    promo_marquee_mode: 'global' as ProductPromoMarqueeMode,
    promo_marquee_text: '',
  });

  // Quick Product Editor state (default category only from real DB categories)
  const [prodDraft, setProdDraft] = useState(() =>
    makeEmptyProdDraft(categories[0]?.id || '')
  );
  const [warrantyCustomMode, setWarrantyCustomMode] = useState(false);
  const [prodSingleImageUrl, setProdSingleImageUrl] = useState('');
  const [prodImagesUploading, setProdImagesUploading] = useState(false);
  const [prodSingleImageUploading, setProdSingleImageUploading] = useState(false);
  const [prodImageError, setProdImageError] = useState<string | null>(null);
  const prodMultiFileRef = useRef<HTMLInputElement | null>(null);
  const prodSingleFileRef = useRef<HTMLInputElement | null>(null);
  const [inlinePriceDrafts, setInlinePriceDrafts] = useState<Record<string, string>>({});
  const [inlineAutoSaveState, setInlineAutoSaveState] = useState<
    Record<string, 'saving' | 'saved' | 'error'>
  >({});
  const [formAutoSaveStatus, setFormAutoSaveStatus] = useState<
    'idle' | 'saving' | 'saved' | 'error'
  >('idle');

  const liveProducts = adminProductsLoaded ? adminProducts : products;

  const filteredAdminProducts = useMemo(() => {
    const q = normalizeArabicText(prodSearch);
    if (!q) return liveProducts;
    return liveProducts.filter((p) => {
      const catName =
        categories.find((c) => c.id === p.category_id)?.name ||
        shelfCategories.find((c) => c.id === p.category_id)?.name ||
        '';
      const brName = branches.find((b) => b.id === p.branch_id)?.name || '';
      const variantMaterials = getProductVariants(p)
        .map((v) => `${v.size_or_capacity || ''} ${v.dimensions || ''} ${v.color || ''} ${v.material || ''}`)
        .join(' ');
      const haystack = normalizeArabicText(
        `${p.name} ${p.product_code || ''} ${catName} ${brName} ${variantMaterials}`
      );
      return haystack.includes(q);
    });
  }, [liveProducts, prodSearch, categories, shelfCategories, branches]);

  const prodFormBranches = useMemo(
    () =>
      prodDraft.category_id
        ? branches.filter((b) => !b.category_id || b.category_id === prodDraft.category_id)
        : branches,
    [branches, prodDraft.category_id]
  );

  const liveDiscountPercent = useMemo(() => {
    const sale = Number(prodDraft.sale_price);
    const before = Number(prodDraft.before_discount_price);
    if (!Number.isFinite(sale) || !Number.isFinite(before) || before <= sale || sale <= 0) return 0;
    return Math.round(((before - sale) / before) * 100);
  }, [prodDraft.sale_price, prodDraft.before_discount_price]);

  // Category & Branch drafts ("الأقسام والفروع والهيرو" matching reference 556/5566)
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catTagline, setCatTagline] = useState('');
  const [catCardImgUrl, setCatCardImgUrl] = useState('');
  const [catHeroImgUrl, setCatHeroImgUrl] = useState('');
  const [catFeaturedProdId, setCatFeaturedProdId] = useState('');
  const [catAccent, setCatAccent] = useState('#4A1525');
  const [catSortOrder, setCatSortOrder] = useState<number>(0);
  const [catBadge, setCatBadge] = useState('');
  const [catIcon, setCatIcon] = useState('box');
  const [catHero, setCatHero] = useState(true);
  const [catIsActive, setCatIsActive] = useState(true);
  const [catCardUploading, setCatCardUploading] = useState(false);
  const [catHeroUploading, setCatHeroUploading] = useState(false);
  const [catSaving, setCatSaving] = useState(false);
  const catCardFileInputRef = useRef<HTMLInputElement | null>(null);
  const catHeroFileInputRef = useRef<HTMLInputElement | null>(null);
  const catFormTopRef = useRef<HTMLDivElement | null>(null);
  const [branchName, setBranchName] = useState('');
  const [branchCatId, setBranchCatId] = useState(categories[0]?.id || '');

  // Promotions / Offers state (matching 99.png, includes inactive offers loaded from Supabase)
  const toLocalDateTimeInput = (isoOrDate: string | Date | null | undefined): string => {
    if (!isoOrDate) return '';
    const ms = typeof isoOrDate === 'string' ? Date.parse(isoOrDate) : isoOrDate.getTime();
    if (Number.isNaN(ms)) return '';
    return new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };

  const makeEmptyOfferDraft = () => ({
    title: '',
    description: '',
    image_url: '',
    discount_type: 'percentage' as 'percentage' | 'fixed_price',
    discount_value: '10',
    target_type: 'category' as 'all' | 'category' | 'branch' | 'products',
    target_ids: [] as string[],
    starts_at: toLocalDateTimeInput(new Date()),
    ends_at: toLocalDateTimeInput(new Date(Date.now() + 7 * 86400000)),
    is_active: true,
  });

  const [adminOffers, setAdminOffers] = useState<Offer[]>(offers);
  const [adminOffersLoaded, setAdminOffersLoaded] = useState(false);
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);
  const [offerDraft, setOfferDraft] = useState(() => makeEmptyOfferDraft());
  const [offerScopeSearch, setOfferScopeSearch] = useState('');
  const [offerUploadingImg, setOfferUploadingImg] = useState(false);
  const [offerImgError, setOfferImgError] = useState<string | null>(null);
  const offerFileInputRef = useRef<HTMLInputElement | null>(null);

  const liveOffers = adminOffersLoaded ? adminOffers : offers;

  const offerImageOverrides = useMemo(() => {
    const pm = (settings.payment_methods || {}) as Record<string, unknown>;
    const raw = pm.__offer_images__;
    if (!raw || typeof raw !== 'object') return {} as Record<string, string>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'string' && isSafeMediaUrl(v)) {
        out[k] = v.trim();
      }
    }
    return out;
  }, [settings.payment_methods]);

  const offerScopeItems = useMemo(() => {
    const q = normalizeArabicText(offerScopeSearch);
    if (offerDraft.target_type === 'category') {
      const base = shelfCategories.map((c) => ({
        id: c.id,
        label: c.name,
        meta: '',
      }));
      return q ? base.filter((it) => normalizeArabicText(it.label).includes(q)) : base;
    }
    if (offerDraft.target_type === 'branch') {
      const base = branches.map((b) => ({
        id: b.id,
        label: b.name,
        meta:
          categories.find((c) => c.id === b.category_id)?.name ||
          shelfCategories.find((c) => c.id === b.category_id)?.name ||
          '',
      }));
      return q
        ? base.filter((it) => normalizeArabicText(`${it.label} ${it.meta}`).includes(q))
        : base;
    }
    if (offerDraft.target_type === 'products') {
      const base = liveProducts.map((p) => ({
        id: p.id,
        label: p.name,
        meta: p.product_code ? `${p.product_code} · ${formatCurrency(p.sale_price)}` : formatCurrency(p.sale_price),
      }));
      return q
        ? base.filter((it) => normalizeArabicText(`${it.label} ${it.meta}`).includes(q))
        : base;
    }
    return [] as { id: string; label: string; meta: string }[];
  }, [offerDraft.target_type, offerScopeSearch, shelfCategories, branches, categories, liveProducts]);

  // Top Promo Countdown Banner draft (stored in existing store_settings.payment_methods.__promo_banner__)
  const [promoBannerDraft, setPromoBannerDraft] = useState(() => {
    const initial = extractPromoBannerConfig(settings);
    return {
      ...initial,
      ends_at_local: initial.ends_at
        ? new Date(initial.ends_at).toISOString().slice(0, 16)
        : '',
    };
  });
  const [promoBannerSaving, setPromoBannerSaving] = useState(false);

  const promoBannerSyncKey = useMemo(
    () => JSON.stringify(extractPromoBannerConfig(settings)),
    [settings]
  );

  useEffect(() => {
    const synced = JSON.parse(promoBannerSyncKey) as ReturnType<typeof extractPromoBannerConfig>;
    setPromoBannerDraft({
      ...synced,
      ends_at_local: synced.ends_at && !Number.isNaN(Date.parse(synced.ends_at))
        ? new Date(Date.parse(synced.ends_at) - new Date().getTimezoneOffset() * 60000)
            .toISOString()
            .slice(0, 16)
        : '',
    });
  }, [promoBannerSyncKey]);

  // Global Promo Marquee Strip draft (stored in existing store_settings.payment_methods.__promo_marquee__)
  const [promoMarqueeDraft, setPromoMarqueeDraft] = useState(() => {
    const initial = extractPromoMarqueeConfig(settings);
    return {
      enabled: initial.enabled,
      text: initial.phrases.join('\n'),
      speed_seconds: initial.speed_seconds || 28,
      duration_seconds:
        initial.visibility_mode === 'timed' && initial.duration_seconds
          ? initial.duration_seconds
          : 0,
    };
  });
  const [promoMarqueeSaving, setPromoMarqueeSaving] = useState(false);

  const promoMarqueeSyncKey = useMemo(
    () => JSON.stringify(extractPromoMarqueeConfig(settings)),
    [settings]
  );

  useEffect(() => {
    const synced = JSON.parse(promoMarqueeSyncKey) as ReturnType<typeof extractPromoMarqueeConfig>;
    setPromoMarqueeDraft({
      enabled: synced.enabled,
      text: synced.phrases.join('\n'),
      speed_seconds: synced.speed_seconds || 28,
      duration_seconds:
        synced.visibility_mode === 'timed' && synced.duration_seconds
          ? synced.duration_seconds
          : 0,
    });
  }, [promoMarqueeSyncKey]);

  // Activity Logs search, staff filter & delete modal state (Items 3 & 4)
  const [logSearch, setLogSearch] = useState('');
  const [logActorFilter, setLogActorFilter] = useState<'all' | 'staff' | 'admin' | 'system'>('all');
  const [logClearConfirmStep, setLogClearConfirmStep] = useState<0 | 1 | 2>(0);
  const [logPendingDelete, setLogPendingDelete] = useState<ActivityLog | null>(null);
  const [logDeleteBusy, setLogDeleteBusy] = useState(false);

  // Orders history deletion modal state (Item 6)
  const [ordersDeleteModalOpen, setOrdersDeleteModalOpen] = useState(false);
  const [ordersDeleteMode, setOrdersDeleteMode] = useState<'menu' | 'confirm_all_1' | 'confirm_all_2' | 'specific'>('menu');
  const [ordersDeleteSearch, setOrdersDeleteSearch] = useState('');
  const [orderPendingDelete, setOrderPendingDelete] = useState<Order | null>(null);
  const [ordersDeleteBusy, setOrdersDeleteBusy] = useState(false);

  // Quick Expense draft
  const [expDraft, setExpDraft] = useState({
    title: '',
    category: 'عام',
    amount: '',
    expense_date: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  // Staff Add/Edit draft (matches 89.png layout)
  const [staffDraft, setStaffDraft] = useState({
    id: '',
    full_name: '',
    phone: '',
    employee_code: '',
    password: '',
    pin: '',
    permissions: [] as PermissionKey[],
    is_active: true,
  });
  const [confirmDeleteStaffId, setConfirmDeleteStaffId] = useState<string | null>(null);
  const [staffBusy, setStaffBusy] = useState(false);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  };

  const parseProductsAndCostsRpc = (
    raw: unknown
  ): { list: Product[]; costs: Record<string, number> } => {
    const list = extractRpcRows<Product & { cost_price?: number | string | null }>(raw, [
      'products',
    ]);
    const costs: Record<string, number> = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const obj = raw as Record<string, unknown>;
      const rawCosts = obj.product_costs ?? obj.costs;
      if (Array.isArray(rawCosts)) {
        for (const row of rawCosts as { product_id?: string; cost_price?: number }[]) {
          if (row.product_id) {
            costs[String(row.product_id)] = Number(row.cost_price ?? 0);
          }
        }
      } else if (rawCosts && typeof rawCosts === 'object') {
        for (const [pid, val] of Object.entries(rawCosts as Record<string, unknown>)) {
          const num = Number(val);
          if (pid && Number.isFinite(num)) costs[pid] = num;
        }
      }
    }
    for (const row of list) {
      if (row.id && row.cost_price !== undefined && row.cost_price !== null) {
        const num = Number(row.cost_price);
        if (Number.isFinite(num)) costs[String(row.id)] = num;
      }
    }
    return { list, costs };
  };

  const SCOPE_ERROR_MARKERS: Record<Exclude<RefreshScope, 'all'>, string> = {
    orders: 'تعذر تحميل الأوردرات',
    expenses: 'تعذر تحميل المصاريف',
    logs: 'تعذر تحميل سجل النشاط',
    staff: 'تعذر تحميل قائمة الموظفين',
    shipping: 'تعذر تحميل المحافظات',
    products: 'تعذر تحميل المنتجات',
    offers: 'تعذر تحميل العروض',
  };

  const syncCatalogAfterMutation = useCallback(async (): Promise<string | null | void> => {
    broadcastCatalogInvalidation({ notifySameTab: false });
    return await onRefreshCatalog();
  }, [onRefreshCatalog]);

  const refreshAdminProducts = useCallback(async (): Promise<{
    products: Product[];
    costs: Record<string, number>;
    errors: string[];
  }> => {
    const prodRes = await supabase.rpc('admin_get_products', { p_token: session.token });

    const errs: string[] = [];
    let nextProducts: Product[] = adminProductsLoaded ? adminProducts : products;
    let nextCosts: Record<string, number> = {};

    const rpcErrMsg = extractRpcError(prodRes.data);
    if (prodRes.error || rpcErrMsg) {
      errs.push(
        formatDbError(
          prodRes.error || new Error(rpcErrMsg || 'خطأ في تحميل المنتجات'),
          'تعذر تحميل المنتجات (admin_get_products)'
        )
      );
    } else {
      const parsed = parseProductsAndCostsRpc(prodRes.data);
      nextProducts = parsed.list;
      nextCosts = parsed.costs;
      setAdminProducts(nextProducts);
      setAdminProductsLoaded(true);
      setProductCostsMap(nextCosts);
    }

    setAdminLoadErrors((prev) => {
      const filtered = prev.filter((msg) => !msg.includes('تعذر تحميل المنتجات'));
      return errs.length > 0 ? Array.from(new Set([...filtered, ...errs])) : filtered;
    });

    return { products: nextProducts, costs: nextCosts, errors: errs };
  }, [adminProducts, adminProductsLoaded, products, session.token]);

  const loadAdminTables = useCallback(
    async (scope: RefreshScope = 'all'): Promise<string[]> => {
      const want = (s: RefreshScope) => scope === 'all' || scope === s;
      const shouldOrders = want('orders') && (can('orders') || can('reports'));
      const shouldExpenses = want('expenses') && (can('expenses') || can('reports'));
      const shouldLogs = want('logs') && can('logs');
      const shouldStaff = want('staff') && can('staff');
      const shouldShipping = want('shipping') && can('shipping');
      const shouldProducts = want('products') && (can('products') || can('reports'));
      const shouldOffers = want('offers') && can('offers');

      const [ordRes, expRes, logRes, stfRes, govRes, prodRes, offRes] = await Promise.all([
        shouldOrders
          ? supabase.rpc('admin_get_orders', { p_token: session.token })
          : Promise.resolve(null),
        shouldExpenses
          ? supabase.rpc('admin_get_expenses', { p_token: session.token })
          : Promise.resolve(null),
        shouldLogs
          ? supabase.rpc('admin_get_activity_logs', { p_token: session.token })
          : Promise.resolve(null),
        shouldStaff
          ? supabase.rpc('admin_get_staff', { p_token: session.token })
          : Promise.resolve(null),
        shouldShipping
          ? supabase
              .from('governorates')
              .select('id, name, shipping_fee, is_active, sort_order')
              .order('sort_order', { ascending: true })
          : Promise.resolve(null),
        shouldProducts
          ? supabase.rpc('admin_get_products', { p_token: session.token })
          : Promise.resolve(null),
        shouldOffers
          ? supabase
              .from('offers')
              .select(
                'id, title, description, discount_type, discount_value, target_type, target_ids, starts_at, ends_at, is_active, created_at'
              )
              .order('created_at', { ascending: false })
          : Promise.resolve(null),
      ]);

      const errs: string[] = [];

      if (ordRes) {
        const ordLogicErr = extractRpcError(ordRes.data);
        if (ordRes.error || ordLogicErr) {
          errs.push(
            formatDbError(
              ordRes.error || new Error(ordLogicErr || 'خطأ في تحميل الأوردرات'),
              'تعذر تحميل الأوردرات (admin_get_orders)'
            )
          );
        } else {
          const loadedOrders = extractRpcRows<Order & { order_items?: OrderItem[] }>(ordRes.data, [
            'orders',
          ]);
          const embeddedItems: Record<string, OrderItem[]> = {};
          if (ordRes.data && typeof ordRes.data === 'object' && !Array.isArray(ordRes.data)) {
            const rawItems = (ordRes.data as Record<string, unknown>).order_items;
            if (Array.isArray(rawItems)) {
              for (const row of rawItems as OrderItem[]) {
                const oid = String(row.order_id || '');
                if (!oid) continue;
                if (!embeddedItems[oid]) embeddedItems[oid] = [];
                embeddedItems[oid].push(row);
              }
            }
          }
          const normalizedOrders: Order[] = loadedOrders.map((ord) => {
            const items = Array.isArray(ord.items) && ord.items.length > 0
              ? ord.items
              : Array.isArray(ord.order_items) && ord.order_items.length > 0
              ? ord.order_items
              : embeddedItems[ord.id] || [];
            return { ...ord, items };
          });
          setOrders(normalizedOrders);
        }
      }

      if (expRes) {
        const expLogicErr = extractRpcError(expRes.data);
        if (expRes.error || expLogicErr) {
          errs.push(
            formatDbError(
              expRes.error || new Error(expLogicErr || 'خطأ في تحميل المصاريف'),
              'تعذر تحميل المصاريف (admin_get_expenses)'
            )
          );
        } else {
          setExpenses(extractRpcRows<Expense>(expRes.data, ['expenses']));
        }
      }

      if (logRes) {
        const logLogicErr = extractRpcError(logRes.data);
        if (logRes.error || logLogicErr) {
          errs.push(
            formatDbError(
              logRes.error || new Error(logLogicErr || 'خطأ في تحميل سجل النشاط'),
              'تعذر تحميل سجل النشاط (admin_get_activity_logs)'
            )
          );
        } else {
          setLogs(extractRpcRows<ActivityLog>(logRes.data, ['logs', 'activity_logs']));
        }
      }

      if (stfRes) {
        const stfLogicErr = extractRpcError(stfRes.data);
        if (stfRes.error || stfLogicErr) {
          console.error('[staff_accounts] admin_get_staff error:', stfRes.error || stfLogicErr);
          errs.push(
            formatDbError(
              stfRes.error || new Error(stfLogicErr || 'خطأ في تحميل قائمة الموظفين'),
              'تعذر تحميل قائمة الموظفين (admin_get_staff)'
            )
          );
        } else {
          setStaffList(
            extractRpcRows<StaffMember>(stfRes.data, [
              'staff',
              'staff_accounts',
              'staff_list',
              'members',
              'list',
              'result',
            ])
          );
        }
      }

      if (govRes) {
        if (govRes.error) {
          errs.push(formatDbError(govRes.error, 'تعذر تحميل المحافظات'));
        } else if (Array.isArray(govRes.data)) {
          setAllGovernorates(govRes.data as Governorate[]);
          setAllGovernoratesLoaded(true);
        }
      }

      if (prodRes) {
        const prodLogicErr = extractRpcError(prodRes.data);
        if (prodRes.error || prodLogicErr) {
          errs.push(
            formatDbError(
              prodRes.error || new Error(prodLogicErr || 'خطأ في تحميل المنتجات'),
              'تعذر تحميل المنتجات (admin_get_products)'
            )
          );
        } else {
          const parsed = parseProductsAndCostsRpc(prodRes.data);
          setAdminProducts(parsed.list);
          setAdminProductsLoaded(true);
          setProductCostsMap(parsed.costs);
        }
      }

      if (offRes) {
        if (offRes.error) {
          errs.push(formatDbError(offRes.error, 'تعذر تحميل العروض'));
        } else if (Array.isArray(offRes.data)) {
          setAdminOffers(offRes.data as Offer[]);
          setAdminOffersLoaded(true);
        }
      }

      if (scope === 'all') {
        setAdminLoadErrors(errs);
      } else {
        const marker = SCOPE_ERROR_MARKERS[scope];
        setAdminLoadErrors((prev) => {
          const filtered = prev.filter((msg) => !msg.includes(marker));
          return errs.length > 0 ? Array.from(new Set([...filtered, ...errs])) : filtered;
        });
      }
      return errs;
    },
    [can, session.token]
  );

  useEffect(() => {
    void loadAdminTables();
  }, [loadAdminTables]);

  const loadLatestPaymentMethodsMap = (): Promise<Record<string, unknown>> =>
    fetchLatestPaymentMethodsMap((settings.payment_methods || {}) as Record<string, unknown>);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setSaveStatus(null);
    try {
      const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
      const livePm = await loadLatestPaymentMethodsMap();
      const rawHeaderBanners =
        livePm.__header_banners__ &&
        typeof livePm.__header_banners__ === 'object' &&
        !Array.isArray(livePm.__header_banners__)
          ? (livePm.__header_banners__ as Record<string, unknown>)
          : localPm.__header_banners__ &&
              typeof localPm.__header_banners__ === 'object' &&
              !Array.isArray(localPm.__header_banners__)
            ? (localPm.__header_banners__ as Record<string, unknown>)
            : {};
      const preservedCategoryImages =
        livePm.__category_images__ &&
        typeof livePm.__category_images__ === 'object' &&
        !Array.isArray(livePm.__category_images__)
          ? (livePm.__category_images__ as Record<string, string>)
          : categoryImages;

      const liveCod =
        livePm.cod && typeof livePm.cod === 'object' && !Array.isArray(livePm.cod)
          ? (livePm.cod as Record<string, unknown>)
          : {};
      const liveVf =
        livePm.vodafone_cash &&
        typeof livePm.vodafone_cash === 'object' &&
        !Array.isArray(livePm.vodafone_cash)
          ? (livePm.vodafone_cash as Record<string, unknown>)
          : {};
      const liveIpa =
        livePm.instapay && typeof livePm.instapay === 'object' && !Array.isArray(livePm.instapay)
          ? (livePm.instapay as Record<string, unknown>)
          : {};
      const liveKashier =
        livePm.kashier && typeof livePm.kashier === 'object' && !Array.isArray(livePm.kashier)
          ? (livePm.kashier as Record<string, unknown>)
          : {};
      const liveEasycash =
        livePm.easycash && typeof livePm.easycash === 'object' && !Array.isArray(livePm.easycash)
          ? (livePm.easycash as Record<string, unknown>)
          : {};

      const updatedPaymentMethods = mergeNestedMetaKeys(livePm, localPm, {
        __header_banners__: {
          ...rawHeaderBanners,
          slot_1: settingsForm.header_slot_1.trim(),
          slot_2: settingsForm.header_slot_2.trim(),
          slot_3: settingsForm.header_slot_3.trim(),
          __initialized_empty__: true,
        },
        __category_images__: preservedCategoryImages,
        cod: {
          ...codCfg,
          ...liveCod,
          enabled: settingsForm.cod_enabled,
          instructions: settingsForm.cod_instructions,
          badge_enabled: settingsForm.cod_badge_enabled,
          badge: settingsForm.cod_badge,
        },
        vodafone_cash: {
          ...vfCfg,
          ...liveVf,
          enabled: settingsForm.vf_enabled,
          account_number: settingsForm.vf_account_number,
          account_name: settingsForm.vf_account_name,
          instructions: settingsForm.vf_instructions,
          badge_enabled: settingsForm.vf_badge_enabled,
          badge: settingsForm.vf_badge,
        },
        instapay: {
          ...ipaCfg,
          ...liveIpa,
          enabled: settingsForm.ipa_enabled,
          account_number: settingsForm.ipa_account_number,
          account_name: settingsForm.ipa_account_name,
          instructions: settingsForm.ipa_instructions,
          badge_enabled: settingsForm.ipa_badge_enabled,
          badge: settingsForm.ipa_badge,
        },
        kashier: {
          ...kashierCfg,
          ...liveKashier,
          enabled: settingsForm.kashier_enabled,
          label: settingsForm.kashier_label.trim() || 'كاشير (Kashier)',
          merchant_id: settingsForm.kashier_merchant_id.trim(),
          mode: settingsForm.kashier_mode === 'live' ? 'live' : 'test',
          customer_instructions: settingsForm.kashier_customer_instructions,
          instructions: settingsForm.kashier_customer_instructions,
          key_note: settingsForm.kashier_key_note.trim(),
          badge_enabled: settingsForm.kashier_badge_enabled,
          badge: settingsForm.kashier_badge,
        },
        easycash: {
          ...easycashCfg,
          ...liveEasycash,
          enabled: false,
        },
      });

      if (newAdminPassword.trim() && !currentAdminPassword.trim()) {
        throw new Error('يرجى إدخال كلمة المرور الحالية لتأكيد تغيير كلمة مرور المدير.');
      }

      const settingsPayload = {
        store_name: settingsForm.store_name.trim(),
        brand_subtitle: settingsForm.brand_subtitle.trim(),
        hero_welcome_text: settingsForm.hero_welcome_text.trim(),
        logo_url: settingsForm.logo_url.trim(),
        header_banner_url: settingsForm.header_slot_1.trim(),
        address: settingsForm.address.trim(),
        whatsapp_number: settingsForm.whatsapp_number.trim(),
        whatsapp_intl: settingsForm.whatsapp_intl.trim(),
        facebook_url: settingsForm.facebook_url.trim(),
        instagram_url: settingsForm.instagram_url.trim(),
        free_shipping_enabled: settingsForm.free_shipping_enabled,
        free_shipping_threshold: Number(settingsForm.free_shipping_threshold) || 0,
        payment_methods: updatedPaymentMethods,
        updated_at: new Date().toISOString(),
      };

      const { data: rpcSettingsData, error } = await supabase.rpc('admin_update_settings', {
        p_token: session.token,
        p_data: settingsPayload,
      });

      const rpcLogicErr = extractRpcError(rpcSettingsData);
      if (error || rpcLogicErr) {
        throw new Error(
          formatDbError(
            error || new Error(rpcLogicErr || 'تعذر حفظ الإعدادات'),
            'تعذر حفظ الإعدادات (admin_update_settings)'
          )
        );
      }

      if (newAdminPassword.trim()) {
        const { data: pwData, error: pwErr } = await supabase.rpc('admin_change_admin_password', {
          p_token: session.token,
          p_current_password: currentAdminPassword.trim(),
          p_new_password: newAdminPassword.trim(),
        });
        const pwLogicErr = extractRpcError(pwData);
        if (pwErr || pwLogicErr) {
          throw new Error(
            formatDbError(
              pwErr || new Error(pwLogicErr || 'تعذر تغيير كلمة مرور المدير'),
              'تعذر تغيير كلمة مرور المدير (admin_change_admin_password)'
            )
          );
        }
        setCurrentAdminPassword('');
        setNewAdminPassword('');
      }

      // Re-sync local state directly from the persisted payload / returned row
      const savedObj =
        rpcSettingsData &&
        typeof rpcSettingsData === 'object' &&
        !Array.isArray(rpcSettingsData) &&
        ('store_name' in (rpcSettingsData as Record<string, unknown>) ||
          'payment_methods' in (rpcSettingsData as Record<string, unknown>))
          ? (rpcSettingsData as Partial<StoreSettings>)
          : ({ ...settings, ...settingsPayload } as Partial<StoreSettings>);
      const normalizedSaved = normalizeStoreSettings(savedObj);
      const nextForm = buildSettingsForm(normalizedSaved);
      setSettingsForm(nextForm);
      setSavedBaselineJson(JSON.stringify(nextForm));

      await syncCatalogAfterMutation();
      setSaveStatus({ type: 'success', message: 'تم الحفظ ومزامنة طرق الدفع بنجاح' });
      notify('تم الحفظ');
    } catch (err) {
      const msg = (err as Error).message || 'خطأ غير متوقع';
      setSaveStatus({ type: 'error', message: `تعذر الحفظ: ${msg}` });
      notify(`تعذر الحفظ: ${msg}`);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStoreShipping = async (stopShipping: boolean) => {
    setBusy(true);
    try {
      let nextEnabled: boolean;
      let nextThreshold: number;

      if (stopShipping) {
        // Remember current positive threshold & preference so re-enabling restores them cleanly
        if (!isStoreShippingStopped(settings)) {
          const currentThreshold = Number(settings.free_shipping_threshold ?? 0);
          if (currentThreshold > 0) {
            lastPositiveThresholdRef.current = currentThreshold;
          }
          lastFreeEnabledBeforeStopRef.current = Boolean(settings.free_shipping_enabled);
        }
        nextEnabled = true;
        nextThreshold = 0;
      } else {
        const parsedDraft = Number(shippingThresholdDraft);
        nextThreshold =
          Number.isFinite(parsedDraft) && parsedDraft > 0
            ? parsedDraft
            : Math.max(1, lastPositiveThresholdRef.current || 15000);
        nextEnabled = lastFreeEnabledBeforeStopRef.current;
      }

      const { data: rpcData, error } = await supabase.rpc('admin_set_store_shipping', {
        p_token: session.token,
        p_free_shipping_enabled: nextEnabled,
        p_free_shipping_threshold: nextThreshold,
      });

      if (error) {
        throw new Error(formatDbError(error, 'تعذر تحديث حالة الشحن عبر admin_set_store_shipping'));
      }
      const savedRow = (rpcData || {}) as {
        ok?: boolean;
        free_shipping_enabled?: boolean;
        free_shipping_threshold?: number;
      };
      if (savedRow.ok === false || typeof savedRow.free_shipping_threshold === 'undefined') {
        throw new Error('لم يتم تأكيد تحديث حالة الشحن من قاعدة البيانات (تأكد من تشغيل دالة admin_set_store_shipping).');
      }

      const persistedEnabled = Boolean(savedRow.free_shipping_enabled);
      const persistedThreshold = Number(savedRow.free_shipping_threshold ?? 0);

      setFreeShippingEnabledDraft(stopShipping ? false : persistedEnabled);
      if (persistedThreshold > 0) {
        setShippingThresholdDraft(String(persistedThreshold));
        lastPositiveThresholdRef.current = persistedThreshold;
      }
      setSettingsForm((prev) => ({
        ...prev,
        free_shipping_enabled: persistedEnabled,
        free_shipping_threshold: persistedThreshold,
      }));
      await syncCatalogAfterMutation();
      notify(
        stopShipping
          ? 'تم إيقاف حساب الشحن على المتجر بالكامل وحفظه في قاعدة البيانات (الشحن = 0 في السلة والفاتورة).'
          : 'تم إعادة تفعيل حساب الشحن على المتجر وحفظه في قاعدة البيانات.'
      );
    } catch (err) {
      notify((err as Error).message || 'تعذر تحديث حالة الشحن');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveShippingThreshold = async () => {
    if (isStoreShippingStopped(settings)) {
      notify('أعد تفعيل حساب الشحن على المتجر أولاً لإدارة حد الشحن المجاني.');
      return;
    }
    const thresholdVal = Number(shippingThresholdDraft);
    if (freeShippingEnabledDraft && (!Number.isFinite(thresholdVal) || thresholdVal <= 0)) {
      notify('يرجى إدخال حد أدنى أكبر من 0 ج.م للشحن المجاني التلقائي.');
      return;
    }
    const safeThreshold =
      Number.isFinite(thresholdVal) && thresholdVal > 0
        ? thresholdVal
        : Math.max(1, lastPositiveThresholdRef.current || 15000);

    setBusy(true);
    try {
      const { data: rpcData, error } = await supabase.rpc('admin_set_store_shipping', {
        p_token: session.token,
        p_free_shipping_enabled: freeShippingEnabledDraft,
        p_free_shipping_threshold: safeThreshold,
      });
      if (error) {
        throw new Error(formatDbError(error, 'تعذر حفظ إعدادات الشحن عبر admin_set_store_shipping'));
      }
      const savedRow = (rpcData || {}) as {
        ok?: boolean;
        free_shipping_enabled?: boolean;
        free_shipping_threshold?: number;
      };
      if (savedRow.ok === false || typeof savedRow.free_shipping_threshold === 'undefined') {
        throw new Error('لم يتم تأكيد الحفظ من قاعدة البيانات (تأكد من تشغيل دالة admin_set_store_shipping).');
      }

      const persistedEnabled = Boolean(savedRow.free_shipping_enabled);
      const persistedThreshold = Number(savedRow.free_shipping_threshold ?? safeThreshold);

      lastFreeEnabledBeforeStopRef.current = persistedEnabled;
      if (persistedThreshold > 0) lastPositiveThresholdRef.current = persistedThreshold;
      setFreeShippingEnabledDraft(persistedEnabled);
      setShippingThresholdDraft(String(persistedThreshold));
      setSettingsForm((prev) => ({
        ...prev,
        free_shipping_enabled: persistedEnabled,
        free_shipping_threshold: persistedThreshold,
      }));
      await syncCatalogAfterMutation();
      notify('تم حفظ إعدادات الشحن المجاني بنجاح.');
    } catch (err) {
      notify((err as Error).message || 'تعذر الحفظ');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCategoryImage = async (catId: string, url: string) => {
    const cleanUrl = url.trim();
    if (cleanUrl.startsWith('data:') || cleanUrl.startsWith('blob:')) {
      notify('لا يُسمح بحفظ صور base64 أو blob في قاعدة البيانات، استخدم رفع الصورة فقط.');
      return;
    }
    if (cleanUrl && !isValidHttpsImageUrl(cleanUrl)) {
      notify('يجب أن يكون رابط الصورة رابط HTTPS صالحاً.');
      return;
    }

    const dbCat = categories.find((c) => c.id === catId || c.slug === catId);
    const currentSaved = (categoryImages[catId] || (dbCat ? categoryImages[dbCat.id] : '') || '').trim();
    if (currentSaved === cleanUrl) {
      return; // No-op guard: do not write to DB or bump store_pulse when unchanged
    }

    const nextMap = { ...categoryImages };
    if (cleanUrl) {
      nextMap[catId] = cleanUrl;
      if (dbCat) nextMap[dbCat.id] = cleanUrl;
    } else {
      delete nextMap[catId];
      if (dbCat) delete nextMap[dbCat.id];
    }

    const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
    const livePm = await loadLatestPaymentMethodsMap();
    const updatedPaymentMethods = mergeNestedMetaKeys(livePm, localPm, {
      __category_images__: nextMap,
    });
    const { data: rpcData, error } = await supabase.rpc('admin_update_settings', {
      p_token: session.token,
      p_data: {
        payment_methods: updatedPaymentMethods,
        updated_at: new Date().toISOString(),
      },
    });
    const logicErr = extractRpcError(rpcData);

    if (error || logicErr) {
      notify(
        formatDbError(
          error || new Error(logicErr || 'تعذر حفظ صورة القسم'),
          'تعذر حفظ صورة القسم (admin_update_settings)'
        )
      );
      return;
    }

    setCategoryImages(nextMap);
    await syncCatalogAfterMutation();
    notify('تم تحديث صورة القسم بنجاح.');
  };

  const validateProductHttpsUrl = (raw: string): { valid: boolean; url: string; reason?: string } => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return { valid: false, url: '', reason: 'يرجى إدخال رابط صورة يبدأ بـ https://' };
    const lower = trimmed.toLowerCase();
    if (lower.startsWith('data:') || lower.startsWith('blob:') || lower.startsWith('javascript:')) {
      return {
        valid: false,
        url: '',
        reason: 'لا يُسمح بحفظ صور base64 أو blob. استخدم رفع الصورة أو رابط https:// عام.',
      };
    }
    if (trimmed.startsWith('/')) {
      return {
        valid: false,
        url: '',
        reason: 'لا يُسمح بالمسارات المحلية (مثل /src/assets أو /starter-images). ارفع الصورة عبر زر الرفع أو أدخل رابط https:// عام.',
      };
    }
    if (lower.startsWith('http://')) {
      return {
        valid: false,
        url: '',
        reason: 'يجب استخدام رابط HTTPS آمن فقط (يُمنع http://).',
      };
    }
    if (!isValidHttpsImageUrl(trimmed)) {
      return {
        valid: false,
        url: '',
        reason: 'الرابط غير صالح. أدخل رابط صورة عام يبدأ بـ https://.',
      };
    }
    return { valid: true, url: trimmed };
  };

  const handleUploadProductImages = async (files: FileList | null, mode: 'multi' | 'single') => {
    if (!files || files.length === 0) return;
    const selected = Array.from(files);
    const cleanToken = String(session.token || '').trim();
    if (!cleanToken) {
      setProdImageError('يرجى تسجيل الدخول كمدير لرفع الصور.');
      if (mode === 'multi' && prodMultiFileRef.current) prodMultiFileRef.current.value = '';
      if (mode === 'single' && prodSingleFileRef.current) prodSingleFileRef.current.value = '';
      return;
    }

    setProdImageError(null);
    if (mode === 'multi') setProdImagesUploading(true);
    else setProdSingleImageUploading(true);

    const uploadedUrls: string[] = [];
    const errors: string[] = [];
    try {
      for (const file of selected) {
        try {
          const uploadedUrl = await uploadImageViaProxy(file, cleanToken);
          const check = validateProductHttpsUrl(uploadedUrl);
          if (!check.valid) {
            errors.push(`${file.name}: ${check.reason || 'رابط غير صالح'}`);
            continue;
          }
          uploadedUrls.push(check.url);
        } catch (err) {
          errors.push(`${file.name}: ${(err as Error).message || 'تعذر رفع الصورة'}`);
        }
      }

      if (uploadedUrls.length > 0) {
        setProdDraft((prev) => {
          const merged = [...prev.images];
          for (const u of uploadedUrls) {
            if (!merged.includes(u)) merged.push(u);
          }
          return { ...prev, images: merged };
        });
        notify(
          uploadedUrls.length === 1
            ? 'تم رفع الصورة عبر ImgBB وإضافتها برابط HTTPS.'
            : `تم رفع ${uploadedUrls.length} صور عبر ImgBB وإضافتها بروابط HTTPS.`
        );
      }

      if (errors.length > 0) {
        setProdImageError(errors.join(' | '));
      }
    } finally {
      if (mode === 'multi') {
        setProdImagesUploading(false);
        if (prodMultiFileRef.current) prodMultiFileRef.current.value = '';
      } else {
        setProdSingleImageUploading(false);
        if (prodSingleFileRef.current) prodSingleFileRef.current.value = '';
      }
    }
  };

  const handleAddProductImageUrl = () => {
    const check = validateProductHttpsUrl(prodSingleImageUrl);
    if (!check.valid) {
      setProdImageError(check.reason || 'رابط الصورة غير صالح.');
      return;
    }
    setProdImageError(null);
    setProdDraft((prev) =>
      prev.images.includes(check.url)
        ? prev
        : { ...prev, images: [...prev.images, check.url] }
    );
    setProdSingleImageUrl('');
  };

  const handleMoveProductImage = (idx: number, direction: -1 | 1) => {
    setProdDraft((prev) => {
      const target = idx + direction;
      if (target < 0 || target >= prev.images.length) return prev;
      const next = [...prev.images];
      const temp = next[idx];
      next[idx] = next[target];
      next[target] = temp;
      return { ...prev, images: next };
    });
  };

  const handleRemoveProductImage = (idx: number) => {
    setProdDraft((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== idx),
    }));
  };

  const handleAddVariant = () => {
    setProdDraft((prev) => ({
      ...prev,
      variants: [
        ...prev.variants,
        {
          id: `v-${Date.now()}-${prev.variants.length + 1}`,
          size_or_capacity: '',
          dimensions: '',
          color: '',
          material: '',
          sale_price: prev.sale_price ? Number(prev.sale_price) : undefined,
          before_discount_price: prev.before_discount_price
            ? Number(prev.before_discount_price)
            : undefined,
        },
      ],
    }));
  };

  const handleDuplicateVariant = (idx: number) => {
    setProdDraft((prev) => {
      const src = prev.variants[idx];
      if (!src) return prev;
      const copy: ProductVariant = {
        ...src,
        id: `v-${Date.now()}-${prev.variants.length + 1}`,
      };
      const next = [...prev.variants];
      next.splice(idx + 1, 0, copy);
      return { ...prev, variants: next };
    });
  };

  const handleUpdateVariant = (idx: number, patch: Partial<ProductVariant>) => {
    setProdDraft((prev) => ({
      ...prev,
      variants: prev.variants.map((v, i) => (i === idx ? { ...v, ...patch } : v)),
    }));
  };

  const handleRemoveVariant = (idx: number) => {
    setProdDraft((prev) => ({
      ...prev,
      variants: prev.variants.filter((_, i) => i !== idx),
    }));
  };

  const handleAddSpecRow = () => {
    setProdDraft((prev) => ({
      ...prev,
      specsRows: [
        ...prev.specsRows,
        { id: `sp-${Date.now()}-${prev.specsRows.length + 1}`, key: '', value: '' },
      ],
    }));
  };

  const handleUpdateSpecRow = (id: string, field: 'key' | 'value', val: string) => {
    setProdDraft((prev) => ({
      ...prev,
      specsRows: prev.specsRows.map((row) => (row.id === id ? { ...row, [field]: val } : row)),
    }));
  };

  const handleRemoveSpecRow = (id: string) => {
    setProdDraft((prev) => ({
      ...prev,
      specsRows: prev.specsRows.filter((row) => row.id !== id),
    }));
  };

  const handleStartEditProduct = (p: Product) => {
    const imgs = Array.isArray(p.images) ? p.images : [];
    const safeImgs = imgs
      .map((u) => String(u || '').trim())
      .filter((u) => validateProductHttpsUrl(u).valid);
    const skippedLegacyCount = imgs.filter((u) => {
      const trimmed = String(u || '').trim();
      return Boolean(trimmed) && !validateProductHttpsUrl(trimmed).valid;
    }).length;
    setProdSingleImageUrl('');
    setProdImageError(
      skippedLegacyCount > 0
        ? `تم استبعاد ${skippedLegacyCount} رابط/مسار غير HTTPS من النموذج. ارفع الصورة عبر ImgBB أو أضف رابط https://.`
        : null
    );
    const visibleSpecs = getVisibleProductSpecs(p).map((s, idx) => ({
      id: `sp-${p.id}-${idx}`,
      key: s.key,
      value: s.value,
    }));
    const savedCost = productCostsMap[p.id];
    const beforeVal = getProductBeforeDiscountPrice(p);
    const existingWarranty = (p.warranty || '').trim();
    const isCustomWarranty = Boolean(
      existingWarranty && !WARRANTY_PRESETS.includes(existingWarranty)
    );
    setWarrantyCustomMode(isCustomWarranty);

    const existingMarquee = extractProductPromoMarquee(p);

    setProdDraft({
      id: p.id,
      product_code: p.product_code || '',
      name: p.name,
      category_id: p.category_id || '',
      branch_id: p.branch_id || '',
      sale_price: String(p.sale_price ?? ''),
      before_discount_price: beforeVal ? String(beforeVal) : '',
      cost_price: savedCost !== undefined ? String(savedCost) : '',
      stock_quantity: String(p.stock_quantity ?? 0),
      warranty: existingWarranty,
      description: p.description || '',
      images: safeImgs,
      specsRows: visibleSpecs,
      is_featured: Boolean(p.is_featured),
      is_active: p.is_active !== false,
      variants: getProductVariants(p),
      promo_marquee_mode: existingMarquee.mode,
      promo_marquee_text: existingMarquee.text,
    });
    window.setTimeout(() => {
      productFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = prodDraft.name.trim();
    if (!cleanName) {
      notify('يرجى إدخال اسم المنتج.');
      return;
    }

    const salePriceNum = Number(prodDraft.sale_price);
    if (!Number.isFinite(salePriceNum) || salePriceNum <= 0) {
      notify('يرجى إدخال سعر بيع صحيح أكبر من صفر.');
      return;
    }

    const beforeRaw = prodDraft.before_discount_price.trim();
    let beforeDiscountVal: number | undefined;
    if (beforeRaw !== '') {
      const parsedBefore = Number(beforeRaw);
      if (!Number.isFinite(parsedBefore) || parsedBefore <= salePriceNum) {
        notify('يجب أن يكون السعر قبل الخصم أكبر من سعر البيع الحالي.');
        return;
      }
      beforeDiscountVal = parsedBefore;
    }

    const costTrimmed = prodDraft.cost_price.trim();
    let parsedCost: number | undefined;
    if (costTrimmed !== '') {
      const numCost = Number(costTrimmed);
      if (!Number.isFinite(numCost) || numCost < 0) {
        notify('يرجى إدخال تكلفة شراء صحيحة (صفر أو أكثر).');
        return;
      }
      parsedCost = numCost;
    }

    const validCategoryId =
      prodDraft.category_id && categories.some((c) => c.id === prodDraft.category_id)
        ? prodDraft.category_id
        : null;
    if (prodDraft.category_id && !validCategoryId) {
      notify('القسم المحدد غير متاح في قاعدة البيانات حالياً. اختر قسماً فعلياً أو اتركه بدون قسم.');
      return;
    }

    const validBranchId =
      prodDraft.branch_id && branches.some((b) => b.id === prodDraft.branch_id)
        ? prodDraft.branch_id
        : null;

    setBusy(true);
    try {
      const specsObj: Record<string, string> = {};
      for (const row of prodDraft.specsRows) {
        const k = row.key.trim();
        const v = row.value.trim();
        if (k && v) specsObj[k] = v;
      }

      const cleanVariants: ProductVariant[] = prodDraft.variants
        .map((v, idx) => {
          const saleVal =
            v.sale_price !== undefined && v.sale_price !== null && Number(v.sale_price) > 0
              ? Number(v.sale_price)
              : undefined;
          const beforeVal =
            v.before_discount_price !== undefined &&
            v.before_discount_price !== null &&
            Number(v.before_discount_price) > 0
              ? Number(v.before_discount_price)
              : undefined;
          return {
            id: v.id || `v-${idx + 1}`,
            size_or_capacity: v.size_or_capacity?.trim() || undefined,
            dimensions: v.dimensions?.trim() || undefined,
            color: v.color?.trim() || undefined,
            material: v.material?.trim() || undefined,
            label: v.label?.trim() || undefined,
            sale_price: saleVal,
            before_discount_price: beforeVal,
          };
        })
        .filter(
          (v) =>
            v.size_or_capacity ||
            v.dimensions ||
            v.color ||
            v.material ||
            v.label ||
            v.sale_price
        );

      const extraSpecs = buildProductExtraSpecsPayload(
        specsObj,
        beforeDiscountVal,
        cleanVariants
      );
      if (prodDraft.promo_marquee_mode === 'custom' && prodDraft.promo_marquee_text.trim()) {
        extraSpecs[PROMO_MARQUEE_MODE_SPEC_KEY] = 'custom';
        extraSpecs[PROMO_MARQUEE_TEXT_SPEC_KEY] = prodDraft.promo_marquee_text.trim();
      } else if (prodDraft.promo_marquee_mode === 'hidden') {
        extraSpecs[PROMO_MARQUEE_MODE_SPEC_KEY] = 'hidden';
      }

      const rawImages = prodDraft.images.map((s) => String(s || '').trim()).filter(Boolean);
      const images: string[] = [];
      let unsafeCount = 0;
      for (const candidate of rawImages) {
        if (validateProductHttpsUrl(candidate).valid) {
          if (!images.includes(candidate)) images.push(candidate);
        } else {
          unsafeCount += 1;
        }
      }

      if (unsafeCount > 0) {
        notify('تم رفض وحذف روابط صور غير صالحة (لا يُسمح بالمسارات المحلية أو base64 أو blob أو http:// — روابط HTTPS فقط).');
      }

      const usedCodes = new Set<string>();
      for (const existing of liveProducts) {
        if (prodDraft.id && existing.id === prodDraft.id) continue;
        const norm = normalizeProductCode(existing.product_code);
        if (norm) usedCodes.add(norm);
      }
      const selectedCat = categories.find((c) => c.id === validCategoryId);
      const finalProductCode = ensureUniqueProductCode(
        prodDraft.product_code,
        usedCodes,
        selectedCat?.slug || selectedCat?.name || cleanName
      );

      const payload = {
        product_code: finalProductCode,
        name: cleanName,
        category_id: validCategoryId,
        branch_id: validBranchId,
        sale_price: salePriceNum,
        stock_quantity: Math.max(0, Math.round(Number(prodDraft.stock_quantity) || 0)),
        warranty: prodDraft.warranty.trim() || null,
        description: prodDraft.description.trim() || null,
        images,
        extra_specs: extraSpecs,
        is_featured: prodDraft.is_featured,
        is_active: prodDraft.is_active,
        updated_at: new Date().toISOString(),
      };

      const rpcPayload = {
        ...payload,
        ...(prodDraft.id ? { id: prodDraft.id } : {}),
        ...(parsedCost !== undefined
          ? { cost_price: parsedCost }
          : prodDraft.id && productCostsMap[prodDraft.id] !== undefined
          ? { cost_price: null }
          : {}),
      };

      const { data: saveData, error: saveErr } = await supabase.rpc('admin_upsert_product', {
        p_token: session.token,
        p_data: rpcPayload,
      });
      const saveLogicErr = extractRpcError(saveData);
      if (saveErr || saveLogicErr) {
        throw new Error(
          formatDbError(
            saveErr || new Error(saveLogicErr || 'تعذر حفظ المنتج'),
            prodDraft.id
              ? 'تعذر تعديل المنتج (admin_upsert_product)'
              : 'تعذر إضافة المنتج (admin_upsert_product)'
          )
        );
      }

      const wasEdit = Boolean(prodDraft.id);
      setProdDraft(makeEmptyProdDraft(categories[0]?.id || ''));
      setWarrantyCustomMode(false);
      setProdSingleImageUrl('');
      setProdImageError(null);
      await Promise.all([refreshAdminProducts(), syncCatalogAfterMutation()]);
      notify(wasEdit ? 'تم حفظ تعديلات المنتج ومزامنته مباشرة مع المتجر وExcel.' : 'تم إضافة المنتج ومزامنته مباشرة مع المتجر وExcel.');
    } catch (err) {
      notify((err as Error).message || 'تعذر حفظ المنتج');
    } finally {
      setBusy(false);
    }
  };

  const buildPreservedProductRpcPayload = (
    p: Product,
    overrides: Partial<{
      sale_price: number;
      stock_quantity: number;
      extra_specs: Record<string, unknown>;
    }>
  ) => {
    const preservedSpecs: Record<string, unknown> =
      p.extra_specs && typeof p.extra_specs === 'object' && !Array.isArray(p.extra_specs)
        ? { ...(p.extra_specs as Record<string, unknown>) }
        : {};
    const validCatId =
      p.category_id && categories.some((c) => c.id === p.category_id) ? p.category_id : null;
    const validBrId =
      p.branch_id && branches.some((b) => b.id === p.branch_id) ? p.branch_id : null;
    return {
      id: p.id,
      product_code: p.product_code || null,
      name: p.name,
      category_id: validCatId,
      branch_id: validBrId,
      sale_price: overrides.sale_price ?? Number(p.sale_price || 0),
      stock_quantity:
        overrides.stock_quantity ?? Math.max(0, Math.round(Number(p.stock_quantity) || 0)),
      warranty: p.warranty || null,
      description: p.description || null,
      images: Array.isArray(p.images) ? p.images : [],
      extra_specs: overrides.extra_specs ?? preservedSpecs,
      is_featured: Boolean(p.is_featured),
      is_active: p.is_active !== false,
      updated_at: new Date().toISOString(),
    };
  };

  const handleInlinePriceBlur = async (p: Product, rawValue: string) => {
    const trimmed = String(rawValue ?? '').trim();
    const currentPrice = Number(p.sale_price || 0);
    if (trimmed === '') {
      setInlinePriceDrafts((prev) => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
      return;
    }
    const parsedPrice = Number(trimmed);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setInlineAutoSaveState((prev) => ({ ...prev, [p.id]: 'error' }));
      notify(`السعر غير صالح للمنتج "${p.name}" (يجب أن يكون أكبر من صفر).`);
      return;
    }
    if (Math.abs(parsedPrice - currentPrice) < 0.0001) {
      setInlinePriceDrafts((prev) => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
      return;
    }
    if (inlineAutoSaveState[p.id] === 'saving') return;

    setInlineAutoSaveState((prev) => ({ ...prev, [p.id]: 'saving' }));
    try {
      const rpcPayload = buildPreservedProductRpcPayload(p, { sale_price: parsedPrice });
      const { data: saveData, error: saveErr } = await supabase.rpc('admin_upsert_product', {
        p_token: session.token,
        p_data: rpcPayload,
      });
      const saveLogicErr = extractRpcError(saveData);
      if (saveErr || saveLogicErr) {
        throw new Error(
          formatDbError(
            saveErr || new Error(saveLogicErr || 'تعذر الحفظ التلقائي'),
            'تعذر الحفظ التلقائي للسعر'
          )
        );
      }

      setInlinePriceDrafts((prev) => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
      setInlineAutoSaveState((prev) => ({ ...prev, [p.id]: 'saved' }));
      await Promise.all([refreshAdminProducts(), syncCatalogAfterMutation()]);
      notify(`تم حفظ السعر الجديد تلقائياً للمنتج "${p.name}" (${formatCurrency(parsedPrice)}).`);
      window.setTimeout(() => {
        setInlineAutoSaveState((prev) => {
          if (prev[p.id] !== 'saved') return prev;
          const next = { ...prev };
          delete next[p.id];
          return next;
        });
      }, 2500);
    } catch (err) {
      setInlineAutoSaveState((prev) => ({ ...prev, [p.id]: 'error' }));
      notify((err as Error).message || 'تعذر الحفظ التلقائي للسعر');
    }
  };

  const handleFormAutoSaveOnBlur = async (
    field: 'sale_price' | 'before_discount_price' | 'stock_quantity'
  ) => {
    if (!prodDraft.id || busy || formAutoSaveStatus === 'saving') return;
    const existing = liveProducts.find((item) => item.id === prodDraft.id);
    if (!existing) return;

    const overrides: Partial<{
      sale_price: number;
      stock_quantity: number;
      extra_specs: Record<string, unknown>;
    }> = {};
    let label = '';

    if (field === 'sale_price') {
      const parsed = Number(prodDraft.sale_price);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setFormAutoSaveStatus('error');
        notify('السعر غير صالح للحفظ التلقائي (يجب أن يكون أكبر من صفر).');
        return;
      }
      if (Math.abs(parsed - Number(existing.sale_price || 0)) < 0.0001) return;
      overrides.sale_price = parsed;
      label = `سعر البيع (${formatCurrency(parsed)})`;
    } else if (field === 'stock_quantity') {
      const parsed = Math.max(0, Math.round(Number(prodDraft.stock_quantity) || 0));
      if (parsed === Math.max(0, Math.round(Number(existing.stock_quantity) || 0))) return;
      overrides.stock_quantity = parsed;
      label = `المخزون (${parsed})`;
    } else if (field === 'before_discount_price') {
      const rawBefore = prodDraft.before_discount_price.trim();
      const currentSale = Number(prodDraft.sale_price || existing.sale_price || 0);
      const existingBefore = getProductBeforeDiscountPrice(existing);
      const nextBefore = rawBefore === '' ? undefined : Number(rawBefore);
      if (nextBefore !== undefined && (!Number.isFinite(nextBefore) || nextBefore <= currentSale)) {
        setFormAutoSaveStatus('error');
        notify('يجب أن يكون السعر قبل الخصم أكبر من سعر البيع الحالي.');
        return;
      }
      if ((nextBefore ?? null) === (existingBefore ?? null)) return;
      const baseSpecs: Record<string, unknown> =
        existing.extra_specs &&
        typeof existing.extra_specs === 'object' &&
        !Array.isArray(existing.extra_specs)
          ? { ...(existing.extra_specs as Record<string, unknown>) }
          : {};
      if (nextBefore !== undefined) {
        baseSpecs.before_discount_price = nextBefore;
      } else {
        delete baseSpecs.before_discount_price;
      }
      overrides.extra_specs = baseSpecs;
      label =
        nextBefore !== undefined
          ? `السعر قبل الخصم (${formatCurrency(nextBefore)})`
          : 'إزالة السعر قبل الخصم';
    }

    setFormAutoSaveStatus('saving');
    try {
      const rpcPayload = buildPreservedProductRpcPayload(existing, overrides);
      const { data: saveData, error: saveErr } = await supabase.rpc('admin_upsert_product', {
        p_token: session.token,
        p_data: rpcPayload,
      });
      const saveLogicErr = extractRpcError(saveData);
      if (saveErr || saveLogicErr) {
        throw new Error(
          formatDbError(
            saveErr || new Error(saveLogicErr || 'تعذر الحفظ التلقائي'),
            'تعذر الحفظ التلقائي'
          )
        );
      }
      setFormAutoSaveStatus('saved');
      await Promise.all([refreshAdminProducts(), syncCatalogAfterMutation()]);
      notify(`تم الحفظ التلقائي: ${label}`);
      window.setTimeout(() => {
        setFormAutoSaveStatus((prev) => (prev === 'saved' ? 'idle' : prev));
      }, 2500);
    } catch (err) {
      setFormAutoSaveStatus('error');
      notify((err as Error).message || 'تعذر الحفظ التلقائي');
    }
  };

  const handleDeleteProduct = async (p: Product) => {
    setBusy(true);
    try {
      const { data: delData, error } = await supabase.rpc('admin_delete_product', {
        p_token: session.token,
        p_id: p.id,
      });
      const delLogicErr = extractRpcError(delData);
      if (error || delLogicErr) {
        throw new Error(
          formatDbError(
            error || new Error(delLogicErr || 'تعذر حذف المنتج'),
            'تعذر حذف المنتج (admin_delete_product)'
          )
        );
      }
      if (prodDraft.id === p.id) {
        setProdDraft(makeEmptyProdDraft(categories[0]?.id || ''));
        setWarrantyCustomMode(false);
        setProdSingleImageUrl('');
        setProdImageError(null);
      }
      await Promise.all([refreshAdminProducts(), syncCatalogAfterMutation()]);
      notify(`تم حذف المنتج "${p.name}".`);
    } catch (err) {
      notify((err as Error).message || 'تعذر حذف المنتج');
    } finally {
      setBusy(false);
    }
  };

  const resolveDriveBackupUrl = (): string => {
    const fromVite = (import.meta.env.VITE_DRIVE_BACKUP_URL as string | undefined)?.trim();
    const procEnv =
      typeof globalThis !== 'undefined'
        ? (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
        : undefined;
    const fromNext = procEnv?.NEXT_PUBLIC_DRIVE_BACKUP_URL?.trim();
    return fromVite || fromNext || '';
  };

  const isHtmlResponseText = (raw: string): boolean => {
    const sample = raw.trim().slice(0, 200).toLowerCase();
    return sample.startsWith('<!doctype html') || sample.startsWith('<html');
  };

  const triggerTextDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDriveBackupPush = async () => {
    const endpoint = resolveDriveBackupUrl();
    if (!endpoint) {
      const msg =
        'لم يتم ضبط رابط النسخ الاحتياطي (VITE_DRIVE_BACKUP_URL أو NEXT_PUBLIC_DRIVE_BACKUP_URL) في متغيرات البيئة.';
      setDriveStatus({ type: 'error', message: msg });
      notify(msg);
      return;
    }
    if (!endpoint.startsWith('https://')) {
      const msg = 'رابط النسخ الاحتياطي غير صالح — يجب أن يبدأ بـ https://';
      setDriveStatus({ type: 'error', message: msg });
      notify(msg);
      return;
    }

    setBusy(true);
    setExcelBusy('drive_push');
    setDriveStatus(null);
    try {
      const {
        products: latestProducts,
        costs: latestCosts,
        errors: loadErrors,
      } = await refreshAdminProducts();
      if (loadErrors.length > 0) {
        throw new Error(loadErrors[0]);
      }

      const meta = {
        categories: categories.length > 0 ? categories : shelfCategories,
        branches,
        costsByProductId: latestCosts,
      };
      const catalogCsv = buildCatalogCsvWithBom(latestProducts, meta);
      const manifestJson = buildCatalogManifestJson(latestProducts, meta);

      // Use text/plain to keep Google Apps Script POST a CORS simple request (no OPTIONS preflight)
      const res = await fetch(endpoint, {
        method: 'POST',
        redirect: 'follow',
        cache: 'no-store',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ catalogCsv, manifestJson }),
      });

      const rawText = await res.text().catch(() => '');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}${rawText ? `: ${rawText.slice(0, 160)}` : ''}`);
      }
      if (isHtmlResponseText(rawText)) {
        throw new Error(
          'أعاد Google Apps Script صفحة HTML بدلاً من JSON — تأكد أن صلاحية النشر (Who has access: Anyone) وأنشئ New deployment.'
        );
      }

      let folderUrl: string | undefined;
      const trimmed = rawText.trim();
      if (trimmed.startsWith('{')) {
        let data: {
          ok?: boolean;
          success?: boolean;
          error?: string;
          message?: string;
          folderUrl?: string;
          folder_url?: string;
        };
        try {
          data = JSON.parse(trimmed) as typeof data;
        } catch {
          throw new Error('استجابة غير صالحة من نقطة النسخ الاحتياطي (JSON تالف).');
        }
        if (data.ok === false || data.success === false || (data.error && !data.ok && !data.success)) {
          throw new Error(data.error || data.message || 'رفض الخادم حفظ نسخة Drive.');
        }
        const candidate = (data.folderUrl || data.folder_url || '').trim();
        if (candidate.startsWith('https://')) folderUrl = candidate;
      }

      const msg = `تم تحديث نسخة Drive بنجاح (${latestProducts.length} منتج + manifest للصور 01..04).`;
      setDriveStatus({ type: 'success', message: msg, folderUrl });
      notify(msg);
    } catch (err) {
      const msg = `فشل تحديث نسخة Drive: ${(err as Error).message || 'خطأ غير معروف'}`;
      setDriveStatus({ type: 'error', message: msg });
      notify(msg);
    } finally {
      setExcelBusy(null);
      setBusy(false);
    }
  };

  const handleDriveBackupPull = async () => {
    const endpoint = resolveDriveBackupUrl();
    if (!endpoint) {
      const msg =
        'لم يتم ضبط رابط النسخ الاحتياطي (VITE_DRIVE_BACKUP_URL أو NEXT_PUBLIC_DRIVE_BACKUP_URL) في متغيرات البيئة.';
      setDriveStatus({ type: 'error', message: msg });
      notify(msg);
      return;
    }
    if (!endpoint.startsWith('https://')) {
      const msg = 'رابط النسخ الاحتياطي غير صالح — يجب أن يبدأ بـ https://';
      setDriveStatus({ type: 'error', message: msg });
      notify(msg);
      return;
    }

    setBusy(true);
    setExcelBusy('drive_pull');
    setDriveStatus(null);
    try {
      const res = await fetch(endpoint, {
        method: 'GET',
        redirect: 'follow',
        cache: 'no-store',
      });
      const rawText = await res.text().catch(() => '');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}${rawText ? `: ${rawText.slice(0, 160)}` : ''}`);
      }
      if (isHtmlResponseText(rawText)) {
        throw new Error(
          'أعاد Google Apps Script صفحة HTML بدلاً من البيانات — تأكد أن صلاحية النشر (Who has access: Anyone) وأنشئ New deployment.'
        );
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const trimmed = rawText.trim();
      let downloaded = 0;
      let folderUrl: string | undefined;

      // Apps Script may return JSON with text/plain header, so check body prefix too
      if (contentType.includes('json') || trimmed.startsWith('{')) {
        let data: {
          ok?: boolean;
          success?: boolean;
          error?: string;
          message?: string;
          catalogCsv?: string;
          catalog_csv?: string;
          manifestJson?: unknown;
          manifest_json?: unknown;
          folderUrl?: string;
          folder_url?: string;
        };
        try {
          data = JSON.parse(trimmed) as typeof data;
        } catch {
          throw new Error('استجابة غير صالحة من نقطة النسخ الاحتياطي (JSON تالف).');
        }
        if (data.ok === false || data.success === false || (data.error && !data.ok && !data.success)) {
          throw new Error(data.error || data.message || 'لم يتم العثور على نسخة احتياطية صالحة.');
        }

        const candidate = (data.folderUrl || data.folder_url || '').trim();
        if (candidate.startsWith('https://')) folderUrl = candidate;

        const csvContent =
          typeof data.catalogCsv === 'string'
            ? data.catalogCsv
            : typeof data.catalog_csv === 'string'
            ? data.catalog_csv
            : '';
        if (csvContent.trim()) {
          const withBom = csvContent.startsWith('\uFEFF') ? csvContent : `\uFEFF${csvContent}`;
          triggerTextDownload(withBom, 'aya-salah-catalog.csv', 'text/csv;charset=utf-8;');
          downloaded += 1;
        }

        const manifestValue = data.manifestJson ?? data.manifest_json;
        if (manifestValue !== undefined && manifestValue !== null) {
          const manifestStr =
            typeof manifestValue === 'string'
              ? manifestValue
              : JSON.stringify(manifestValue, null, 2);
          if (downloaded > 0) {
            window.setTimeout(() => {
              triggerTextDownload(
                manifestStr,
                'aya-salah-manifest.json',
                'application/json;charset=utf-8;'
              );
            }, 150);
          } else {
            triggerTextDownload(
              manifestStr,
              'aya-salah-manifest.json',
              'application/json;charset=utf-8;'
            );
          }
          downloaded += 1;
        }
      } else if (trimmed && (contentType.includes('csv') || trimmed.includes(','))) {
        const withBom = rawText.startsWith('\uFEFF') ? rawText : `\uFEFF${rawText}`;
        triggerTextDownload(withBom, 'aya-salah-catalog.csv', 'text/csv;charset=utf-8;');
        downloaded = 1;
      }

      if (downloaded === 0) {
        throw new Error('لم تُرجع نقطة النسخ الاحتياطي ملف catalogCsv أو manifestJson صالحاً.');
      }

      const msg =
        'تم تحميل أحدث نسخة من Drive بنجاح. أرشيف الصور (images.zip) محفوظ داخل مجلد Google Drive الاحتياطي.';
      setDriveStatus({ type: 'success', message: msg, folderUrl });
      notify(msg);
    } catch (err) {
      const msg = `فشل تحميل نسخة Drive: ${(err as Error).message || 'خطأ غير معروف'}`;
      setDriveStatus({ type: 'error', message: msg });
      notify(msg);
    } finally {
      setExcelBusy(null);
      setBusy(false);
    }
  };

  const handleExcelSync = async (download: boolean) => {
    setBusy(true);
    setExcelBusy('sync');
    try {
      // 1. Always pull fresh live products & costs straight from Supabase first (zero stale cache)
      const {
        products: latestProducts,
        costs: latestCosts,
        errors: loadErrors,
      } = await refreshAdminProducts();
      if (loadErrors.length > 0) {
        throw new Error(loadErrors[0]);
      }

      // 2. Keep the single cloud products-master.xlsx in sync (best-effort when server env is configured)
      let cloudSynced = false;
      let cloudSyncError = '';
      try {
        const res = await fetch('/api/admin/catalog-excel', {
          method: 'POST',
          cache: 'no-store',
          headers: { Authorization: `Bearer ${session.token}` },
        });
        cloudSynced = res.ok;
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          cloudSyncError = errBody?.error
            ? `${res.status}: ${errBody.error}`
            : `HTTP ${res.status}`;
          console.warn('[admin] catalog-excel sync failed:', cloudSyncError);
        }
      } catch (syncErr) {
        cloudSynced = false;
        cloudSyncError = (syncErr as Error).message || 'تعذر الاتصال بالخادم';
        console.warn('[admin] catalog-excel sync exception:', cloudSyncError);
      }

      // 3. Generate & download full round-trip Arabic Excel directly from live Supabase rows
      if (download) {
        downloadProductsExcelTemplate(
          latestProducts,
          {
            categories: categories.length > 0 ? categories : shelfCategories,
            branches,
            costsByProductId: latestCosts,
            categoryImages,
            categoryMeta: readCategoryMetaMap(),
          },
          'products-master.xlsx'
        );
        notify(
          cloudSynced
            ? `تم تحميل ملف Excel المحدّث (${latestProducts.length} منتج) وتحديث النسخة السحابية.`
            : `تم تحميل ملف Excel المحدّث (${latestProducts.length} منتج) لكن تعذرت مزامنة النسخة السحابية${cloudSyncError ? ` (${cloudSyncError})` : ''}.`
        );
      } else {
        notify(
          cloudSynced
            ? 'تم تحديث نسخة Excel الاحتياطية في التخزين الخاص.'
            : `تمت مزامنة البيانات الحية لكن تعذرت مزامنة النسخة السحابية${cloudSyncError ? ` (${cloudSyncError})` : ''}.`
        );
      }
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setExcelBusy(null);
      setBusy(false);
    }
  };

  const handleExcelImport = async (
    file: File | undefined,
    inputEl?: HTMLInputElement | null
  ) => {
    if (!file) return;
    setBusy(true);
    setExcelBusy('import');
    try {
      const parsed = await parseProductsSpreadsheetFile(file);
      const { rows, categoryRows, errors: rowErrors } = parsed;
      if (rows.length === 0 && categoryRows.length === 0) {
        throw new Error(
          rowErrors.length > 0
            ? rowErrors.slice(0, 4).join(' | ')
            : 'لم يتم العثور على صفوف منتجات أو أقسام صالحة داخل الملف'
        );
      }

      // Working copies refreshed as categories/branches from `الأقسام` sheet are saved
      const workingCategories: Category[] = [...categories];
      const workingBranches: Branch[] = [...branches];
      const allCats: Category[] = [...workingCategories];
      for (const sc of shelfCategories) {
        if (!allCats.some((c) => c.id === sc.id)) allCats.push(sc);
      }

      let syncedCats = 0;
      let syncedBranches = 0;
      let categoryMetaDirty = false;
      const catSyncErrors: string[] = [];

      if (categoryRows.length > 0) {
        const nextImagesMap = { ...categoryImages };
        const nextMetaMap = readCategoryMetaMap();

        for (let i = 0; i < categoryRows.length; i += 1) {
          const crow = categoryRows[i];
          const targetName = normalizeArabicText(crow.name);
          const existingCat =
            workingCategories.find((c) => normalizeArabicText(c.name) === targetName) ||
            allCats.find((c) => normalizeArabicText(c.name) === targetName);
          const existingInDb = existingCat && workingCategories.some((c) => c.id === existingCat.id);
          const slugBase = crow.name
            .trim()
            .toLowerCase()
            .replace(/\s+/g, '-')
            .replace(/[^\u0600-\u06FFa-z0-9-]/g, '');

          const catPayload: Record<string, unknown> = {
            name: crow.name,
            icon_name: crow.present.icon_name && crow.icon_name
              ? crow.icon_name
              : existingCat?.icon_name || 'box',
            accent_color: crow.present.accent_color && crow.accent_color
              ? crow.accent_color
              : existingCat?.accent_color || '#4A1525',
            show_in_hero: crow.present.show_in_hero && crow.show_in_hero !== undefined
              ? crow.show_in_hero
              : existingCat?.show_in_hero !== false,
            sort_order: crow.present.sort_order && crow.sort_order !== undefined
              ? crow.sort_order
              : existingCat?.sort_order ?? i + 1,
            is_active: crow.present.is_active && crow.is_active !== undefined
              ? crow.is_active
              : existingCat?.is_active !== false,
            ...(existingInDb && existingCat
              ? { id: existingCat.id }
              : { slug: existingCat?.slug || slugBase || `cat-${Date.now()}-${i + 1}` }),
          };

          try {
            const { data: catData, error: catErr } = await supabase.rpc('admin_upsert_category', {
              p_token: session.token,
              p_data: catPayload,
            });
            const catLogicErr = extractRpcError(catData);
            if (catErr || catLogicErr) {
              catSyncErrors.push(
                formatDbError(
                  catErr || new Error(catLogicErr || 'تعذر حفظ القسم'),
                  `تعذر حفظ القسم "${crow.name}"`
                )
              );
              continue;
            }

            const savedCatId = (existingInDb && existingCat ? existingCat.id : '') || extractRpcId(catData);
            syncedCats += 1;

          if (savedCatId) {
            const updatedCatObj: Category = {
              id: savedCatId,
              name: crow.name,
              slug: String(catPayload.slug || existingCat?.slug || savedCatId),
              icon_name: String(catPayload.icon_name || 'box'),
              accent_color: String(catPayload.accent_color || '#4A1525'),
              show_in_hero: Boolean(catPayload.show_in_hero),
              sort_order: Number(catPayload.sort_order || 0),
              is_active: Boolean(catPayload.is_active),
            };
            const dbIdx = workingCategories.findIndex((c) => c.id === savedCatId);
            if (dbIdx >= 0) workingCategories[dbIdx] = updatedCatObj;
            else workingCategories.push(updatedCatObj);
            const allIdx = allCats.findIndex((c) => c.id === savedCatId);
            if (allIdx >= 0) allCats[allIdx] = updatedCatObj;
            else allCats.push(updatedCatObj);

            if (crow.present.card_image_url) {
              if (crow.card_image_url) nextImagesMap[savedCatId] = crow.card_image_url;
              else delete nextImagesMap[savedCatId];
              categoryMetaDirty = true;
            }

            if (crow.present.tagline || crow.present.badge || crow.present.hero_image_url) {
              const prevMeta = nextMetaMap[savedCatId] || {};
              const nextEntry = { ...prevMeta };
              if (crow.present.tagline) {
                if (crow.tagline) nextEntry.tagline = crow.tagline;
                else delete nextEntry.tagline;
              }
              if (crow.present.badge) {
                if (crow.badge) nextEntry.badge = crow.badge;
                else delete nextEntry.badge;
              }
              if (crow.present.hero_image_url) {
                if (crow.hero_image_url) nextEntry.hero_image_url = crow.hero_image_url;
                else delete nextEntry.hero_image_url;
              }
              if (Object.keys(nextEntry).length > 0) nextMetaMap[savedCatId] = nextEntry;
              else delete nextMetaMap[savedCatId];
              categoryMetaDirty = true;
            }

            // Non-destructive branch upsert from `الفروع المتاحة`
            if (crow.present.branches && crow.branches.length > 0) {
              for (let bIdx = 0; bIdx < crow.branches.length; bIdx += 1) {
                const brName = crow.branches[bIdx];
                const nBr = normalizeArabicText(brName);
                const existingBr = workingBranches.find(
                  (b) => normalizeArabicText(b.name) === nBr && b.category_id === savedCatId
                );
                const brPayload: Record<string, unknown> = {
                  ...(existingBr ? { id: existingBr.id } : {}),
                  name: brName,
                  category_id: savedCatId,
                  sort_order: existingBr?.sort_order ?? workingBranches.length + 1,
                  is_active: existingBr?.is_active !== false,
                };
                const { data: brData, error: brErr } = await supabase.rpc('admin_upsert_branch', {
                  p_token: session.token,
                  p_data: brPayload,
                });
                const brLogicErr = extractRpcError(brData);
                if (brErr || brLogicErr) {
                  catSyncErrors.push(
                    formatDbError(
                      brErr || new Error(brLogicErr || 'تعذر حفظ الفرع'),
                      `تعذر حفظ الفرع "${brName}"`
                    )
                  );
                  continue;
                }
                const savedBrId = existingBr?.id || extractRpcId(brData);
                syncedBranches += 1;
                if (savedBrId && !workingBranches.some((b) => b.id === savedBrId)) {
                  workingBranches.push({
                    id: savedBrId,
                    category_id: savedCatId,
                    name: brName,
                    sort_order: Number(brPayload.sort_order),
                    is_active: true,
                  });
                }
              }
            }
          }
          } catch (catRowErr) {
            catSyncErrors.push(
              formatDbError(catRowErr, `تعذر مزامنة القسم "${crow.name}"`)
            );
          }
        }

        if (categoryMetaDirty) {
          try {
            const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
            const livePm = await loadLatestPaymentMethodsMap();
            const updatedPaymentMethods = mergeNestedMetaKeys(livePm, localPm, {
              __category_images__: nextImagesMap,
              __category_meta__: nextMetaMap,
            });
            const { data: setRpcData, error: setErr } = await supabase.rpc('admin_update_settings', {
              p_token: session.token,
              p_data: {
                payment_methods: updatedPaymentMethods,
                updated_at: new Date().toISOString(),
              },
            });
            const setLogicErr = extractRpcError(setRpcData);
            if (setErr || setLogicErr) {
              catSyncErrors.push(
                formatDbError(
                  setErr || new Error(setLogicErr || 'تعذر حفظ بيانات الأقسام'),
                  'تعذر حفظ صور/بيانات الأقسام (admin_update_settings)'
                )
              );
            } else {
              setCategoryImages(nextImagesMap);
            }
          } catch (metaErr) {
            catSyncErrors.push(
              formatDbError(metaErr, 'تعذر حفظ صور/بيانات الأقسام (admin_update_settings)')
            );
          }
        }
      }

      let syncedCount = 0;
      if (rows.length > 0) {
        const resolveCatId = (rawName?: string): string | null => {
          if (!rawName) return null;
          const target = normalizeArabicText(rawName);
          const match = allCats.find(
            (c) =>
              normalizeArabicText(c.name) === target ||
              normalizeArabicText(c.slug) === target ||
              c.id === rawName.trim()
          );
          return match && workingCategories.some((c) => c.id === match.id) ? match.id : null;
        };
        const resolveBranchId = (rawName?: string): string | null => {
          if (!rawName || !rawName.trim()) return null;
          const target = normalizeArabicText(rawName);
          const match = workingBranches.find(
            (b) => normalizeArabicText(b.name) === target || b.id === rawName.trim()
          );
          return match ? match.id : null;
        };

        // 1. Pre-load existing products via authenticated RPC so every Excel row receives a unique, normalized code
        const existingRes = await supabase.rpc('admin_get_products', { p_token: session.token });
        const existingLogicErr = extractRpcError(existingRes.data);
        if (existingRes.error || existingLogicErr) {
          throw new Error(
            formatDbError(
              existingRes.error || new Error(existingLogicErr || 'تعذر قراءة المنتجات الحالية'),
              'تعذر قراءة المنتجات الحالية أثناء الاستيراد (admin_get_products)'
            )
          );
        }
        const { list: existingList } = parseProductsAndCostsRpc(existingRes.data);
        const byCode = new Map<string, string>();
        const byName = new Map<string, string>();
        const codeById = new Map<string, string>();
        const usedCodes = new Set<string>();
        for (const item of existingList) {
          const normCode = normalizeProductCode(item.product_code);
          if (normCode) {
            byCode.set(normCode, item.id);
            codeById.set(item.id, normCode);
            usedCodes.add(normCode);
          }
          byName.set(normalizeArabicText(item.name), item.id);
        }

        const preparedRows = rows.map((row) => {
          const catId = resolveCatId(row.category_name);
          const catObj =
            (catId && allCats.find((c) => c.id === catId)) ||
            (row.category_name ? { slug: '', name: row.category_name } : null);
          const catHint = catObj?.slug || catObj?.name || row.name;

          const normIncoming = normalizeProductCode(row.product_code);
          const nameKey = normalizeArabicText(row.name);
          const existingId = (normIncoming && byCode.get(normIncoming)) || byName.get(nameKey) || '';
          const existingStoredCode = existingId ? codeById.get(existingId) || '' : '';

          let finalCode: string;
          if (existingId && !normIncoming && existingStoredCode) {
            finalCode = existingStoredCode;
          } else if (existingId && normIncoming && normIncoming === existingStoredCode) {
            finalCode = existingStoredCode;
          } else {
            finalCode = ensureUniqueProductCode(normIncoming, usedCodes, catHint);
          }

          const brId = resolveBranchId(row.branch_name);
          const extraSpecs = buildProductExtraSpecsPayload(
            row.specs,
            row.before_discount_price,
            row.variants
          );
          const safeImages = (row.images || []).filter(isSafeMediaUrl);

          return {
            ...row,
            name: row.name,
            product_name: row.name,
            product_code: finalCode,
            category_id: catId,
            category_name: row.category_name ?? null,
            branch_id: brId,
            branch_name: row.branch_name ?? null,
            sale_price: row.sale_price,
            before_discount_price: row.before_discount_price ?? null,
            cost_price: row.cost_price ?? null,
            stock_quantity: row.stock_quantity,
            warranty: row.warranty ?? null,
            description: row.description ?? null,
            ...(row.sort_order !== undefined ? { sort_order: row.sort_order } : {}),
            images: safeImages,
            extra_specs: extraSpecs,
          };
        });

        // 2. Import exclusively through the authenticated server-side RPC (zero direct anon writes)
        const { data: bulkRpcData, error: bulkRpcErr } = await supabase.rpc(
          'admin_bulk_import_excel',
          {
            p_token: session.token,
            p_rows: preparedRows,
          }
        );
        const bulkLogicErr = extractRpcError(bulkRpcData);
        if (bulkRpcErr || bulkLogicErr) {
          throw new Error(
            formatDbError(
              bulkRpcErr || new Error(bulkLogicErr || 'تعذر استيراد ملف Excel'),
              'تعذر استيراد ملف Excel عبر admin_bulk_import_excel'
            )
          );
        }

        const rpcObj =
          bulkRpcData && typeof bulkRpcData === 'object' && !Array.isArray(bulkRpcData)
            ? (bulkRpcData as Record<string, unknown>)
            : null;
        const reportedCount = Number(
          typeof bulkRpcData === 'number'
            ? bulkRpcData
            : rpcObj?.synced_count ?? rpcObj?.imported_count ?? rpcObj?.count ?? preparedRows.length
        );
        syncedCount = Number.isFinite(reportedCount) && reportedCount >= 0
          ? reportedCount
          : preparedRows.length;

        if (syncedCount === 0 && preparedRows.length > 0) {
          const skipDetails: string[] = [];
          if (rpcObj) {
            if (rpcObj.skipped_count !== undefined && rpcObj.skipped_count !== null) {
              skipDetails.push(`تم تجاهل ${String(rpcObj.skipped_count)} صف`);
            }
            if (typeof rpcObj.message === 'string' && rpcObj.message.trim()) {
              skipDetails.push(rpcObj.message.trim());
            }
            if (Array.isArray(rpcObj.errors) && rpcObj.errors.length > 0) {
              skipDetails.push(rpcObj.errors.slice(0, 3).map((e) => String(e)).join(' | '));
            }
            if (Array.isArray(rpcObj.warnings) && rpcObj.warnings.length > 0) {
              skipDetails.push(rpcObj.warnings.slice(0, 3).map((w) => String(w)).join(' | '));
            }
          }
          console.warn('[admin] admin_bulk_import_excel returned 0 synced rows', {
            sentCount: preparedRows.length,
            firstRowKeys: Object.keys(preparedRows[0]),
            rpcResponse: bulkRpcData,
          });
          catSyncErrors.push(
            skipDetails.length > 0
              ? `admin_bulk_import_excel: ${skipDetails.join(' — ')}`
              : `admin_bulk_import_excel أعادت 0/${preparedRows.length} منتج بدون رسالة خطأ`
          );
        }
      }

      await Promise.all([refreshAdminProducts(), syncCatalogAfterMutation()]);
      const summaryParts: string[] = [];
      if (rows.length > 0) {
        summaryParts.push(
          syncedCount < rows.length
            ? `${syncedCount}/${rows.length} منتج`
            : `${syncedCount} منتج`
        );
      }
      if (syncedCats > 0) summaryParts.push(`${syncedCats} قسم`);
      if (syncedBranches > 0) summaryParts.push(`${syncedBranches} فرع`);
      const allWarnings = [...catSyncErrors, ...rowErrors];
      notify(
        allWarnings.length > 0
          ? `تمت المزامنة (${summaryParts.join(' · ') || '0'}) مع تنبيهات (${allWarnings.length}): ${allWarnings.slice(0, 3).join(' | ')}`
          : `تم استيراد ومزامنة ${summaryParts.join(' · ')} (${parsed.format.toUpperCase()}) عبر الخادم بنجاح.`
      );
    } catch (err) {
      notify(`فشل الاستيراد: ${(err as Error).message}`);
    } finally {
      if (inputEl) inputEl.value = '';
      setExcelBusy(null);
      setBusy(false);
    }
  };

  const handleOrderStatus = async (orderId: string, nextStatus: OrderStatus) => {
    setBusy(true);
    try {
      const { data: stData, error } = await supabase.rpc('admin_update_order_status', {
        p_token: session.token,
        p_order_id: orderId,
        p_new_status: nextStatus,
      });
      const stLogicErr = extractRpcError(stData);
      if (error || stLogicErr) {
        throw new Error(
          formatDbError(
            error || new Error(stLogicErr || 'تعذر تحديث حالة الطلب'),
            'تعذر تحديث حالة الطلب (admin_update_order_status)'
          )
        );
      }
      await loadAdminTables('orders');
      notify(
        nextStatus === 'cancelled'
          ? 'تم إلغاء الطلب واستعادة الكميات للمخزون.'
          : ['preparing', 'shipped', 'delivered'].includes(nextStatus)
          ? 'تم تحديث حالة الطلب وخصم الكميات من المخزون.'
          : 'تم تحديث حالة الطلب.'
      );
    } catch (err) {
      notify((err as Error).message || 'تعذر تحديث حالة الطلب');
    } finally {
      setBusy(false);
    }
  };

  const resetCategoryForm = () => {
    setEditingCatId(null);
    setCatName('');
    setCatTagline('');
    setCatCardImgUrl('');
    setCatHeroImgUrl('');
    setCatFeaturedProdId('');
    setCatAccent('#4A1525');
    setCatSortOrder(0);
    setCatBadge('');
    setCatIcon('box');
    setCatHero(true);
    setCatIsActive(true);
  };

  const readCategoryMetaMap = (): Record<
    string,
    {
      tagline?: string;
      hero_image_url?: string;
      featured_product_id?: string;
      badge?: string;
    }
  > => {
    const pm = (settings.payment_methods || {}) as Record<string, unknown>;
    const raw = pm.__category_meta__;
    if (!raw || typeof raw !== 'object') return {};
    return { ...(raw as Record<string, { tagline?: string; hero_image_url?: string; featured_product_id?: string; badge?: string }>) };
  };

  const handleCategoryFileUpload = async (
    target: 'card' | 'hero',
    file: File | undefined
  ) => {
    if (!file) return;
    if (target === 'card') setCatCardUploading(true);
    else setCatHeroUploading(true);
    try {
      const url = await uploadImageViaProxy(file, session.token);
      if (!isValidHttpsImageUrl(url)) {
        throw new Error('يجب أن يعيد الرفع رابط HTTPS صالحاً.');
      }
      if (target === 'card') setCatCardImgUrl(url);
      else setCatHeroImgUrl(url);
      notify(target === 'card' ? 'تم رفع صورة كارت القسم بنجاح.' : 'تم رفع صورة الهيرو بنجاح.');
    } catch (err) {
      notify((err as Error).message || 'تعذر رفع الصورة');
    } finally {
      if (target === 'card') {
        setCatCardUploading(false);
        if (catCardFileInputRef.current) catCardFileInputRef.current.value = '';
      } else {
        setCatHeroUploading(false);
        if (catHeroFileInputRef.current) catHeroFileInputRef.current.value = '';
      }
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = catName.trim();
    if (!cleanName) return;

    const cleanCardUrl = catCardImgUrl.trim();
    const cleanHeroUrl = catHeroImgUrl.trim();
    if (cleanCardUrl && (cleanCardUrl.startsWith('data:') || cleanCardUrl.startsWith('blob:') || !isValidHttpsImageUrl(cleanCardUrl))) {
      notify('صورة كارت القسم يجب أن تكون رابط HTTPS صالحاً.');
      return;
    }
    if (cleanHeroUrl && (cleanHeroUrl.startsWith('data:') || cleanHeroUrl.startsWith('blob:') || !isValidHttpsImageUrl(cleanHeroUrl))) {
      notify('صورة الهيرو يجب أن تكون رابط HTTPS صالحاً.');
      return;
    }

    setCatSaving(true);
    try {
      const slugBase = cleanName
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^\u0600-\u06FFa-z0-9-]/g, '');
      const safeOrder = Number.isFinite(Number(catSortOrder)) ? Math.round(Number(catSortOrder)) : 0;

      const corePayload = {
        name: cleanName,
        icon_name: catIcon || 'box',
        accent_color: catAccent || '#4A1525',
        show_in_hero: catHero,
        sort_order: safeOrder,
        is_active: catIsActive,
      };

      const { data: catData, error: catErr } = await supabase.rpc('admin_upsert_category', {
        p_token: session.token,
        p_data: {
          ...corePayload,
          ...(editingCatId
            ? { id: editingCatId }
            : { slug: slugBase || `cat-${Date.now()}` }),
        },
      });
      const catLogicErr = extractRpcError(catData);
      if (catErr || catLogicErr) {
        notify(
          formatDbError(
            catErr || new Error(catLogicErr || 'تعذر حفظ القسم'),
            editingCatId
              ? 'تعذر تعديل القسم (admin_upsert_category)'
              : 'تعذر إضافة القسم (admin_upsert_category)'
          )
        );
        return;
      }
      const savedId = editingCatId || extractRpcId(catData);
      if (!savedId) {
        notify('تم حفظ القسم لكن لم يُعد معرف القسم من admin_upsert_category.');
        await syncCatalogAfterMutation();
        return;
      }

      // Persist optional images & hero metadata safely inside store_settings.payment_methods
      const nextImagesMap = { ...categoryImages };
      if (cleanCardUrl) nextImagesMap[savedId] = cleanCardUrl;
      else delete nextImagesMap[savedId];

      const nextMetaMap = readCategoryMetaMap();
      const entryMeta = {
        ...(catTagline.trim() ? { tagline: catTagline.trim() } : {}),
        ...(cleanHeroUrl ? { hero_image_url: cleanHeroUrl } : {}),
        ...(catFeaturedProdId ? { featured_product_id: catFeaturedProdId } : {}),
        ...(catBadge.trim() ? { badge: catBadge.trim() } : {}),
      };
      if (Object.keys(entryMeta).length > 0) nextMetaMap[savedId] = entryMeta;
      else delete nextMetaMap[savedId];

      const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
      const livePm = await loadLatestPaymentMethodsMap();
      const updatedPaymentMethods = mergeNestedMetaKeys(livePm, localPm, {
        __category_images__: nextImagesMap,
        __category_meta__: nextMetaMap,
      });
      const { data: setRpcData, error: settingsErr } = await supabase.rpc(
        'admin_update_settings',
        {
          p_token: session.token,
          p_data: {
            payment_methods: updatedPaymentMethods,
            updated_at: new Date().toISOString(),
          },
        }
      );
      const setLogicErr = extractRpcError(setRpcData);

      if (settingsErr || setLogicErr) {
        notify(
          formatDbError(
            settingsErr || new Error(setLogicErr || 'تعذر حفظ الصور'),
            'تم حفظ القسم لكن تعذر حفظ الصور/بيانات الهيرو (admin_update_settings)'
          )
        );
        await syncCatalogAfterMutation();
        return;
      }

      setCategoryImages(nextImagesMap);
      const wasEdit = Boolean(editingCatId);
      resetCategoryForm();
      await syncCatalogAfterMutation();
      notify(wasEdit ? 'تم حفظ تعديلات القسم بنجاح.' : 'تم إضافة القسم بنجاح.');
    } finally {
      setCatSaving(false);
    }
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchName.trim()) return;
    const { data: brData, error } = await supabase.rpc('admin_upsert_branch', {
      p_token: session.token,
      p_data: {
        name: branchName.trim(),
        category_id: branchCatId || null,
        sort_order: branches.length + 1,
        is_active: true,
      },
    });
    const brLogicErr = extractRpcError(brData);
    if (error || brLogicErr) {
      return notify(
        formatDbError(
          error || new Error(brLogicErr || 'تعذر إضافة الفرع'),
          'تعذر إضافة الفرع (admin_upsert_branch)'
        )
      );
    }
    setBranchName('');
    await syncCatalogAfterMutation();
    notify('تم إضافة الفرع.');
  };

  const handleOfferImageUpload = async (file: File | undefined) => {
    if (!file) return;
    setOfferImgError(null);
    setOfferUploadingImg(true);
    try {
      const url = await uploadImageViaProxy(file, session.token);
      if (!isSafeMediaUrl(url)) {
        throw new Error('تم رفض رابط الصورة (لا يُسمح بـ base64 أو blob).');
      }
      setOfferDraft((prev) => ({ ...prev, image_url: url }));
      notify('تم رفع صورة العرض بنجاح.');
    } catch (err) {
      setOfferImgError((err as Error).message || 'تعذر رفع الصورة');
    } finally {
      setOfferUploadingImg(false);
      if (offerFileInputRef.current) offerFileInputRef.current.value = '';
    }
  };

  const handleToggleOfferTargetId = (id: string) => {
    setOfferDraft((prev) => {
      const exists = prev.target_ids.includes(id);
      return {
        ...prev,
        target_ids: exists
          ? prev.target_ids.filter((x) => x !== id)
          : [...prev.target_ids, id],
      };
    });
  };

  const handleSelectVisibleOfferTargets = () => {
    const visibleIds = offerScopeItems.map((it) => it.id);
    if (visibleIds.length === 0) return;
    setOfferDraft((prev) => {
      const allSelected = visibleIds.every((id) => prev.target_ids.includes(id));
      if (allSelected) {
        return {
          ...prev,
          target_ids: prev.target_ids.filter((id) => !visibleIds.includes(id)),
        };
      }
      const merged = Array.from(new Set([...prev.target_ids, ...visibleIds]));
      return { ...prev, target_ids: merged };
    });
  };

  const handleStartEditOffer = (o: Offer) => {
    let parsedTargets: string[] = [];
    if (Array.isArray(o.target_ids)) {
      parsedTargets = o.target_ids.map(String).filter(Boolean);
    } else if (typeof o.target_ids === 'string' && o.target_ids.trim()) {
      try {
        const arr = JSON.parse(o.target_ids);
        if (Array.isArray(arr)) parsedTargets = arr.map(String).filter(Boolean);
      } catch {
        parsedTargets = o.target_ids
          .split(/[,\n]+/)
          .map((x) => x.trim())
          .filter(Boolean);
      }
    }
    setEditingOfferId(o.id);
    setOfferScopeSearch('');
    setOfferImgError(null);
    setOfferDraft({
      title: o.title || '',
      description: o.description || '',
      image_url: offerImageOverrides[o.id] || '',
      discount_type: o.discount_type === 'fixed_price' ? 'fixed_price' : 'percentage',
      discount_value: String(o.discount_value ?? 10),
      target_type:
        o.target_type === 'branch' || o.target_type === 'products' || o.target_type === 'category'
          ? o.target_type
          : 'category',
      target_ids: parsedTargets,
      starts_at: toLocalDateTimeInput(o.starts_at),
      ends_at: toLocalDateTimeInput(o.ends_at),
      is_active: Boolean(o.is_active),
    });
  };

  const handleAddOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerDraft.title.trim()) {
      notify('يرجى إدخال عنوان العرض.');
      return;
    }
    const cleanImgUrl = offerDraft.image_url.trim();
    if (cleanImgUrl && !isSafeMediaUrl(cleanImgUrl)) {
      setOfferImgError('لا يُسمح بحفظ صور base64 أو blob، استخدم رفع الصورة أو رابط HTTPS خارجي.');
      return;
    }
    if (offerDraft.target_type !== 'all' && offerDraft.target_ids.length === 0) {
      notify('يرجى تحديد عنصر واحد على الأقل ضمن نطاق التطبيق.');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        title: offerDraft.title.trim(),
        description: offerDraft.description.trim() || null,
        discount_type: offerDraft.discount_type,
        discount_value: Number(offerDraft.discount_value) || 0,
        target_type: offerDraft.target_type,
        target_ids: offerDraft.target_ids,
        starts_at: offerDraft.starts_at ? new Date(offerDraft.starts_at).toISOString() : null,
        ends_at: offerDraft.ends_at ? new Date(offerDraft.ends_at).toISOString() : null,
        is_active: Boolean(offerDraft.is_active),
      };

      const { data: offData, error: offErr } = await supabase.rpc('admin_upsert_offer', {
        p_token: session.token,
        p_data: {
          ...payload,
          ...(editingOfferId ? { id: editingOfferId } : {}),
        },
      });
      const offLogicErr = extractRpcError(offData);
      if (offErr || offLogicErr) {
        throw new Error(
          formatDbError(
            offErr || new Error(offLogicErr || 'تعذر حفظ العرض'),
            'تعذر حفظ العرض (admin_upsert_offer)'
          )
        );
      }
      const savedOfferId = editingOfferId || extractRpcId(offData);

      // Persist optional promo card image inside existing store_settings.payment_methods.__offer_images__ (zero schema changes)
      if (savedOfferId) {
        const prevImg = offerImageOverrides[savedOfferId] || '';
        if (prevImg !== cleanImgUrl) {
          const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
          const livePm = await loadLatestPaymentMethodsMap();
          const nextMap = { ...offerImageOverrides };
          if (cleanImgUrl) nextMap[savedOfferId] = cleanImgUrl;
          else delete nextMap[savedOfferId];
          const updatedPaymentMethods = mergeNestedMetaKeys(livePm, localPm, {
            __offer_images__: nextMap,
          });
          const { data: imgSetData, error: imgSettingsErr } = await supabase.rpc(
            'admin_update_settings',
            {
              p_token: session.token,
              p_data: {
                payment_methods: updatedPaymentMethods,
                updated_at: new Date().toISOString(),
              },
            }
          );
          const imgSetLogicErr = extractRpcError(imgSetData);
          if (imgSettingsErr || imgSetLogicErr) {
            throw new Error(
              formatDbError(
                imgSettingsErr || new Error(imgSetLogicErr || 'تعذر حفظ صورة العرض'),
                'تم حفظ العرض لكن تعذر حفظ صورة العرض (admin_update_settings)'
              )
            );
          }
        }
      }

      const wasEdit = Boolean(editingOfferId);
      setEditingOfferId(null);
      setOfferScopeSearch('');
      setOfferImgError(null);
      setOfferDraft(makeEmptyOfferDraft());
      await Promise.all([loadAdminTables('offers'), syncCatalogAfterMutation()]);
      notify(wasEdit ? 'تم حفظ تعديلات العرض ونشرها.' : 'تم حفظ ونشر العرض بنجاح.');
    } catch (err) {
      notify((err as Error).message || 'تعذر حفظ العرض');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleOfferActive = async (o: Offer) => {
    setBusy(true);
    try {
      const { data: togData, error } = await supabase.rpc('admin_upsert_offer', {
        p_token: session.token,
        p_data: {
          id: o.id,
          title: o.title,
          description: o.description ?? null,
          discount_type: o.discount_type,
          discount_value: o.discount_value,
          target_type: o.target_type,
          target_ids: o.target_ids,
          starts_at: o.starts_at ?? null,
          ends_at: o.ends_at ?? null,
          is_active: !o.is_active,
        },
      });
      const togLogicErr = extractRpcError(togData);
      if (error || togLogicErr) {
        throw error || new Error(togLogicErr || 'تعذر تحديث حالة العرض');
      }
      await Promise.all([loadAdminTables('offers'), syncCatalogAfterMutation()]);
      notify(!o.is_active ? 'تم تشغيل العرض.' : 'تم إيقاف العرض مؤقتاً.');
    } catch (err) {
      notify(formatDbError(err, 'تعذر تحديث حالة العرض (admin_upsert_offer)'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteOffer = async (o: Offer) => {
    setBusy(true);
    try {
      const { data: delData, error } = await supabase.rpc('admin_delete_offer', {
        p_token: session.token,
        p_id: o.id,
      });
      const delLogicErr = extractRpcError(delData);
      if (error || delLogicErr) {
        throw error || new Error(delLogicErr || 'تعذر حذف العرض');
      }
      if (offerImageOverrides[o.id]) {
        const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
        const livePm = await loadLatestPaymentMethodsMap();
        const nextMap = { ...offerImageOverrides };
        delete nextMap[o.id];
        const updatedPaymentMethods = mergeNestedMetaKeys(livePm, localPm, {
          __offer_images__: nextMap,
        });
        const { data: imgDelData, error: imgDelErr } = await supabase.rpc(
          'admin_update_settings',
          {
            p_token: session.token,
            p_data: {
              payment_methods: updatedPaymentMethods,
              updated_at: new Date().toISOString(),
            },
          }
        );
        const imgDelLogicErr = extractRpcError(imgDelData);
        if (imgDelErr || imgDelLogicErr) {
          throw new Error(
            formatDbError(
              imgDelErr || new Error(imgDelLogicErr || 'تعذر تحديث الإعدادات'),
              'تم حذف العرض لكن تعذر تحديث إعدادات الصور (admin_update_settings)'
            )
          );
        }
      }
      if (editingOfferId === o.id) {
        setEditingOfferId(null);
        setOfferDraft(makeEmptyOfferDraft());
      }
      await Promise.all([loadAdminTables('offers'), syncCatalogAfterMutation()]);
      notify('تم حذف العرض.');
    } catch (err) {
      notify((err as Error).message || 'تعذر حذف العرض');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePromoBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setPromoBannerSaving(true);
    try {
      const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
      const livePm = await loadLatestPaymentMethodsMap();
      const rawPromoBanner =
        livePm.__promo_banner__ &&
        typeof livePm.__promo_banner__ === 'object' &&
        !Array.isArray(livePm.__promo_banner__)
          ? (livePm.__promo_banner__ as Record<string, unknown>)
          : localPm.__promo_banner__ &&
              typeof localPm.__promo_banner__ === 'object' &&
              !Array.isArray(localPm.__promo_banner__)
            ? (localPm.__promo_banner__ as Record<string, unknown>)
            : {};
      const endsAtIso = promoBannerDraft.ends_at_local
        ? new Date(promoBannerDraft.ends_at_local).toISOString()
        : '';
      const updatedPaymentMethods = mergeNestedMetaKeys(livePm, localPm, {
        __promo_banner__: {
          ...rawPromoBanner,
          enabled: Boolean(promoBannerDraft.enabled),
          title: promoBannerDraft.title.trim(),
          subtitle: promoBannerDraft.subtitle.trim(),
          cta_label: promoBannerDraft.cta_label.trim() || 'تسوّق العروض',
          ends_at: endsAtIso,
        },
      });
      const { data: bannerData, error } = await supabase.rpc('admin_update_settings', {
        p_token: session.token,
        p_data: {
          payment_methods: updatedPaymentMethods,
          updated_at: new Date().toISOString(),
        },
      });
      const bannerLogicErr = extractRpcError(bannerData);
      if (error || bannerLogicErr) {
        notify(
          formatDbError(
            error || new Error(bannerLogicErr || 'تعذر حفظ بانر العد التنازلي'),
            'تعذر حفظ بانر العد التنازلي (admin_update_settings)'
          )
        );
        return;
      }
      await syncCatalogAfterMutation();
      notify('تم حفظ إعدادات بانر العد التنازلي بنجاح.');
    } finally {
      setPromoBannerSaving(false);
    }
  };

  const handleSavePromoMarquee = async (e: React.FormEvent) => {
    e.preventDefault();
    setPromoMarqueeSaving(true);
    try {
      const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
      const livePm = await loadLatestPaymentMethodsMap();
      const rawPromoMarquee =
        livePm.__promo_marquee__ &&
        typeof livePm.__promo_marquee__ === 'object' &&
        !Array.isArray(livePm.__promo_marquee__)
          ? (livePm.__promo_marquee__ as Record<string, unknown>)
          : localPm.__promo_marquee__ &&
              typeof localPm.__promo_marquee__ === 'object' &&
              !Array.isArray(localPm.__promo_marquee__)
            ? (localPm.__promo_marquee__ as Record<string, unknown>)
            : {};
      const enabled = Boolean(promoMarqueeDraft.enabled);
      const parsedDraftPhrases = parsePromoMarqueeLines(promoMarqueeDraft.text);
      const existingRawPhrases = Array.isArray(rawPromoMarquee.phrases)
        ? rawPromoMarquee.phrases.map((p) => String(p || '').trim()).filter(Boolean)
        : [];
      const phrases =
        parsedDraftPhrases.length > 0
          ? parsedDraftPhrases
          : enabled
            ? existingRawPhrases.length > 0
              ? existingRawPhrases
              : [...DEFAULT_PROMO_MARQUEE.phrases]
            : [];
      const speedSeconds = Math.max(
        12,
        Math.min(
          90,
          Math.round(
            Number(promoMarqueeDraft.speed_seconds) ||
              DEFAULT_PROMO_MARQUEE.speed_seconds ||
              28
          )
        )
      );
      const rawSelectedDuration = Math.round(Number(promoMarqueeDraft.duration_seconds) || 0);
      const isAllowedTimed = PROMO_MARQUEE_DURATION_OPTIONS.some(
        (opt) => opt.value > 0 && opt.value === rawSelectedDuration
      );
      const selectedDuration = isAllowedTimed ? rawSelectedDuration : 0;
      const nextMarqueePayload: Record<string, unknown> = {
        ...rawPromoMarquee,
        enabled,
        phrases,
        speed_seconds: speedSeconds,
        visibility_mode: selectedDuration > 0 ? 'timed' : 'permanent',
        duration_seconds: selectedDuration,
      };
      delete nextMarqueePayload.speed;
      const updatedPaymentMethods = mergeNestedMetaKeys(livePm, localPm, {
        __promo_marquee__: nextMarqueePayload,
      });
      const { data: marqueeData, error } = await supabase.rpc('admin_update_settings', {
        p_token: session.token,
        p_data: {
          payment_methods: updatedPaymentMethods,
          updated_at: new Date().toISOString(),
        },
      });
      const marqueeLogicErr = extractRpcError(marqueeData);
      if (error || marqueeLogicErr) {
        notify(
          formatDbError(
            error || new Error(marqueeLogicErr || 'تعذر حفظ الشريط الترويجي المتحرك'),
            'تعذر حفظ الشريط الترويجي المتحرك (admin_update_settings)'
          )
        );
        return;
      }
      setPromoMarqueeDraft({
        enabled,
        text: phrases.join('\n'),
        speed_seconds: speedSeconds,
        duration_seconds: selectedDuration,
      });
      await syncCatalogAfterMutation();
      notify('تم حفظ إعدادات الشريط الترويجي المتحرك بنجاح.');
    } finally {
      setPromoMarqueeSaving(false);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expDraft.title.trim()) return;
    const { data: expData, error } = await supabase.rpc('admin_upsert_expense', {
      p_token: session.token,
      p_data: {
        title: expDraft.title.trim(),
        category: expDraft.category,
        amount: Number(expDraft.amount) || 0,
        expense_date: expDraft.expense_date,
        notes: expDraft.notes.trim() || null,
      },
    });
    const expLogicErr = extractRpcError(expData);
    if (error || expLogicErr) {
      return notify(
        formatDbError(
          error || new Error(expLogicErr || 'تعذر تسجيل المصروف'),
          'تعذر تسجيل المصروف (admin_upsert_expense)'
        )
      );
    }
    setExpDraft({
      title: '',
      category: 'عام',
      amount: '',
      expense_date: new Date().toISOString().slice(0, 10),
      notes: '',
    });
    await loadAdminTables('expenses');
    notify('تم تسجيل المصروف.');
  };

  const handleAddGov = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGovName.trim()) return;
    setBusy(true);
    try {
      const { data: govData, error } = await supabase.rpc('admin_upsert_governorate', {
        p_token: session.token,
        p_data: {
          name: newGovName.trim(),
          shipping_fee: Math.max(0, Number(newGovFee) || 0),
          is_active: newGovActive,
          sort_order: allGovernorates.length + 1,
        },
      });
      const govLogicErr = extractRpcError(govData);
      if (error || govLogicErr) {
        throw error || new Error(govLogicErr || 'تعذر إضافة المحافظة');
      }
      setNewGovName('');
      setNewGovFee('70');
      setNewGovActive(true);
      await Promise.all([loadAdminTables('shipping'), syncCatalogAfterMutation()]);
      notify('تم إضافة المحافظة بنجاح.');
    } catch (err) {
      notify(formatDbError(err, 'تعذر إضافة المحافظة (admin_upsert_governorate)'));
    } finally {
      setBusy(false);
    }
  };

  const handleStartEditGov = (gov: Governorate) => {
    setEditingGovId(gov.id);
    setEditingGovDraft({
      name: gov.name,
      shipping_fee: String(gov.shipping_fee ?? 0),
      is_active: Boolean(gov.is_active),
    });
  };

  const handleSaveGovEdit = async (govId: string) => {
    if (!editingGovDraft.name.trim()) {
      notify('اسم المحافظة مطلوب.');
      return;
    }
    setBusy(true);
    try {
      const { data: govData, error } = await supabase.rpc('admin_upsert_governorate', {
        p_token: session.token,
        p_data: {
          id: govId,
          name: editingGovDraft.name.trim(),
          shipping_fee: Math.max(0, Number(editingGovDraft.shipping_fee) || 0),
          is_active: editingGovDraft.is_active,
        },
      });
      const govLogicErr = extractRpcError(govData);
      if (error || govLogicErr) {
        throw error || new Error(govLogicErr || 'تعذر تعديل المحافظة');
      }
      setEditingGovId(null);
      await Promise.all([loadAdminTables('shipping'), syncCatalogAfterMutation()]);
      notify('تم حفظ تعديلات المحافظة.');
    } catch (err) {
      notify(formatDbError(err, 'تعذر تعديل المحافظة (admin_upsert_governorate)'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGov = async (gov: Governorate) => {
    setBusy(true);
    try {
      const { data: delData, error } = await supabase.rpc('admin_delete_governorate', {
        p_token: session.token,
        p_id: gov.id,
      });
      const delLogicErr = extractRpcError(delData);
      if (error || delLogicErr) {
        throw error || new Error(delLogicErr || 'تعذر حذف المحافظة');
      }
      if (editingGovId === gov.id) setEditingGovId(null);
      await Promise.all([loadAdminTables('shipping'), syncCatalogAfterMutation()]);
      notify(`تم حذف ${gov.name}.`);
    } catch (err) {
      notify(formatDbError(err, 'تعذر حذف المحافظة (admin_delete_governorate)'));
    } finally {
      setBusy(false);
    }
  };

  const handleMarkAllLogsRead = async () => {
    try {
      const { data, error } = await supabase.rpc('admin_mark_logs_read', {
        p_token: session.token,
      });
      if (error) {
        notify(formatDbError(error, 'تعذر تحديث السجلات (admin_mark_logs_read)'));
        return;
      }
      if (data && typeof data === 'object' && (data as { ok?: boolean }).ok === false) {
        notify(
          String((data as { error?: string }).error || 'تعذر تحديث السجلات في قاعدة البيانات')
        );
        return;
      }
      setLogs((prev) => prev.map((lg) => ({ ...lg, is_read: true })));
      await loadAdminTables('logs');
      notify('تم تحديد جميع السجلات كمقروءة.');
    } catch (err) {
      notify(formatDbError(err, 'تعذر تحديث السجلات'));
    }
  };

  const handleClearAllLogs = async () => {
    setLogDeleteBusy(true);
    try {
      const { data, error } = await supabase.rpc('admin_clear_activity_logs', {
        p_token: session.token,
      });
      const logicErr = extractRpcError(data);
      if (error || logicErr) {
        notify(
          formatDbError(
            error || new Error(logicErr || 'تعذر حذف سجل الإشعارات'),
            'تعذر حذف سجل الإشعارات (admin_clear_activity_logs)'
          )
        );
        return;
      }
      setLogClearConfirmStep(0);
      await loadAdminTables('logs');
      notify('تم حذف سجل الإشعارات بالكامل من قاعدة البيانات.');
    } catch (err) {
      notify(formatDbError(err, 'تعذر حذف سجل الإشعارات (admin_clear_activity_logs)'));
    } finally {
      setLogDeleteBusy(false);
    }
  };

  const handleDeleteSingleLog = async (target: ActivityLog) => {
    setLogDeleteBusy(true);
    try {
      const { data, error } = await supabase.rpc('admin_delete_activity_log', {
        p_token: session.token,
        p_log_id: target.id,
      });
      const logicErr = extractRpcError(data);
      if (error || logicErr) {
        notify(
          formatDbError(
            error || new Error(logicErr || 'تعذر حذف السجل'),
            'تعذر حذف السجل (admin_delete_activity_log)'
          )
        );
        return;
      }
      setLogPendingDelete(null);
      await loadAdminTables('logs');
      notify('تم حذف السجل المحدد من قاعدة البيانات.');
    } catch (err) {
      notify(formatDbError(err, 'تعذر حذف السجل (admin_delete_activity_log)'));
    } finally {
      setLogDeleteBusy(false);
    }
  };

  const handleClearAllOrders = async () => {
    setOrdersDeleteBusy(true);
    try {
      const { data, error } = await supabase.rpc('admin_clear_orders', {
        p_token: session.token,
      });
      const logicErr = extractRpcError(data);
      if (error || logicErr) {
        notify(
          formatDbError(
            error || new Error(logicErr || 'تعذر مسح سجل الأوردرات'),
            'تعذر مسح سجل الأوردرات (admin_clear_orders)'
          )
        );
        return;
      }
      setOrdersDeleteModalOpen(false);
      setOrdersDeleteMode('menu');
      setOrderPendingDelete(null);
      await loadAdminTables('orders');
      notify('تم مسح سجل الأوردرات بالكامل من قاعدة البيانات.');
    } catch (err) {
      notify(formatDbError(err, 'تعذر مسح سجل الأوردرات (admin_clear_orders)'));
    } finally {
      setOrdersDeleteBusy(false);
    }
  };

  const handleDeleteSingleOrder = async (target: Order) => {
    setOrdersDeleteBusy(true);
    try {
      const { data, error } = await supabase.rpc('admin_delete_order', {
        p_token: session.token,
        p_order_id: target.id,
      });
      const logicErr = extractRpcError(data);
      if (error || logicErr) {
        notify(
          formatDbError(
            error || new Error(logicErr || 'تعذر حذف الطلب'),
            'تعذر حذف الطلب (admin_delete_order)'
          )
        );
        return;
      }
      setOrderPendingDelete(null);
      await loadAdminTables('orders');
      notify(`تم حذف الطلب #${target.order_number || target.invoice_code || target.id} بنجاح.`);
    } catch (err) {
      notify(formatDbError(err, 'تعذر حذف الطلب (admin_delete_order)'));
    } finally {
      setOrdersDeleteBusy(false);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = normalizeArabicText(logSearch);
    return logs.filter((lg) => {
      const rawActorType = String(lg.actor_type || '').trim().toLowerCase();
      const bucket =
        rawActorType === 'staff'
          ? 'staff'
          : rawActorType === 'admin'
            ? 'admin'
            : 'system';
      if (logActorFilter !== 'all' && bucket !== logActorFilter) return false;
      if (!q) return true;
      const summary = String((lg as ActivityLog & { summary?: string | null }).summary || '');
      const haystack = normalizeArabicText(
        `${lg.id} ${lg.action} ${summary} ${lg.entity_type || ''} ${lg.entity_id || ''} ${lg.actor_name || ''} ${lg.actor_type || ''}`
      );
      return haystack.includes(q);
    });
  }, [logs, logSearch, logActorFilter]);

  const filteredOrdersForDelete = useMemo(() => {
    const q = normalizeArabicText(ordersDeleteSearch);
    if (!q) return orders;
    return orders.filter((o) =>
      normalizeArabicText(
        `${o.order_number || ''} ${o.invoice_code || ''} ${o.customer_name || ''} ${o.customer_phone || ''} ${o.id}`
      ).includes(q)
    );
  }, [orders, ordersDeleteSearch]);

  const shippingStopped = isStoreShippingStopped(settings);
  const unreadLogsCount = logs.filter((lg) => !lg.is_read).length;
  const newOrdersCount = orders.filter((o) => o.status === 'new').length;

  return (
    <div className="fixed inset-0 z-[55] flex flex-col bg-[#FAF7F5] text-[#1F1216]">
      {/* Clean Top Bar (no horizontal tab strip) */}
      <div className="no-print flex items-center justify-between gap-3 border-b border-[#D6C7BE] bg-white px-4 py-3 shadow-xs sm:px-6 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="فتح قائمة الإدارة"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] text-[#350D19] hover:border-[#D97706] lg:hidden cursor-pointer"
          >
            <Menu className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate font-display text-base font-extrabold text-[#350D19] sm:text-lg">
              لوحة إدارة {normalizeStoreSettings(settings).store_name}
            </h1>
            <p className="truncate text-[11px] text-[#5C474E]">
              {session.actor_name} · {session.actor_type === 'admin' ? 'مدير عام' : 'موظف'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {can('logs') && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('logs');
                setSidebarOpen(false);
              }}
              aria-label="النشاط والإشعارات"
              title="النشاط والإشعارات"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] text-[#350D19] transition hover:border-[#D97706] cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadLogsCount > 0 && (
                <span className="absolute -left-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#E11D48] px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                  {unreadLogsCount > 99 ? '99+' : unreadLogsCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            disabled={headerRefreshing}
            onClick={async () => {
              setHeaderRefreshing(true);
              try {
                const [tableErrs, catalogErr] = await Promise.all([
                  loadAdminTables('all'),
                  onRefreshCatalog(),
                ]);
                const allErrs = [
                  ...tableErrs,
                  ...(typeof catalogErr === 'string' && catalogErr ? [catalogErr] : []),
                ];
                if (allErrs.length > 0) {
                  notify(allErrs[0]);
                } else {
                  notify('تم تحديث بيانات اللوحة والمتجر بنجاح.');
                }
              } catch (err) {
                notify((err as Error).message || 'تعذر تحديث البيانات.');
              } finally {
                setHeaderRefreshing(false);
              }
            }}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 text-xs font-bold text-[#350D19] cursor-pointer hover:border-[#D97706] disabled:cursor-not-allowed disabled:opacity-60"
            title="تحديث البيانات"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${headerRefreshing ? 'animate-spin' : ''}`} />
            <span className="hidden md:inline">{headerRefreshing ? 'جاري التحديث...' : 'تحديث'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              clearAdminHash();
              onClose();
            }}
            aria-label="العودة للمتجر"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-[#350D19] to-[#6B1D34] px-3.5 py-2 text-xs font-bold text-white shadow-xs cursor-pointer hover:brightness-110"
          >
            <X className="h-4 w-4" />
            <span className="hidden sm:inline">العودة للمتجر</span>
          </button>
          <button
            type="button"
            onClick={() => {
              clearAdminHash();
              onLogout();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3 py-2 text-xs font-bold text-[#E11D48] cursor-pointer hover:bg-[#FFE4E6]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden md:inline">خروج</span>
          </button>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div className="no-print fixed left-4 top-20 z-[80] rounded-xl border border-white/20 bg-[#350D19] px-4 py-2.5 text-xs font-bold text-white shadow-xl">
          {toast}
        </div>
      )}

      {/* Body: Desktop Vertical Right Sidebar + Mobile Drawer + Main Content */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Mobile Backdrop */}
        {sidebarOpen && (
          <div
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
            className="no-print fixed inset-0 z-40 bg-[#1F1216]/45 backdrop-blur-[1px] lg:hidden"
          />
        )}

        {/* Vertical Right Sidebar (RTL) */}
        <aside
          aria-label="أقسام لوحة الإدارة"
          className={`no-print fixed inset-y-0 right-0 z-50 flex w-64 flex-col border-l border-[#D6C7BE] bg-white shadow-xl transition-transform duration-200 lg:static lg:z-auto lg:w-64 lg:shrink-0 lg:translate-x-0 lg:shadow-none ${
            sidebarOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <div className="flex items-center justify-between border-b border-[#D6C7BE] px-4 py-3 lg:hidden">
            <span className="font-display text-sm font-extrabold text-[#350D19]">أقسام الإدارة</span>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="إغلاق القائمة"
              className="rounded-lg p-1.5 text-[#5C474E] hover:bg-[#FAF7F5] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto p-3 space-y-1">
            {allowedTabs.map((t) => {
              const active = activeTab === t.id;
              const badgeCount =
                t.id === 'logs'
                  ? unreadLogsCount
                  : t.id === 'orders'
                  ? newOrdersCount
                  : 0;
              const badgeColor =
                t.id === 'logs' ? 'bg-[#E11D48] text-white' : 'bg-[#EA580C] text-white';

              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(t.id);
                    setSidebarOpen(false);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-right text-xs font-bold transition cursor-pointer ${
                    active
                      ? 'bg-gradient-to-l from-[#350D19] to-[#6B1D34] text-white shadow-sm'
                      : 'text-[#3B242B] hover:bg-[#FAF7F5] hover:text-[#350D19]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className={active ? 'text-[#FBBF24]' : 'text-[#D97706]'}>{t.icon}</span>
                    <span className="truncate">{t.label}</span>
                  </span>
                  {badgeCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                        active ? 'bg-white/20 text-white' : badgeColor
                      }`}
                    >
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Content */}
        <div className="flex-1 min-w-0 box-border overflow-y-auto overflow-x-clip p-4 sm:p-6">
          <div className="mx-auto max-w-6xl min-w-0 box-border">
            {adminLoadErrors.length > 0 && (
              <div
                role="alert"
                className="mb-4 rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] p-4 text-xs text-[#BE123C]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="flex items-center gap-1.5 font-extrabold">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>تنبيه صلاحيات / تحميل من قاعدة البيانات:</span>
                    </p>
                    <ul className="list-disc space-y-0.5 pr-5 font-semibold">
                      {adminLoadErrors.map((msg, idx) => (
                        <li key={idx}>{msg}</li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAdminLoadErrors([])}
                    className="rounded-lg border border-[#FECDD3] bg-white px-2.5 py-1 text-[11px] font-bold text-[#BE123C] cursor-pointer"
                  >
                    إخفاء
                  </button>
                </div>
              </div>
            )}
            {/* ITEM 7: ORDERS CARDS */}
            {activeTab === 'orders' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <h2 className="font-display text-lg font-extrabold text-[#3B242B]">
                    الأوردرات ({orders.length})
                  </h2>
                  <p className="text-xs text-[#6E565E]">
                    التحويل إلى «قيد التجهيز / تم الشحن / تم التسليم» يخصم المخزون تلقائياً، و«ملغي» يسترجع الكميات.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOrdersDeleteMode('menu');
                    setOrdersDeleteSearch('');
                    setOrderPendingDelete(null);
                    setOrdersDeleteModalOpen(true);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2 text-xs font-bold text-[#BE123C] transition hover:bg-[#FFE4E6] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>مسح سجل الأوردرات</span>
                </button>
              </div>

              {orders.length === 0 ? (
                <div className="rounded-2xl border border-[#E7DED8] bg-white p-10 text-center text-sm text-[#6E565E]">
                  لا توجد طلبات مسجّلة حتى الآن.
                </div>
              ) : (
                <div className="grid gap-4">
                  {orders.map((ord) => {
                    const paymentLabel = getPaymentMethodLabel(
                      ord.payment_method,
                      ord.payment_channel,
                      settings
                    );
                    const itemsList = ord.items || [];
                    const statusBadgeTone =
                      ord.payment_status === 'paid'
                        ? 'bg-[#4A1525] text-white'
                        : ord.payment_status === 'failed'
                        ? 'bg-[#E11D48] text-white'
                        : ord.payment_status === 'pending'
                        ? 'bg-[#F59E0B] text-white'
                        : 'bg-[#FAF7F5] text-[#6B1D34] border border-[#E7DED8]';

                    return (
                      <article
                        key={ord.id}
                        className="overflow-hidden rounded-2xl border border-[#E7DED8] bg-white shadow-xs"
                      >
                        {/* Card Header */}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7DED8] bg-[#FAF7F5] px-4 py-3">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-mono text-base font-extrabold text-[#6B1D34] tabular-nums">
                              #{ord.order_number || '—'}
                            </span>
                            {ord.invoice_code && (
                              <span dir="ltr" className="rounded-lg border border-[#E7DED8] bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-[#3B242B]">
                                {ord.invoice_code}
                              </span>
                            )}
                            <span className="text-[11px] text-[#6E565E]">
                              {formatCairoDateTime(ord.created_at)}
                            </span>
                            <span className={`rounded-lg px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeTone}`}>
                              {paymentLabel}
                              {ord.payment_status ? ` · ${ord.payment_status}` : ''}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <label className="text-[11px] font-bold text-[#5C474E]">
                              حالة الطلب:
                            </label>
                            <select
                              value={ord.status}
                              onChange={(e) =>
                                void handleOrderStatus(ord.id, e.target.value as OrderStatus)
                              }
                              className="rounded-xl border border-[#E7DED8] bg-white px-3 py-1.5 text-xs font-bold text-[#6B1D34] focus:border-[#4A1525] focus:outline-none cursor-pointer"
                            >
                              {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map((st) => (
                                <option key={st} value={st}>
                                  {ORDER_STATUS_LABELS[st]}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Stock deduction/restoration notice */}
                        <div
                          className={`flex items-center gap-2 border-b border-[#E7DED8] px-4 py-1.5 text-[11px] font-semibold ${
                            ord.status === 'cancelled'
                              ? 'bg-[#FFF1F2] text-[#E11D48]'
                              : ord.stock_deducted || ['preparing', 'shipped', 'delivered'].includes(ord.status)
                              ? 'bg-[#FAF7F5] text-[#B45309]'
                              : 'bg-slate-50 text-[#5C474E]'
                          }`}
                        >
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {ord.status === 'cancelled'
                              ? 'طلب ملغي — تم استرجاع الكميات إلى المخزون تلقائياً.'
                              : ord.stock_deducted || ['preparing', 'shipped', 'delivered'].includes(ord.status)
                              ? 'تم خصم الكميات من المخزون تلقائياً لهذا الطلب.'
                              : 'لم يُخصم من المخزون بعد — يُخصم تلقائياً عند النقل إلى «قيد التجهيز» أو ما بعدها.'}
                          </span>
                        </div>

                        {/* Customer / Address / Notes block */}
                        <div className="grid gap-3 border-b border-[#E7DED8] bg-white px-4 py-3 text-xs sm:grid-cols-3">
                          <div>
                            <p className="font-bold text-[#8C737B]">العميل</p>
                            <p className="mt-0.5 text-sm font-bold text-[#3B242B]">{ord.customer_name}</p>
                            <p dir="ltr" className="font-mono text-xs text-[#6B1D34] text-right">
                              {ord.customer_phone}
                            </p>
                            {ord.customer_phone_2 && (
                              <p dir="ltr" className="font-mono text-[11px] text-[#6E565E] text-right">
                                {ord.customer_phone_2}
                              </p>
                            )}
                          </div>
                          <div>
                            <p className="font-bold text-[#8C737B]">العنوان والمحافظة</p>
                            <p className="mt-0.5 font-semibold text-[#3B242B]">
                              {ord.governorate_name || '—'}
                            </p>
                            <p className="mt-0.5 text-[#5C474E]">{ord.address || '—'}</p>
                          </div>
                          <div>
                            <p className="font-bold text-[#8C737B]">ملاحظات / مرجع الدفع</p>
                            <p className="mt-0.5 text-[#5C474E]">{ord.notes || 'لا توجد ملاحظات'}</p>
                            {ord.payment_reference && (
                              <p dir="ltr" className="mt-1 font-mono text-[11px] font-semibold text-[#06B6D4] text-right">
                                Ref: {ord.payment_reference}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Items Table */}
                        <div className="max-w-full min-w-0 overflow-x-auto px-3 py-3 sm:px-4">
                          <table className="w-full min-w-[440px] text-right text-xs">
                            <thead>
                              <tr className="border-b border-[#E7DED8] text-[#6E565E]">
                                <th className="py-2 font-bold">الكود</th>
                                <th className="py-2 font-bold">المنتج</th>
                                <th className="py-2 text-center font-bold">الكمية</th>
                                <th className="py-2 text-left font-bold">سعر الوحدة</th>
                                <th className="py-2 text-left font-bold">الإجمالي</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#F0E9E4]">
                              {itemsList.length > 0 ? (
                                itemsList.map((item, idx) => (
                                  <tr key={item.id || `${ord.id}-item-${idx}`}>
                                    <td className="py-2 font-mono text-[11px] text-[#6E565E]">
                                      {resolveDisplayProductCode(item) || '—'}
                                    </td>
                                    <td className="py-2 font-semibold text-[#3B242B]">
                                      {item.product_name}
                                      {item.variant_label && (
                                        <span className="mr-1.5 text-[11px] text-[#06B6D4]">
                                          ({item.variant_label})
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2 text-center font-mono font-bold tabular-nums">
                                      {item.quantity}
                                    </td>
                                    <td className="py-2 text-left font-mono tabular-nums">
                                      {formatCurrency(item.unit_price)}
                                    </td>
                                    <td className="py-2 text-left font-mono font-bold text-[#6B1D34] tabular-nums">
                                      {formatCurrency(item.line_total || item.unit_price * item.quantity)}
                                    </td>
                                  </tr>
                                ))
                              ) : (
                                <tr>
                                  <td colSpan={5} className="py-3 text-center text-[#8C737B]">
                                    تفاصيل الأصناف غير محمّلة لهذا الطلب
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>

                          {/* Totals & Print */}
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#E7DED8] pt-3 text-xs">
                            <button
                              type="button"
                              onClick={() => setPrintOrder(ord)}
                              className="no-print inline-flex items-center gap-1.5 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-1.5 text-xs font-bold text-[#4A1525] cursor-pointer hover:border-[#D97706] hover:bg-white"
                            >
                              <Printer className="h-3.5 w-3.5" />
                              <span>طباعة فاتورة</span>
                            </button>
                            <div className="flex flex-wrap items-center justify-end gap-6">
                              <span className="text-[#5C474E]">
                                المجموع الفرعي:{' '}
                                <strong className="font-mono text-[#3B242B] tabular-nums">
                                  {formatCurrency(ord.subtotal)}
                                </strong>
                              </span>
                              {Number(ord.discount_total || 0) > 0 && (
                                <span className="font-semibold text-[#F97316]">
                                  الخصم:{' '}
                                  <strong className="font-mono tabular-nums">
                                    -{formatCurrency(Number(ord.discount_total || 0))}
                                  </strong>
                                </span>
                              )}
                              <span className="text-[#5C474E]">
                                الشحن:{' '}
                                <strong className="font-mono text-[#3B242B] tabular-nums">
                                  {Number(ord.shipping_fee || 0) > 0
                                    ? formatCurrency(Number(ord.shipping_fee || 0))
                                    : 'مجاني'}
                                </strong>
                              </span>
                              <span className="text-sm font-extrabold text-[#6B1D34]">
                                الإجمالي:{' '}
                                <span className="font-mono tabular-nums">
                                  {formatCurrency(
                                    ord.total_amount ??
                                      Math.max(0, Number(ord.subtotal || 0)) +
                                        Math.max(0, Number(ord.shipping_fee || 0))
                                  )}
                                </span>
                              </span>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* CATEGORIES & BRANCHES ("الأقسام والفروع والهيرو" matching reference 556/5566, real Supabase data only) */}
          {activeTab === 'categories' && (() => {
            const categoryMetaMap = readCategoryMetaMap();
            const sortedRealCategories = [...categories].sort(
              (a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)
            );
            const ICON_OPTIONS: { value: string; label: string }[] = [
              { value: 'box', label: 'عام' },
              { value: 'wind', label: 'مكانس كهربائية' },
              { value: 'coffee', label: 'مكن القهوة' },
              { value: 'sparkles', label: 'أجهزة البخار' },
              { value: 'flame', label: 'قلايات' },
              { value: 'utensils', label: 'مطبخ / حلل' },
              { value: 'home', label: 'منزل' },
              { value: 'gift', label: 'هدايا' },
            ];

            return (
              <div className="space-y-6">
                <div
                  ref={catFormTopRef}
                  className="rounded-2xl border border-[#E7DED8] bg-white p-5 sm:p-6 shadow-xs"
                >
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-extrabold text-[#1F1216]">
                      {editingCatId ? 'تعديل القسم' : 'إضافة قسم جديد'}
                    </h2>
                    {editingCatId && (
                      <button
                        type="button"
                        onClick={resetCategoryForm}
                        className="rounded-lg border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-1.5 text-xs font-bold text-[#4A1525] hover:border-[#D97706] cursor-pointer"
                      >
                        إلغاء التعديل
                      </button>
                    )}
                  </div>

                  <form onSubmit={handleAddCategory} className="space-y-4">
                    {/* Row 1: اسم القسم * | الجملة التسويقية في الهيرو */}
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-[#1F1216]">
                          اسم القسم <span className="text-[#E11D48]">*</span>
                        </label>
                        <input
                          required
                          value={catName}
                          onChange={(e) => setCatName(e.target.value)}
                          className="h-11 w-full rounded-xl border border-[#D6C7BE] bg-white px-3.5 text-sm text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-[#1F1216]">
                          الجملة التسويقية في الهيرو
                        </label>
                        <input
                          value={catTagline}
                          onChange={(e) => setCatTagline(e.target.value)}
                          className="h-11 w-full rounded-xl border border-[#D6C7BE] bg-white px-3.5 text-sm text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                        />
                      </div>
                    </div>

                    {/* Row 2: صورة كارت القسم | صورة الهيرو (رفّ الجهاز) */}
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-[#1F1216]">
                          صورة كارت القسم
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            dir="ltr"
                            value={catCardImgUrl}
                            onChange={(e) => setCatCardImgUrl(e.target.value)}
                            placeholder="(اختياري) https://..."
                            className="h-11 min-w-0 flex-1 rounded-xl border border-[#D6C7BE] bg-white px-3.5 text-left text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                          />
                          <input
                            ref={catCardFileInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) =>
                              void handleCategoryFileUpload('card', e.target.files?.[0])
                            }
                          />
                          <button
                            type="button"
                            disabled={catCardUploading}
                            onClick={() => catCardFileInputRef.current?.click()}
                            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#4A1525] px-4 text-xs font-bold text-[#FBBF24] transition hover:bg-[#350D19] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            {catCardUploading ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5" />
                            )}
                            <span>رفع صورة</span>
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-[#1F1216]">
                          صورة الهيرو (رفّ الجهاز)
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            dir="ltr"
                            value={catHeroImgUrl}
                            onChange={(e) => setCatHeroImgUrl(e.target.value)}
                            placeholder="(اختياري) https://..."
                            className="h-11 min-w-0 flex-1 rounded-xl border border-[#D6C7BE] bg-white px-3.5 text-left text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                          />
                          <input
                            ref={catHeroFileInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) =>
                              void handleCategoryFileUpload('hero', e.target.files?.[0])
                            }
                          />
                          <button
                            type="button"
                            disabled={catHeroUploading}
                            onClick={() => catHeroFileInputRef.current?.click()}
                            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#4A1525] px-4 text-xs font-bold text-[#FBBF24] transition hover:bg-[#350D19] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            {catHeroUploading ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5" />
                            )}
                            <span>رفع صورة</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Row 3: المنتج المميز في الهيرو | لون التمييز | ترتيب الأولوية */}
                    <div className="grid gap-4 md:grid-cols-12">
                      <div className="space-y-1.5 md:col-span-6">
                        <label className="block text-xs font-bold text-[#1F1216]">
                          المنتج المميز في الهيرو
                        </label>
                        <select
                          value={catFeaturedProdId}
                          onChange={(e) => setCatFeaturedProdId(e.target.value)}
                          className="h-11 w-full rounded-xl border border-[#D6C7BE] bg-white px-3.5 text-sm text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30 cursor-pointer"
                        >
                          <option value="">تلقائي (صورة القسم)</option>
                          {liveProducts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5 md:col-span-3">
                        <label className="block text-xs font-bold text-[#1F1216]">
                          لون التمييز
                        </label>
                        <input
                          type="color"
                          value={catAccent}
                          onChange={(e) => setCatAccent(e.target.value)}
                          aria-label="لون التمييز"
                          className="h-11 w-full cursor-pointer rounded-xl border border-[#D6C7BE] bg-white p-1"
                        />
                      </div>

                      <div className="space-y-1.5 md:col-span-3">
                        <label className="block text-xs font-bold text-[#1F1216]">
                          ترتيب الأولوية
                        </label>
                        <input
                          type="number"
                          dir="ltr"
                          value={catSortOrder}
                          onChange={(e) => setCatSortOrder(Number(e.target.value) || 0)}
                          className="h-11 w-full rounded-xl border border-[#D6C7BE] bg-white px-3.5 text-left font-mono text-sm text-[#1F1216] tabular-nums focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                        />
                      </div>
                    </div>

                    {/* Row 4: الشارة | أيقونة القسم */}
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-[#1F1216]">
                          الشارة (اختياري مثل: الأكثر طلباً)
                        </label>
                        <input
                          value={catBadge}
                          onChange={(e) => setCatBadge(e.target.value)}
                          className="h-11 w-full rounded-xl border border-[#D6C7BE] bg-white px-3.5 text-sm text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-[#1F1216]">
                          أيقونة القسم
                        </label>
                        <select
                          value={catIcon}
                          onChange={(e) => setCatIcon(e.target.value)}
                          className="h-11 w-full rounded-xl border border-[#D6C7BE] bg-white px-3.5 text-sm text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30 cursor-pointer"
                        >
                          {ICON_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Row 5: Checkboxes */}
                    <div className="flex flex-wrap items-center gap-6 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-[#1F1216] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={catHero}
                          onChange={(e) => setCatHero(e.target.checked)}
                          className="h-4 w-4 accent-[#4A1525]"
                        />
                        <span>إظهار في الهيرو (رفّ الجهاز)</span>
                      </label>

                      <label className="inline-flex items-center gap-2 text-xs font-bold text-[#1F1216] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={catIsActive}
                          onChange={(e) => setCatIsActive(e.target.checked)}
                          className="h-4 w-4 accent-[#4A1525]"
                        />
                        <span>القسم مفعّل بالمتجر</span>
                      </label>
                    </div>

                    {/* Row 6: Submit Button */}
                    <div className="flex items-center justify-end pt-1">
                      <button
                        type="submit"
                        disabled={catSaving}
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#4A1525] px-6 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#350D19] disabled:opacity-60 cursor-pointer"
                      >
                        {catSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        <span>{editingCatId ? 'حفظ التعديلات' : 'إضافة القسم'}</span>
                      </button>
                    </div>
                  </form>

                  {/* Divider */}
                  <div className="my-6 border-t border-[#E7DED8]" />

                  {/* Real Supabase Categories Rows List */}
                  {sortedRealCategories.length === 0 ? (
                    <p className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-6 text-center text-xs text-[#5C474E]">
                      لا توجد أقسام مسجّلة في قاعدة البيانات حالياً.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {sortedRealCategories.map((c) => {
                        const meta = categoryMetaMap[c.id] || {};
                        return (
                          <div
                            key={c.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-4 py-3"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                aria-hidden="true"
                                className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/10"
                                style={{ backgroundColor: c.accent_color || '#4A1525' }}
                              />
                              <span className="truncate text-sm font-extrabold text-[#1F1216]">
                                {c.name}
                              </span>
                              <span className="shrink-0 text-xs font-medium text-[#5C474E] tabular-nums">
                                ترتيب: {c.sort_order ?? 0}
                              </span>
                              {c.is_active === false && (
                                <span className="shrink-0 rounded-full bg-[#FFF1F2] px-2 py-0.5 text-[10px] font-bold text-[#E11D48]">
                                  موقوف
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCatId(c.id);
                                  setCatName(c.name || '');
                                  setCatTagline(meta.tagline || c.tagline || '');
                                  setCatCardImgUrl(
                                    categoryImages[c.id] || categoryImages[c.slug] || ''
                                  );
                                  setCatHeroImgUrl(meta.hero_image_url || '');
                                  setCatFeaturedProdId(meta.featured_product_id || '');
                                  setCatAccent(c.accent_color || '#4A1525');
                                  setCatSortOrder(Number(c.sort_order ?? 0));
                                  setCatBadge(meta.badge || '');
                                  setCatIcon(c.icon_name || 'box');
                                  setCatHero(c.show_in_hero !== false);
                                  setCatIsActive(c.is_active !== false);
                                  catFormTopRef.current?.scrollIntoView({
                                    behavior: 'smooth',
                                    block: 'start',
                                  });
                                }}
                                className="inline-flex min-h-[36px] items-center rounded-lg border border-[#D6C7BE] bg-white px-4 text-xs font-bold text-[#1F1216] transition hover:border-[#4A1525] hover:text-[#4A1525] cursor-pointer"
                              >
                                تعديل
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const { data: delData, error } = await supabase.rpc(
                                    'admin_delete_category',
                                    {
                                      p_token: session.token,
                                      p_id: c.id,
                                    }
                                  );
                                  const delLogicErr = extractRpcError(delData);
                                  if (error || delLogicErr) {
                                    notify(
                                      formatDbError(
                                        error || new Error(delLogicErr || 'تعذر حذف القسم'),
                                        'تعذر حذف القسم (admin_delete_category)'
                                      )
                                    );
                                    return;
                                  }
                                  if (editingCatId === c.id) resetCategoryForm();
                                  await syncCatalogAfterMutation();
                                  notify(`تم حذف القسم "${c.name}".`);
                                }}
                                aria-label="حذف القسم"
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#E11D48] transition hover:bg-[#FFF1F2] cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Real Supabase Branches section (no dummy/hardcoded branches) */}
                <div className="rounded-2xl border border-[#E7DED8] bg-white p-5 sm:p-6 shadow-xs space-y-4">
                  <h3 className="font-display text-base font-extrabold text-[#1F1216]">
                    الفروع ({branches.length})
                  </h3>
                  <form onSubmit={handleAddBranch} className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
                    <input
                      required
                      value={branchName}
                      onChange={(e) => setBranchName(e.target.value)}
                      placeholder="اسم الفرع الجديد"
                      className="h-11 rounded-xl border border-[#D6C7BE] bg-white px-3.5 text-sm text-[#1F1216] focus:border-[#D97706] focus:outline-none"
                    />
                    <select
                      value={branchCatId}
                      onChange={(e) => setBranchCatId(e.target.value)}
                      className="h-11 rounded-xl border border-[#D6C7BE] bg-white px-3.5 text-sm text-[#1F1216] focus:border-[#D97706] focus:outline-none cursor-pointer"
                    >
                      <option value="">بدون قسم محدد</option>
                      {sortedRealCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#4A1525] px-5 text-xs font-extrabold text-white hover:bg-[#350D19] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>إضافة</span>
                    </button>
                  </form>
                  {branches.length === 0 ? (
                    <p className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-4 text-center text-xs text-[#5C474E]">
                      لا توجد فروع مسجّلة في قاعدة البيانات حالياً.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {branches.map((b) => (
                        <div
                          key={b.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-4 py-2.5 text-sm"
                        >
                          <span className="font-bold text-[#1F1216]">{b.name}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              const { data: delData, error } = await supabase.rpc(
                                'admin_delete_branch',
                                {
                                  p_token: session.token,
                                  p_id: b.id,
                                }
                              );
                              const delLogicErr = extractRpcError(delData);
                              if (error || delLogicErr) {
                                notify(
                                  formatDbError(
                                    error || new Error(delLogicErr || 'تعذر حذف الفرع'),
                                    'تعذر حذف الفرع (admin_delete_branch)'
                                  )
                                );
                                return;
                              }
                              await syncCatalogAfterMutation();
                            }}
                            aria-label="حذف الفرع"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#E11D48] hover:bg-[#FFF1F2] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* PRODUCTS & EXCEL */}
          {activeTab === 'products' && (
            <div className="box-border min-w-0 overflow-x-clip space-y-6">
              {/* Live Header & Excel Toolbar */}
              <div className="box-border min-w-0 rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs sm:p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <h2 className="font-display text-[clamp(1.1rem,1.8vw,1.35rem)] font-extrabold text-[#3B242B]">
                      المنتجات و Excel ({liveProducts.length})
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-[#5C474E]">
                      إدارة كاملة للمنتجات والخيارات (السعة / الأبعاد / اللون / الخامة) والصور المتعددة مع مزامنة فورية لقاعدة البيانات وملف Excel موحّد.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleExcelSync(true)}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:brightness-110 disabled:opacity-60 sm:w-auto cursor-pointer"
                    >
                      {excelBusy === 'sync' ? (
                        <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                      ) : (
                        <Download className="h-4 w-4 shrink-0" />
                      )}
                      <span>تحميل ملف Excel المحدّث</span>
                    </button>

                    <label className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#D97706] bg-[#FAF7F5] px-4 py-2.5 text-xs font-bold text-[#B45309] transition hover:bg-[#FEF3C7] sm:w-auto">
                      {excelBusy === 'import' ? (
                        <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                      ) : (
                        <Upload className="h-4 w-4 shrink-0" />
                      )}
                      <span>رفع وتحديث (Excel / CSV)</span>
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                        disabled={busy}
                        className="hidden"
                        onChange={(e) => void handleExcelImport(e.target.files?.[0], e.currentTarget)}
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        downloadSamplePerCategoryExcel(
                          categories.length > 0 ? categories : shelfCategories,
                          categoryImages,
                          {
                            branches,
                            categoryMeta: readCategoryMetaMap(),
                          }
                        );
                        notify('تم تحميل نموذج Excel تجريبي بورقتي المنتجات (19 عموداً) والأقسام (11 عموداً).');
                      }}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#D6C7BE] bg-white px-4 py-2.5 text-xs font-bold text-[#3B242B] transition hover:border-[#D97706] hover:text-[#B45309] sm:w-auto cursor-pointer"
                    >
                      <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#D97706]" />
                      <span>نموذج لكل قسم (6 منتجات بصور)</span>
                    </button>

                    <button
                      type="button"
                      disabled={busy || excelBusy !== null}
                      onClick={async () => {
                        setExcelBusy('refresh');
                        try {
                          const [prodResult, catalogErr] = await Promise.all([
                            refreshAdminProducts(),
                            onRefreshCatalog(),
                          ]);
                          const syncErrors = [
                            ...prodResult.errors,
                            ...(typeof catalogErr === 'string' && catalogErr ? [catalogErr] : []),
                          ];
                          if (syncErrors.length > 0) {
                            notify(syncErrors[0]);
                          } else {
                            notify('تم تحديث قائمة المنتجات الحية من قاعدة البيانات.');
                          }
                        } catch (err) {
                          notify((err as Error).message || 'تعذر تحديث قائمة المنتجات.');
                        } finally {
                          setExcelBusy(null);
                        }
                      }}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2.5 text-xs font-bold text-[#3B242B] transition hover:bg-[#F0E9E4] disabled:opacity-60 sm:w-auto cursor-pointer"
                      title="تحديث من قاعدة البيانات"
                    >
                      <RefreshCw className={`h-4 w-4 shrink-0 ${excelBusy === 'refresh' ? 'animate-spin' : ''}`} />
                      <span>تحديث المزامنة</span>
                    </button>
                  </div>
                </div>

                {/* Google Drive Backup Controls (export/backup section ONLY) */}
                <div className="mt-4 border-t border-[#E7DED8] pt-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-extrabold text-[#3B242B]">
                        النسخ الاحتياطي عبر Google Drive
                      </p>
                      <p className="text-[11px] leading-relaxed text-[#5C474E]">
                        أرشيف الصور الكامل (images.zip) محفوظ داخل مجلد Google Drive الاحتياطي ولا يتم تحميله بالكامل في ذاكرة المتصفح.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
                      <button
                        type="button"
                        disabled={busy || excelBusy !== null}
                        onClick={() => void handleDriveBackupPush()}
                        className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#4A1525] bg-white px-4 py-2 text-xs font-bold text-[#4A1525] transition hover:bg-[#FAF7F5] disabled:opacity-60 sm:w-auto cursor-pointer"
                      >
                        {excelBusy === 'drive_push' ? (
                          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                        ) : (
                          <Upload className="h-4 w-4 shrink-0" />
                        )}
                        <span>تحديث نسخة Drive</span>
                      </button>

                      <button
                        type="button"
                        disabled={busy || excelBusy !== null}
                        onClick={() => void handleDriveBackupPull()}
                        className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-4 py-2 text-xs font-bold text-[#3B242B] transition hover:border-[#D97706] hover:text-[#B45309] disabled:opacity-60 sm:w-auto cursor-pointer"
                      >
                        {excelBusy === 'drive_pull' ? (
                          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                        ) : (
                          <Download className="h-4 w-4 shrink-0" />
                        )}
                        <span>تحميل أحدث نسخة من Drive</span>
                      </button>
                    </div>
                  </div>
                  {driveStatus && (
                    <div
                      role="status"
                      className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                        driveStatus.type === 'success'
                          ? 'border-[#D97706]/40 bg-[#FFFBEB] text-[#92400E]'
                          : 'border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]'
                      }`}
                    >
                      <span>{driveStatus.message}</span>
                      {driveStatus.folderUrl && (
                        <a
                          href={driveStatus.folderUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline underline-offset-2 font-bold"
                        >
                          فتح مجلد Google Drive
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Manual Product Add/Edit Form */}
              <form
                ref={productFormRef}
                onSubmit={handleSaveProduct}
                className="box-border min-w-0 space-y-6 rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs sm:p-6 scroll-mt-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7DED8] pb-4">
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-extrabold text-[#350D19]">
                      {prodDraft.id ? `تعديل منتج: ${prodDraft.name}` : 'إضافة منتج جديد يدوياً'}
                    </h3>
                    <p className="mt-0.5 text-xs text-[#6E565E]">
                      يُحفظ المنتج فوراً في قاعدة البيانات ويظهر تلقائياً في المتجر وفي ملف Excel المحدّث.
                    </p>
                  </div>
                  {prodDraft.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setProdDraft(makeEmptyProdDraft(categories[0]?.id || ''));
                        setWarrantyCustomMode(false);
                        setProdSingleImageUrl('');
                        setProdImageError(null);
                      }}
                      className="min-h-[40px] rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2 text-xs font-bold text-[#3B242B] hover:bg-[#F0E9E4] cursor-pointer"
                    >
                      إضافة منتج جديد بدلاً من التعديل
                    </button>
                  )}
                </div>

                {/* Section 1: Basic Info & Classification */}
                <div className="min-w-0 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-[#6B1D34]">
                    <Package className="h-4 w-4 shrink-0" />
                    <span>1. البيانات الأساسية والتصنيف</span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                    <div className="min-w-0 space-y-1 md:col-span-2 lg:col-span-2">
                      <label className="block text-xs font-bold text-[#3B242B]">
                        اسم المنتج <span className="text-[#E11D48]">*</span>
                      </label>
                      <input
                        required
                        value={prodDraft.name}
                        onChange={(e) => setProdDraft({ ...prodDraft, name: e.target.value })}
                        placeholder="مثال: مكنسة كهربائية لاسلكية قوية 450 وات"
                        className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 text-sm text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                      />
                    </div>

                    <div className="min-w-0 space-y-1">
                      <label className="block text-xs font-bold text-[#3B242B]">كود الصنف</label>
                      <input
                        dir="ltr"
                        value={prodDraft.product_code}
                        onChange={(e) => setProdDraft({ ...prodDraft, product_code: e.target.value })}
                        placeholder="اتركه فارغاً للتوليد التلقائي"
                        className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 text-left font-mono text-sm text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                      />
                    </div>

                    <div className="min-w-0 space-y-1">
                      <label className="block text-xs font-bold text-[#3B242B]">القسم الرئيسي</label>
                      <select
                        value={prodDraft.category_id}
                        onChange={(e) =>
                          setProdDraft({
                            ...prodDraft,
                            category_id: e.target.value,
                            branch_id: '',
                          })
                        }
                        className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 text-sm text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30 cursor-pointer"
                      >
                        <option value="">اختر القسم</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="min-w-0 space-y-1">
                      <label className="block text-xs font-bold text-[#3B242B]">الفرع / النوع (اختياري)</label>
                      <select
                        value={prodDraft.branch_id}
                        onChange={(e) => setProdDraft({ ...prodDraft, branch_id: e.target.value })}
                        className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 text-sm text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30 cursor-pointer"
                      >
                        <option value="">بدون فرع محدد</option>
                        {prodFormBranches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <label className="block text-xs font-bold text-[#1F1216]">الضمان</label>
                      <select
                        value={
                          warrantyCustomMode
                            ? '__custom__'
                            : WARRANTY_PRESETS.includes(prodDraft.warranty.trim())
                            ? prodDraft.warranty.trim()
                            : prodDraft.warranty.trim()
                            ? '__custom__'
                            : ''
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__custom__') {
                            setWarrantyCustomMode(true);
                            if (WARRANTY_PRESETS.includes(prodDraft.warranty.trim())) {
                              setProdDraft({ ...prodDraft, warranty: '' });
                            }
                          } else {
                            setWarrantyCustomMode(false);
                            setProdDraft({ ...prodDraft, warranty: val });
                          }
                        }}
                        className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 text-sm text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30 cursor-pointer"
                      >
                        <option value="">بدون ضمان / غير محدد</option>
                        {WARRANTY_PRESETS.map((preset) => (
                          <option key={preset} value={preset}>
                            {preset}
                          </option>
                        ))}
                        <option value="__custom__">أخرى — إدخال يدوي</option>
                      </select>
                      {(warrantyCustomMode ||
                        (prodDraft.warranty.trim() !== '' &&
                          !WARRANTY_PRESETS.includes(prodDraft.warranty.trim()))) && (
                        <input
                          value={prodDraft.warranty}
                          onChange={(e) => setProdDraft({ ...prodDraft, warranty: e.target.value })}
                          placeholder="اكتب مدة أو نوع الضمان يدوياً (مثال: ضمان دولي 18 شهر)"
                          className="box-border min-h-[44px] w-full rounded-xl border border-[#D97706]/60 bg-white px-3 py-2 text-sm text-[#1F1216] focus:border-[#4A1525] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                        />
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                    <div className="min-w-0 space-y-1 md:col-span-8">
                      <label className="block text-xs font-bold text-[#3B242B]">وصف المنتج</label>
                      <textarea
                        rows={3}
                        value={prodDraft.description}
                        onChange={(e) => setProdDraft({ ...prodDraft, description: e.target.value })}
                        placeholder="اكتب وصفاً مختصراً وواضحاً لمميزات المنتج والاستخدام..."
                        className="box-border w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2.5 text-sm leading-relaxed text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                      />
                    </div>

                    <div className="min-w-0 space-y-2 md:col-span-4">
                      <div className="space-y-1">
                        <label className="block text-xs font-bold text-[#3B242B]">الكمية بالمخزون</label>
                        <input
                          type="number"
                          min="0"
                          value={prodDraft.stock_quantity}
                          onChange={(e) => setProdDraft({ ...prodDraft, stock_quantity: e.target.value })}
                          onBlur={() => void handleFormAutoSaveOnBlur('stock_quantity')}
                          placeholder="10"
                          className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 font-mono text-sm text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <label className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 text-xs font-bold text-[#3B242B] cursor-pointer hover:border-[#D97706]">
                          <input
                            type="checkbox"
                            checked={prodDraft.is_featured}
                            onChange={(e) =>
                              setProdDraft({ ...prodDraft, is_featured: e.target.checked })
                            }
                            className="h-4 w-4 accent-[#D97706]"
                          />
                          <span>مميز</span>
                        </label>
                        <label className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 text-xs font-bold text-[#3B242B] cursor-pointer hover:border-[#4A1525]">
                          <input
                            type="checkbox"
                            checked={prodDraft.is_active}
                            onChange={(e) =>
                              setProdDraft({ ...prodDraft, is_active: e.target.checked })
                            }
                            className="h-4 w-4 accent-[#4A1525]"
                          />
                          <span>نشط بالمتجر</span>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 2: Pricing & Discount */}
                <div className="min-w-0 space-y-3 border-t border-[#E7DED8] pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-[#6B1D34]">
                      <Tag className="h-4 w-4 shrink-0" />
                      <span>2. التسعير والخصم</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {prodDraft.id && formAutoSaveStatus !== 'idle' && (
                        <span
                          role="status"
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                            formAutoSaveStatus === 'saving'
                              ? 'bg-[#FEF3C7] text-[#B45309]'
                              : formAutoSaveStatus === 'saved'
                              ? 'bg-[#ECFDF5] text-[#047857]'
                              : 'bg-[#FFF1F2] text-[#E11D48]'
                          }`}
                        >
                          {formAutoSaveStatus === 'saving' && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          {formAutoSaveStatus === 'saved' && (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          <span>
                            {formAutoSaveStatus === 'saving'
                              ? 'جاري الحفظ التلقائي...'
                              : formAutoSaveStatus === 'saved'
                              ? 'تم الحفظ التلقائي'
                              : 'تعذر الحفظ التلقائي'}
                          </span>
                        </span>
                      )}
                      {liveDiscountPercent > 0 && (
                        <span className="rounded-lg bg-gradient-to-l from-[#EA580C] to-[#F97316] px-2.5 py-1 font-mono text-[11px] font-bold text-white tabular-nums">
                          خصم ظاهر للعميل: -{liveDiscountPercent}%
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="min-w-0 space-y-1">
                      <label className="block text-xs font-bold text-[#3B242B]">
                        سعر البيع الأساسي (ج.م) <span className="text-[#E11D48]">*</span>
                      </label>
                      <input
                        required
                        type="number"
                        step="any"
                        min="0"
                        value={prodDraft.sale_price}
                        onChange={(e) => setProdDraft({ ...prodDraft, sale_price: e.target.value })}
                        onBlur={() => void handleFormAutoSaveOnBlur('sale_price')}
                        placeholder="0"
                        className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 font-mono text-sm font-bold text-[#350D19] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <label className="block text-xs font-bold text-[#3B242B]">
                        السعر قبل الخصم (اختياري)
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={prodDraft.before_discount_price}
                        onChange={(e) =>
                          setProdDraft({ ...prodDraft, before_discount_price: e.target.value })
                        }
                        onBlur={() => void handleFormAutoSaveOnBlur('before_discount_price')}
                        placeholder="مثال: 5500"
                        className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 font-mono text-sm text-[#1F1216] focus:border-[#EA580C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#F97316]/30"
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <label className="block text-xs font-bold text-[#3B242B]">
                        سعر التكلفة (خاص بالتقارير)
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={prodDraft.cost_price}
                        onChange={(e) => setProdDraft({ ...prodDraft, cost_price: e.target.value })}
                        placeholder="لا يظهر للعملاء"
                        className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 font-mono text-sm text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 3: Multi-Image Uploader */}
                <div className="min-w-0 space-y-3 border-t border-[#E7DED8] pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-extrabold text-[#1F1216]">
                      صور المنتج ({prodDraft.images.length}) — يمكنك إضافة أكثر من صورة وترتيبها
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        ref={prodMultiFileRef}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => void handleUploadProductImages(e.target.files, 'multi')}
                      />
                      <button
                        type="button"
                        disabled={prodImagesUploading || prodSingleImageUploading}
                        onClick={() => prodMultiFileRef.current?.click()}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-[#067A5B] px-4 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#05634A] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                      >
                        {prodImagesUploading ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <ImagePlus className="h-4 w-4" />
                        )}
                        <span>{prodImagesUploading ? 'جاري الرفع...' : 'رفع عدة صور معاً'}</span>
                      </button>
                    </div>
                  </div>

                  {prodDraft.images.length > 0 && (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                      {prodDraft.images.map((url, idx) => (
                        <div
                          key={`${url}-${idx}`}
                          className="group relative flex flex-col overflow-hidden rounded-xl border border-[#D6C7BE] bg-[#FAF7F5]"
                        >
                          <div className="relative aspect-square w-full overflow-hidden bg-white p-1.5">
                            <img
                              src={url}
                              alt={`صورة المنتج ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-contain"
                            />
                            {idx === 0 && (
                              <span className="absolute right-1.5 top-1.5 rounded-md bg-[#0B241A] px-1.5 py-0.5 text-[10px] font-bold text-[#FBD148]">
                                رئيسية
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-1 border-t border-[#E7DED8] bg-[#FAF7F5] px-1.5 py-1">
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveProductImage(idx, -1)}
                                title="تقديم الصورة"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D6C7BE] bg-white text-[#1F1216] hover:border-[#067A5B] disabled:opacity-40 cursor-pointer"
                              >
                                <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === prodDraft.images.length - 1}
                                onClick={() => handleMoveProductImage(idx, 1)}
                                title="تأخير الصورة"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D6C7BE] bg-white text-[#1F1216] hover:border-[#067A5B] disabled:opacity-40 cursor-pointer"
                              >
                                <ArrowLeft className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveProductImage(idx)}
                              title="حذف الصورة"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#FECDD3] bg-[#FFF1F2] text-[#E11D48] hover:bg-[#FFE4E6] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="block text-xs font-extrabold text-[#1F1216]">
                      إضافة صورة عبر رابط أو ملف مفرد (اختياري)
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        dir="ltr"
                        value={prodSingleImageUrl}
                        onChange={(e) => {
                          setProdSingleImageUrl(e.target.value);
                          if (prodImageError) setProdImageError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddProductImageUrl();
                          }
                        }}
                        placeholder="https://... (اختياري)"
                        className="box-border min-h-[44px] w-full flex-1 rounded-xl border border-[#D6C7BE] bg-white px-3.5 py-2 text-xs text-[#1F1216] placeholder:text-[#7A6169] focus:border-[#067A5B] focus:outline-none focus:ring-2 focus:ring-[#067A5B]/20"
                      />
                      {prodSingleImageUrl.trim() && (
                        <button
                          type="button"
                          onClick={handleAddProductImageUrl}
                          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-xl border border-[#067A5B] bg-white px-3.5 py-2 text-xs font-bold text-[#067A5B] transition hover:bg-[#ECFDF5] cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>إضافة الرابط</span>
                        </button>
                      )}
                      <input
                        ref={prodSingleFileRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => void handleUploadProductImages(e.target.files, 'single')}
                      />
                      <button
                        type="button"
                        disabled={prodImagesUploading || prodSingleImageUploading}
                        onClick={() => prodSingleFileRef.current?.click()}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0B241A] px-4 py-2 text-xs font-bold text-[#FBD148] shadow-xs transition hover:bg-[#113627] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                      >
                        {prodSingleImageUploading ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <ImagePlus className="h-4 w-4" />
                        )}
                        <span>{prodSingleImageUploading ? 'جاري الرفع...' : 'رفع صورة'}</span>
                      </button>
                    </div>
                    {prodImageError && (
                      <p className="rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-3 py-1.5 text-[11px] font-semibold text-[#E11D48]">
                        {prodImageError}
                      </p>
                    )}
                  </div>
                </div>

                {/* Section 4: Multi-Option Variants & Materials */}
                <div className="min-w-0 space-y-3 border-t border-[#E7DED8] pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-extrabold text-[#1F1216]">
                        <span>
                          خيارات ومقاسات وألوان المنتج المتعددة (اختياري بالكامل)
                          {prodDraft.variants.length > 0 ? ` (${prodDraft.variants.length})` : ''}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#6E565E]">
                        أضف أكثر من سعة أو مقاس أو لون لنفس المنتج مع سعر اختياري لكل خيار (مثل: 3L, 4L, 5L) — يمكنك ترك أي حقل فارغاً دون قيود.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddVariant}
                      className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#0B241A] px-4 py-2 text-xs font-bold text-[#FBD148] shadow-xs transition hover:bg-[#113627] sm:w-auto cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="h-4 w-4 shrink-0" />
                      <span>إضافة خيار / مقاس / لون</span>
                    </button>
                  </div>

                  {prodDraft.variants.length > 0 && (
                    <div className="space-y-3">
                      {prodDraft.variants.map((variant, idx) => {
                        const previewLabel = formatVariantLabel(variant);
                        return (
                          <div
                            key={variant.id || `var-${idx}`}
                            className="box-border min-w-0 space-y-3 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] p-3.5 sm:p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DED8] pb-2.5">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span className="rounded-lg bg-[#350D19] px-2 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
                                  خيار {idx + 1}
                                </span>
                                {previewLabel && (
                                  <span className="truncate rounded-lg border border-[#FDE68A] bg-[#FAF7F5] px-2.5 py-0.5 text-[11px] font-bold text-[#B45309]">
                                    {previewLabel}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateVariant(idx)}
                                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#D6C7BE] bg-white px-2.5 text-[11px] font-bold text-[#3B242B] hover:border-[#D97706] cursor-pointer"
                                  title="تكرار الخيار"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                  <span>تكرار</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveVariant(idx)}
                                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-2.5 text-[11px] font-bold text-[#E11D48] hover:bg-[#FFE4E6] cursor-pointer"
                                  title="حذف الخيار"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>حذف</span>
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                              <div className="min-w-0 space-y-1">
                                <label className="block text-[11px] font-bold text-[#3B242B]">
                                  السعة / المقاس
                                </label>
                                <input
                                  value={variant.size_or_capacity || ''}
                                  onChange={(e) =>
                                    handleUpdateVariant(idx, { size_or_capacity: e.target.value })
                                  }
                                  placeholder="مثال: 6 لتر أو كبير"
                                  className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                                />
                              </div>

                              <div className="min-w-0 space-y-1">
                                <label className="block text-[11px] font-bold text-[#3B242B]">
                                  الأبعاد / الحجم
                                </label>
                                <input
                                  value={variant.dimensions || ''}
                                  onChange={(e) =>
                                    handleUpdateVariant(idx, { dimensions: e.target.value })
                                  }
                                  placeholder="مثال: 35×28×30 سم"
                                  className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                                />
                              </div>

                              <div className="min-w-0 space-y-1">
                                <label className="block text-[11px] font-bold text-[#3B242B]">
                                  اللون
                                </label>
                                <input
                                  value={variant.color || ''}
                                  onChange={(e) =>
                                    handleUpdateVariant(idx, { color: e.target.value })
                                  }
                                  placeholder="مثال: أسود مطفي"
                                  className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                                />
                              </div>

                              <div className="min-w-0 space-y-1">
                                <label className="block text-[11px] font-bold text-[#3B242B]">
                                  الخامة / المادة
                                </label>
                                <input
                                  value={variant.material || ''}
                                  onChange={(e) =>
                                    handleUpdateVariant(idx, { material: e.target.value })
                                  }
                                  placeholder="مثال: ستانلس ستيل 304 / جرانيت"
                                  className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                                />
                              </div>

                              <div className="min-w-0 space-y-1">
                                <label className="block text-[11px] font-bold text-[#3B242B]">
                                  السعر للخيار (ج.م)
                                </label>
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={variant.sale_price ?? ''}
                                  onChange={(e) =>
                                    handleUpdateVariant(idx, {
                                      sale_price:
                                        e.target.value === '' ? undefined : Number(e.target.value),
                                    })
                                  }
                                  placeholder="اتركه فارغاً للسعر الأساسي"
                                  className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 font-mono text-xs font-bold text-[#350D19] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                                />
                              </div>

                              <div className="min-w-0 space-y-1">
                                <label className="block text-[11px] font-bold text-[#3B242B]">
                                  قبل الخصم للخيار (ج.م)
                                </label>
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={variant.before_discount_price ?? ''}
                                  onChange={(e) =>
                                    handleUpdateVariant(idx, {
                                      before_discount_price:
                                        e.target.value === '' ? undefined : Number(e.target.value),
                                    })
                                  }
                                  placeholder="اختياري"
                                  className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 font-mono text-xs text-[#1F1216] focus:border-[#EA580C] focus:outline-none focus:ring-2 focus:ring-[#F97316]/30"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Section 5: Flexible Extra Specs */}
                <div className="min-w-0 space-y-3 border-t border-[#E7DED8] pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-[#6B1D34]">
                      <Sparkles className="h-4 w-4 shrink-0" />
                      <span>5. مواصفات إضافية مرنة ({prodDraft.specsRows.length})</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddSpecRow}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#D6C7BE] bg-white px-3.5 py-2 text-xs font-bold text-[#3B242B] hover:border-[#D97706] hover:text-[#B45309] sm:w-auto cursor-pointer"
                    >
                      <Plus className="h-4 w-4 shrink-0" />
                      <span>إضافة مواصفة</span>
                    </button>
                  </div>

                  {prodDraft.specsRows.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[#D6C7BE] bg-[#FAF7F5] px-4 py-3 text-center text-xs text-[#6E565E]">
                      مثال: القدرة: 1800 وات · بلد المنشأ: أصلي مستورد · عدد البرامج: 8 برامج.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {prodDraft.specsRows.map((row) => (
                        <div
                          key={row.id}
                          className="grid grid-cols-1 gap-2 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-2.5 sm:grid-cols-12 sm:items-center"
                        >
                          <input
                            value={row.key}
                            onChange={(e) => handleUpdateSpecRow(row.id, 'key', e.target.value)}
                            placeholder="اسم المواصفة (مثال: القدرة)"
                            className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs font-semibold text-[#1F1216] sm:col-span-5 focus:border-[#D97706] focus:outline-none"
                          />
                          <input
                            value={row.value}
                            onChange={(e) => handleUpdateSpecRow(row.id, 'value', e.target.value)}
                            placeholder="القيمة (مثال: 1800 وات)"
                            className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] sm:col-span-6 focus:border-[#D97706] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveSpecRow(row.id)}
                            aria-label="حذف المواصفة"
                            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#FECDD3] bg-[#FFF1F2] text-[#E11D48] hover:bg-[#FFE4E6] sm:col-span-1 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Optional Per-Product Promo Marquee Strip (Item 7) */}
                <div className="min-w-0 space-y-3 border-t border-[#E7DED8] pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-[#6B1D34]">
                      <Sparkles className="h-4 w-4 shrink-0 text-[#D97706]" />
                      <span>6. الشريط الترويجي المتحرك لهذا المنتج (اختياري)</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <label className="space-y-1 text-xs font-semibold text-[#5C474E]">
                      <span>سلوك الشريط في صفحة المنتج</span>
                      <select
                        value={prodDraft.promo_marquee_mode}
                        onChange={(e) =>
                          setProdDraft({
                            ...prodDraft,
                            promo_marquee_mode: e.target.value as ProductPromoMarqueeMode,
                          })
                        }
                        className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 text-xs font-bold text-[#1F1216] focus:border-[#D97706] focus:outline-none"
                      >
                        <option value="global">استخدام الشريط العام للمتجر</option>
                        <option value="custom">شريط مخصص لهذا المنتج</option>
                        <option value="hidden">إخفاء الشريط لهذا المنتج</option>
                      </select>
                    </label>
                    {prodDraft.promo_marquee_mode === 'custom' && (
                      <label className="space-y-1 text-xs font-semibold text-[#5C474E] sm:col-span-2">
                        <span>عبارات الشريط المخصص (سطر لكل عبارة أو افصل بـ |)</span>
                        <textarea
                          rows={2}
                          value={prodDraft.promo_marquee_text}
                          onChange={(e) =>
                            setProdDraft({
                              ...prodDraft,
                              promo_marquee_text: e.target.value,
                            })
                          }
                          placeholder={'ضمان استبدال خلال 14 يوماً\nشحن مجاني لهذا العرض'}
                          className="box-border w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none"
                        />
                      </label>
                    )}
                  </div>
                </div>

                {/* Submit Bar */}
                <div className="flex flex-col gap-2 border-t border-[#E7DED8] pt-4 sm:flex-row sm:items-center">
                  <button
                    type="submit"
                    disabled={busy || prodImagesUploading || prodSingleImageUploading}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:brightness-110 disabled:opacity-60 sm:w-auto cursor-pointer"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    <span>{prodDraft.id ? 'حفظ تعديلات المنتج' : 'حفظ وإضافة المنتج'}</span>
                  </button>
                  {prodDraft.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setProdDraft(makeEmptyProdDraft(categories[0]?.id || ''));
                        setWarrantyCustomMode(false);
                        setProdSingleImageUrl('');
                        setProdImageError(null);
                      }}
                      className="inline-flex min-h-[46px] w-full items-center justify-center rounded-xl border border-[#D6C7BE] bg-white px-5 py-2.5 text-xs font-bold text-[#3B242B] hover:bg-[#FAF7F5] sm:w-auto cursor-pointer"
                    >
                      إلغاء التعديل
                    </button>
                  )}
                </div>
              </form>

              {/* Searchable Live Products Table */}
              <div className="box-border min-w-0 overflow-hidden rounded-2xl border border-[#D6C7BE] bg-white shadow-xs">
                <div className="flex flex-col gap-3 border-b border-[#E7DED8] bg-[#FAF7F5] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="font-display text-sm font-extrabold text-[#3B242B]">
                    قائمة المنتجات الحية ({filteredAdminProducts.length} / {liveProducts.length})
                  </h3>
                  <div className="relative w-full sm:w-72">
                    <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C737B]" />
                    <input
                      value={prodSearch}
                      onChange={(e) => setProdSearch(e.target.value)}
                      placeholder="ابحث بالاسم، الكود، القسم، الخامة..."
                      className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-white pr-9 pl-3 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                    />
                  </div>
                </div>

                {/* Mobile Cards (< md): zero horizontal scroll */}
                <div className="divide-y divide-[#F0E9E4] md:hidden">
                  {filteredAdminProducts.length === 0 ? (
                    <p className="p-8 text-center text-xs text-[#6E565E]">
                      لا توجد منتجات مطابقة حالياً.
                    </p>
                  ) : (
                    filteredAdminProducts.map((p) => {
                      const thumb = getPrimaryProductImage(p);
                      const variants = getProductVariants(p);
                      const beforePrice = getProductBeforeDiscountPrice(p);
                      const catName =
                        categories.find((c) => c.id === p.category_id)?.name ||
                        shelfCategories.find((c) => c.id === p.category_id)?.name ||
                        '—';
                      const firstMat = variants.find((v) => v.material)?.material;

                      return (
                        <article key={`mob-${p.id}`} className="space-y-3 p-3.5">
                          <div className="flex items-start gap-3">
                            <div className="aspect-square w-16 shrink-0 overflow-hidden rounded-xl border border-[#E7DED8] bg-[#FAF7F5]">
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-contain p-1"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-slate-300">
                                  <Package className="h-5 w-5" />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="line-clamp-2 text-xs font-extrabold text-[#1F1216]">
                                {p.name}
                              </p>
                              <div className="flex flex-wrap items-center gap-1">
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                    p.is_active === false
                                      ? 'bg-slate-200 text-[#5C474E]'
                                      : 'bg-[#4A1525]/12 text-[#6B1D34]'
                                  }`}
                                >
                                  {p.is_active === false ? 'مخفي' : 'نشط'}
                                </span>
                                {p.is_featured && (
                                  <span className="rounded bg-[#D97706]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#B45309]">
                                    مميز
                                  </span>
                                )}
                                {variants.length > 0 && (
                                  <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-bold text-[#B45309]">
                                    {variants.length} خيارات
                                  </span>
                                )}
                                {firstMat && (
                                  <span className="max-w-[140px] truncate rounded border border-[#E7DED8] bg-[#FAF7F5] px-1.5 py-0.5 text-[10px] font-bold text-[#5C474E]">
                                    {firstMat}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#F0E9E4] bg-[#FAF7F5] p-2.5 text-[11px]">
                            <div className="min-w-0">
                              <span className="text-[#8C737B]">القسم: </span>
                              <span className="font-bold text-[#3B242B] break-words">{catName}</span>
                            </div>
                            <div className="min-w-0">
                              <span className="text-[#8C737B]">الكود: </span>
                              <span dir="ltr" className="font-mono font-bold text-[#5C474E]">
                                {resolveDisplayProductCode(p) || '—'}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[#8C737B]">السعر:</span>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                aria-label={`سعر ${p.name}`}
                                value={inlinePriceDrafts[p.id] ?? String(p.sale_price ?? '')}
                                onChange={(e) =>
                                  setInlinePriceDrafts((prev) => ({
                                    ...prev,
                                    [p.id]: e.target.value,
                                  }))
                                }
                                onBlur={(e) => void handleInlinePriceBlur(p, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-20 rounded-lg border border-[#D6C7BE] bg-white px-2 py-1 font-mono text-xs font-extrabold text-[#6B1D34] tabular-nums focus:border-[#D97706] focus:outline-none"
                              />
                              {inlineAutoSaveState[p.id] === 'saving' && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B45309]" />
                              )}
                              {inlineAutoSaveState[p.id] === 'saved' && (
                                <CheckCircle2 className="h-3.5 w-3.5 text-[#047857]" />
                              )}
                              {beforePrice && beforePrice > p.sale_price && (
                                <span className="font-mono text-[10px] text-[#8C737B] line-through tabular-nums">
                                  {formatCurrency(beforePrice)}
                                </span>
                              )}
                            </div>
                            <div>
                              <span className="text-[#8C737B]">المخزون: </span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono font-bold tabular-nums ${
                                  Number(p.stock_quantity || 0) <= 0
                                    ? 'bg-[#FFF1F2] text-[#E11D48]'
                                    : 'bg-white text-[#B45309]'
                                }`}
                              >
                                {p.stock_quantity}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => handleStartEditProduct(p)}
                              className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 text-xs font-bold text-[#6B1D34] hover:bg-[#E7DED8] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>تعديل</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteProduct(p)}
                              className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3 text-xs font-bold text-[#E11D48] hover:bg-[#FFE4E6] disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>حذف</span>
                            </button>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>

                {/* Laptop / Desktop Table (md+): balanced widths, zero horizontal clipping */}
                <div className="hidden md:block">
                  <table className="w-full table-fixed text-right text-xs">
                    <thead className="border-b border-[#E7DED8] bg-[#FAF7F5] font-bold text-[#6B1D34]">
                      <tr>
                        <th className="w-[34%] px-2.5 py-2.5 xl:px-3 xl:py-3">المنتج</th>
                        <th className="w-[14%] px-2 py-2.5 xl:px-3 xl:py-3">القسم</th>
                        <th className="w-[11%] px-2 py-2.5 xl:px-3 xl:py-3">الكود</th>
                        <th className="w-[12%] px-2 py-2.5 xl:px-3 xl:py-3">السعر</th>
                        <th className="w-[8%] px-1.5 py-2.5 text-center xl:px-2 xl:py-3">المخزون</th>
                        <th className="w-[8%] px-1.5 py-2.5 text-center xl:px-2 xl:py-3">الحالة</th>
                        <th className="w-[13%] px-2 py-2.5 text-center xl:px-3 xl:py-3">إجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0E9E4]">
                      {filteredAdminProducts.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-[#6E565E]">
                            لا توجد منتجات مطابقة حالياً.
                          </td>
                        </tr>
                      ) : (
                        filteredAdminProducts.map((p) => {
                          const thumb = getPrimaryProductImage(p);
                          const variants = getProductVariants(p);
                          const beforePrice = getProductBeforeDiscountPrice(p);
                          const catName =
                            categories.find((c) => c.id === p.category_id)?.name ||
                            shelfCategories.find((c) => c.id === p.category_id)?.name ||
                            '—';
                          const firstMat = variants.find((v) => v.material)?.material;

                          return (
                            <tr key={p.id} className="hover:bg-[#FAF7F5]">
                              <td className="px-2.5 py-2.5 align-middle xl:px-3 xl:py-3">
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <div className="aspect-[4/3] w-12 shrink-0 overflow-hidden rounded-lg border border-[#E7DED8] bg-[#FAF7F5] xl:w-14">
                                    {thumb ? (
                                      <img
                                        src={thumb}
                                        alt={p.name}
                                        referrerPolicy="no-referrer"
                                        className="h-full w-full object-contain p-0.5"
                                      />
                                    ) : (
                                      <div className="flex h-full w-full items-center justify-center text-slate-300">
                                        <Package className="h-4 w-4" />
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="line-clamp-2 font-bold leading-snug text-[#1F1216] break-words">
                                      {p.name}
                                    </p>
                                    <div className="mt-1 flex flex-wrap items-center gap-1">
                                      {p.is_featured && (
                                        <span className="rounded bg-[#D97706]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#B45309]">
                                          مميز
                                        </span>
                                      )}
                                      {variants.length > 0 && (
                                        <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-bold text-[#B45309]">
                                          {variants.length} خيارات
                                        </span>
                                      )}
                                      {firstMat && (
                                        <span className="max-w-full truncate rounded border border-[#E7DED8] bg-[#FAF7F5] px-1.5 py-0.5 text-[10px] font-bold text-[#5C474E]">
                                          {firstMat}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-2 py-2.5 align-middle font-semibold text-[#5C474E] break-words xl:px-3 xl:py-3">
                                {catName}
                              </td>
                              <td
                                dir="ltr"
                                className="px-2 py-2.5 text-right align-middle font-mono text-[11px] text-[#5C474E] break-all xl:px-3 xl:py-3"
                              >
                                {resolveDisplayProductCode(p) || '—'}
                              </td>
                              <td className="px-2 py-2.5 align-middle xl:px-3 xl:py-3">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    aria-label={`تعديل سعر ${p.name}`}
                                    value={inlinePriceDrafts[p.id] ?? String(p.sale_price ?? '')}
                                    onChange={(e) =>
                                      setInlinePriceDrafts((prev) => ({
                                        ...prev,
                                        [p.id]: e.target.value,
                                      }))
                                    }
                                    onBlur={(e) => void handleInlinePriceBlur(p, e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.currentTarget.blur();
                                      }
                                    }}
                                    className="w-full max-w-[88px] rounded-lg border border-[#D6C7BE] bg-white px-2 py-1 font-mono text-xs font-bold text-[#6B1D34] tabular-nums focus:border-[#D97706] focus:outline-none"
                                  />
                                  {inlineAutoSaveState[p.id] === 'saving' && (
                                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#B45309]" />
                                  )}
                                  {inlineAutoSaveState[p.id] === 'saved' && (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#047857]" />
                                  )}
                                </div>
                                {beforePrice && beforePrice > p.sale_price && (
                                  <div className="mt-0.5 font-mono text-[10px] text-[#8C737B] line-through tabular-nums">
                                    {formatCurrency(beforePrice)}
                                  </div>
                                )}
                              </td>
                              <td className="px-1.5 py-2.5 text-center align-middle xl:px-2 xl:py-3">
                                <span
                                  className={`inline-block rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                                    Number(p.stock_quantity || 0) <= 0
                                      ? 'bg-[#FFF1F2] text-[#E11D48]'
                                      : 'bg-[#FAF7F5] text-[#B45309]'
                                  }`}
                                >
                                  {p.stock_quantity}
                                </span>
                              </td>
                              <td className="px-1.5 py-2.5 text-center align-middle xl:px-2 xl:py-3">
                                <span
                                  className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                    p.is_active === false
                                      ? 'bg-slate-200 text-[#5C474E]'
                                      : 'bg-[#4A1525]/12 text-[#6B1D34]'
                                  }`}
                                >
                                  {p.is_active === false ? 'مخفي' : 'نشط'}
                                </span>
                              </td>
                              <td className="px-2 py-2.5 align-middle xl:px-3 xl:py-3">
                                <div className="flex flex-col items-stretch justify-center gap-1.5 xl:flex-row xl:items-center">
                                  <button
                                    type="button"
                                    onClick={() => handleStartEditProduct(p)}
                                    title="تعديل المنتج"
                                    className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-[#E7DED8] bg-[#FAF7F5] px-2 text-[11px] font-bold text-[#6B1D34] hover:bg-[#E7DED8] cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5 shrink-0" />
                                    <span>تعديل</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleDeleteProduct(p)}
                                    title="حذف المنتج"
                                    className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-2 text-[11px] font-bold text-[#E11D48] hover:bg-[#FFE4E6] disabled:opacity-50 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                    <span>حذف</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* OFFERS */}
          {activeTab === 'offers' && (
            <div className="space-y-5">
              <form
                onSubmit={handleSavePromoBanner}
                className="space-y-3 rounded-2xl border border-[#D97706]/40 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-extrabold text-[#4A1525]">
                      بانر العد التنازلي العلوي
                    </h2>
                    <p className="text-xs text-[#5C474E]">
                      يتحكم في الشريط الترويجي أعلى المتجر (العنوان، الوصف، العداد التنازلي، وزر تسوّق العروض).
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-1.5 text-xs font-bold text-[#1F1216] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={promoBannerDraft.enabled}
                      onChange={(e) =>
                        setPromoBannerDraft({ ...promoBannerDraft, enabled: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#4A1525]"
                    />
                    <span>{promoBannerDraft.enabled ? 'مفعّل وظاهر' : 'مخفي حالياً'}</span>
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <input
                    value={promoBannerDraft.title}
                    onChange={(e) =>
                      setPromoBannerDraft({ ...promoBannerDraft, title: e.target.value })
                    }
                    placeholder="عنوان البانر"
                    className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-sm"
                  />
                  <input
                    value={promoBannerDraft.subtitle}
                    onChange={(e) =>
                      setPromoBannerDraft({ ...promoBannerDraft, subtitle: e.target.value })
                    }
                    placeholder="النص الفرعي"
                    className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-sm"
                  />
                  <input
                    value={promoBannerDraft.cta_label}
                    onChange={(e) =>
                      setPromoBannerDraft({ ...promoBannerDraft, cta_label: e.target.value })
                    }
                    placeholder="نص الزر (مثال: تسوّق العروض)"
                    className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-sm"
                  />
                  <input
                    type="datetime-local"
                    value={promoBannerDraft.ends_at_local}
                    onChange={(e) =>
                      setPromoBannerDraft({ ...promoBannerDraft, ends_at_local: e.target.value })
                    }
                    aria-label="تاريخ انتهاء العد التنازلي"
                    className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-xs"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={promoBannerSaving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{promoBannerSaving ? 'جاري الحفظ...' : 'حفظ البانر العلوي'}</span>
                  </button>
                  {promoBannerDraft.ends_at_local && (
                    <button
                      type="button"
                      onClick={() =>
                        setPromoBannerDraft({ ...promoBannerDraft, ends_at_local: '' })
                      }
                      className="text-xs font-bold text-[#EA580C] hover:underline cursor-pointer"
                    >
                      مسح التاريخ (استخدام أقرب عرض نشط)
                    </button>
                  )}
                </div>
              </form>

              {/* Global Promo Marquee Strip Settings (Item 7) */}
              <form
                onSubmit={handleSavePromoMarquee}
                className="space-y-3 rounded-2xl border border-[#E2D5C8] bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-extrabold text-[#4A1525]">
                      الشريط الترويجي المتحرك (Marquee)
                    </h2>
                    <p className="text-xs text-[#5C474E]">
                      يتحكم في شريط العبارات المتحرك أسفل شريط الأقسام وفي صفحات المنتجات التي تعتمد الشريط العام.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-1.5 text-xs font-bold text-[#1F1216] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={promoMarqueeDraft.enabled}
                      onChange={(e) =>
                        setPromoMarqueeDraft({
                          ...promoMarqueeDraft,
                          enabled: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-[#4A1525]"
                    />
                    <span>{promoMarqueeDraft.enabled ? 'مفعّل وظاهر' : 'مخفي حالياً'}</span>
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-4">
                  <label className="space-y-1 text-xs font-semibold text-[#5C474E] sm:col-span-2">
                    <span>العبارات المتحركة (سطر لكل عبارة أو افصل بينها بـ |)</span>
                    <textarea
                      rows={3}
                      value={promoMarqueeDraft.text}
                      onChange={(e) =>
                        setPromoMarqueeDraft({
                          ...promoMarqueeDraft,
                          text: e.target.value,
                        })
                      }
                      placeholder={'شحن سريع لجميع محافظات مصر\nمنتجات أصلية بضمان معتمد\nعروض حصرية لفترة محدودة'}
                      className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-[#5C474E]">
                    <span>مدة ظهور الشريط</span>
                    <select
                      value={promoMarqueeDraft.duration_seconds}
                      onChange={(e) =>
                        setPromoMarqueeDraft({
                          ...promoMarqueeDraft,
                          duration_seconds: Number(e.target.value) || 0,
                        })
                      }
                      className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-xs font-bold text-[#1F1216] focus:border-[#D97706] focus:outline-none"
                    >
                      {PROMO_MARQUEE_DURATION_OPTIONS.map((opt) => (
                        <option key={`marquee-dur-${opt.value}`} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <span className="block text-[10px] text-[#8C737B]">
                      {promoMarqueeDraft.duration_seconds > 0
                        ? 'يختفي تلقائياً بعد انتهاء المدة المختارة.'
                        : 'يبقى ظاهراً بشكل دائم دون اختفاء.'}
                    </span>
                  </label>
                  <label className="space-y-1 text-xs font-semibold text-[#5C474E]">
                    <span>سرعة الحركة (ثانية/دورة)</span>
                    <input
                      type="number"
                      min={12}
                      max={90}
                      value={promoMarqueeDraft.speed_seconds}
                      onChange={(e) =>
                        setPromoMarqueeDraft({
                          ...promoMarqueeDraft,
                          speed_seconds: Number(e.target.value) || 28,
                        })
                      }
                      className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 font-mono text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none"
                    />
                    <span className="block text-[10px] text-[#8C737B]">
                      أقل = أسرع (12–90 ثانية)
                    </span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={promoMarqueeSaving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-5 py-2 text-xs font-bold text-white shadow-xs transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{promoMarqueeSaving ? 'جاري الحفظ...' : 'حفظ الشريط المتحرك'}</span>
                  </button>
                </div>
              </form>

              {/* Create / Edit Promo Card Offer (Matching 99.png) */}
              <form
                onSubmit={handleAddOffer}
                className="box-border min-w-0 space-y-4 rounded-2xl border border-[#D6C7BE] bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base font-extrabold text-[#350D19]">
                    {editingOfferId ? 'تعديل عرض / كارت ترويجي' : 'إنشاء عرض / كارت ترويجي جديد'}
                  </h2>
                  {editingOfferId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingOfferId(null);
                        setOfferScopeSearch('');
                        setOfferImgError(null);
                        setOfferDraft(makeEmptyOfferDraft());
                      }}
                      className="rounded-lg border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-1.5 text-xs font-bold text-[#3B242B] hover:bg-[#F0E9E4] cursor-pointer"
                    >
                      إلغاء التعديل
                    </button>
                  )}
                </div>

                {/* Row 1: Title & Short Description */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="min-w-0 space-y-1">
                    <label className="block text-xs font-bold text-[#3B242B]">
                      عنوان العرض <span className="text-[#E11D48]">*</span>
                    </label>
                    <input
                      required
                      value={offerDraft.title}
                      onChange={(e) => setOfferDraft({ ...offerDraft, title: e.target.value })}
                      placeholder="مثال: خصم خاص على أجهزة المطبخ"
                      className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2 text-sm text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="block text-xs font-bold text-[#3B242B]">
                      وصف قصير (اختياري)
                    </label>
                    <input
                      value={offerDraft.description}
                      onChange={(e) => setOfferDraft({ ...offerDraft, description: e.target.value })}
                      placeholder="وصف مختصر يظهر مع العرض"
                      className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2 text-sm text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                    />
                  </div>
                </div>

                {/* Row 2: Promo Card Image + Discount Type + Discount Value */}
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                  <div className="min-w-0 space-y-1 lg:col-span-6">
                    <label className="block text-xs font-bold text-[#3B242B]">
                      صورة الكارت الترويجي (اختياري — يُنشر الكارت بدون صورة عند تركه فارغاً)
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        dir="ltr"
                        value={offerDraft.image_url}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val.startsWith('data:') || val.startsWith('blob:')) {
                            setOfferImgError('لا يُسمح بحفظ صور base64 أو blob، استخدم رفع الصورة أو رابط HTTPS.');
                            return;
                          }
                          setOfferImgError(null);
                          setOfferDraft({ ...offerDraft, image_url: val });
                        }}
                        placeholder="https://... (اختياري)"
                        className="box-border min-h-[44px] flex-1 rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2 text-left text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                      />
                      <input
                        ref={offerFileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => void handleOfferImageUpload(e.target.files?.[0])}
                      />
                      <button
                        type="button"
                        disabled={offerUploadingImg}
                        onClick={() => offerFileInputRef.current?.click()}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#350D19] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#6B1D34] disabled:opacity-60 cursor-pointer"
                      >
                        {offerUploadingImg ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Upload className="h-4 w-4" />
                        )}
                        <span>{offerUploadingImg ? 'جاري الرفع...' : 'رفع صورة'}</span>
                      </button>
                      {offerDraft.image_url && (
                        <button
                          type="button"
                          onClick={() => setOfferDraft({ ...offerDraft, image_url: '' })}
                          aria-label="مسح صورة العرض"
                          className="inline-flex min-h-[44px] w-11 shrink-0 items-center justify-center rounded-xl border border-[#FECDD3] bg-[#FFF1F2] text-[#E11D48] hover:bg-[#FFE4E6] cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {offerImgError && (
                      <p className="text-[11px] font-semibold text-[#E11D48]">{offerImgError}</p>
                    )}
                    {offerDraft.image_url && isSafeMediaUrl(offerDraft.image_url) && (
                      <div className="mt-2 h-16 w-28 overflow-hidden rounded-lg border border-[#D6C7BE] bg-[#FAF7F5]">
                        <img
                          src={offerDraft.image_url}
                          alt="معاينة صورة العرض"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain p-1"
                        />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 space-y-1 lg:col-span-3">
                    <label className="block text-xs font-bold text-[#3B242B]">نوع الخصم</label>
                    <select
                      value={offerDraft.discount_type}
                      onChange={(e) =>
                        setOfferDraft({
                          ...offerDraft,
                          discount_type: e.target.value as 'percentage' | 'fixed_price',
                        })
                      }
                      className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 text-xs font-semibold text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none cursor-pointer"
                    >
                      <option value="percentage">نسبة مئوية (%)</option>
                      <option value="fixed_price">سعر ثابت (ج.م)</option>
                    </select>
                  </div>

                  <div className="min-w-0 space-y-1 lg:col-span-3">
                    <label className="block text-xs font-bold text-[#3B242B]">
                      {offerDraft.discount_type === 'percentage' ? 'نسبة الخصم %' : 'السعر الثابت (ج.م)'}
                    </label>
                    <input
                      required
                      type="number"
                      min="0"
                      step="any"
                      value={offerDraft.discount_value}
                      onChange={(e) =>
                        setOfferDraft({ ...offerDraft, discount_value: e.target.value })
                      }
                      className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2 font-mono text-sm font-bold text-[#350D19] focus:border-[#D97706] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* Row 3: Start & End Datetimes */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="min-w-0 space-y-1">
                    <label className="block text-xs font-bold text-[#3B242B]">
                      تاريخ ووقت البداية
                    </label>
                    <input
                      type="datetime-local"
                      value={offerDraft.starts_at}
                      onChange={(e) => setOfferDraft({ ...offerDraft, starts_at: e.target.value })}
                      className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2 font-mono text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <label className="block text-xs font-bold text-[#3B242B]">
                      تاريخ ووقت الانتهاء
                    </label>
                    <input
                      type="datetime-local"
                      value={offerDraft.ends_at}
                      onChange={(e) => setOfferDraft({ ...offerDraft, ends_at: e.target.value })}
                      className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2 font-mono text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* Row 4: Scope Targeting ("نطاق التطبيق") */}
                <div className="min-w-0 space-y-3 border-t border-[#E7DED8] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#3B242B]">نطاق التطبيق</span>
                    <span className="rounded-lg border border-[#D6C7BE] bg-[#F0E9E4] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#350D19] tabular-nums">
                      المختار: {offerDraft.target_ids.length}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: 'category', label: 'أقسام كاملة' },
                        { id: 'branch', label: 'فروع محددة' },
                        { id: 'products', label: 'منتجات محددة' },
                      ] as const
                    ).map((mode) => {
                      const active = offerDraft.target_type === mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => {
                            setOfferDraft({
                              ...offerDraft,
                              target_type: mode.id,
                              target_ids: [],
                            });
                            setOfferScopeSearch('');
                          }}
                          className={`min-h-[40px] rounded-xl border px-4 py-2 text-xs font-bold transition cursor-pointer ${
                            active
                              ? 'border-[#350D19] bg-[#350D19] text-white shadow-xs'
                              : 'border-[#D6C7BE] bg-white text-[#3B242B] hover:border-[#D97706]'
                          }`}
                        >
                          {mode.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Checklist Container matching 99.png */}
                  <div className="space-y-3 rounded-2xl border border-[#D6C7BE] bg-[#FAF7F5] p-3.5">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <div className="relative flex-1 min-w-0">
                        <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C737B]" />
                        <input
                          value={offerScopeSearch}
                          onChange={(e) => setOfferScopeSearch(e.target.value)}
                          placeholder={
                            offerDraft.target_type === 'category'
                              ? 'ابحث عن قسم...'
                              : offerDraft.target_type === 'branch'
                              ? 'ابحث عن فرع...'
                              : 'ابحث عن منتج أو كود...'
                          }
                          className="box-border min-h-[42px] w-full rounded-xl border border-[#D6C7BE] bg-white pr-9 pl-3 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleSelectVisibleOfferTargets}
                        className="min-h-[42px] shrink-0 rounded-xl border border-[#D6C7BE] bg-white px-4 py-2 text-xs font-bold text-[#3B242B] hover:border-[#D97706] hover:text-[#6B1D34] cursor-pointer"
                      >
                        تحديد الظاهر ({offerScopeItems.length})
                      </button>
                    </div>

                    {offerScopeItems.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#6E565E]">
                        لا توجد عناصر مطابقة للبحث ضمن هذا النطاق.
                      </p>
                    ) : (
                      <div className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
                        {offerScopeItems.map((it) => {
                          const checked = offerDraft.target_ids.includes(it.id);
                          return (
                            <label
                              key={it.id}
                              className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                                checked
                                  ? 'border-[#4A1525] bg-[#FAF7F5] text-[#350D19]'
                                  : 'border-[#D6C7BE] bg-white text-[#3B242B] hover:border-[#D97706]'
                              }`}
                            >
                              <span className="min-w-0 truncate">
                                {it.label}
                                {it.meta && (
                                  <span className="mr-1.5 font-mono text-[10px] font-normal text-[#6E565E]">
                                    ({it.meta})
                                  </span>
                                )}
                              </span>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => handleToggleOfferTargetId(it.id)}
                                className="h-4 w-4 shrink-0 accent-[#4A1525]"
                              />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Bottom Row: Toggle & Submit */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E7DED8] pt-4">
                  <label className="inline-flex min-h-[44px] items-center gap-2 text-xs font-bold text-[#3B242B] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={offerDraft.is_active}
                      onChange={(e) =>
                        setOfferDraft({ ...offerDraft, is_active: e.target.checked })
                      }
                      className="h-4 w-4 accent-[#4A1525]"
                    />
                    <span>تشغيل العرض</span>
                  </label>

                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-6 py-2.5 text-sm font-bold text-white shadow-xs transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    <span>{editingOfferId ? 'حفظ تعديلات العرض' : 'حفظ ونشر العرض'}</span>
                  </button>
                </div>
              </form>

              {/* Saved Offers List (including paused offers) */}
              <div className="space-y-2.5">
                {liveOffers.length === 0 ? (
                  <div className="rounded-2xl border border-[#D6C7BE] bg-white p-8 text-center text-xs text-[#6E565E]">
                    لا توجد عروض ترويجية مسجلة حالياً.
                  </div>
                ) : (
                  liveOffers.map((o) => {
                    const img = offerImageOverrides[o.id];
                    const scopeLabel =
                      o.target_type === 'category'
                        ? 'أقسام كاملة'
                        : o.target_type === 'branch'
                        ? 'فروع محددة'
                        : o.target_type === 'products'
                        ? 'منتجات محددة'
                        : 'جميع المنتجات';
                    const targetCount = Array.isArray(o.target_ids)
                      ? o.target_ids.length
                      : typeof o.target_ids === 'string' && o.target_ids.trim()
                      ? o.target_ids.split(',').filter(Boolean).length
                      : 0;

                    return (
                      <div
                        key={o.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D6C7BE] bg-white px-4 py-3 text-sm shadow-xs"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {img && (
                            <img
                              src={img}
                              alt={o.title}
                              referrerPolicy="no-referrer"
                              className="h-12 w-16 shrink-0 rounded-lg border border-[#E7DED8] bg-[#FAF7F5] object-contain p-0.5"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-bold text-[#1F1216] truncate">{o.title}</p>
                              <span
                                className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                  o.is_active
                                    ? 'bg-[#4A1525]/12 text-[#6B1D34]'
                                    : 'bg-slate-200 text-[#5C474E]'
                                }`}
                              >
                                {o.is_active ? 'نشط' : 'متوقف'}
                              </span>
                            </div>
                            <p className="mt-0.5 text-xs text-[#6E565E]">
                              {o.discount_type === 'percentage'
                                ? `خصم ${o.discount_value}%`
                                : `سعر ثابت ${formatCurrency(o.discount_value)}`}{' '}
                              · {scopeLabel}
                              {o.target_type !== 'all' ? ` (${targetCount})` : ''}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleOfferActive(o)}
                            className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold cursor-pointer ${
                              o.is_active
                                ? 'border-[#F59E0B]/50 bg-[#FFFBEB] text-[#B45309]'
                                : 'border-[#E7DED8] bg-[#FAF7F5] text-[#6B1D34]'
                            }`}
                          >
                            {o.is_active ? 'إيقاف' : 'تشغيل'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEditOffer(o)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D6C7BE] bg-white px-3 py-1.5 text-[11px] font-bold text-[#3B242B] hover:border-[#D97706] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>تعديل</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteOffer(o)}
                            aria-label="حذف العرض"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#FECDD3] bg-[#FFF1F2] text-[#E11D48] hover:bg-[#FFE4E6] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ITEM 4: SHIPPING & GOVERNORATES (Matching 999.png) */}
          {activeTab === 'shipping' && (
            <div className="box-border min-w-0 space-y-5">
              {/* Card 1: Store-Wide Shipping Status Card */}
              <div className="rounded-2xl border border-[#D6C7BE] bg-white p-5 shadow-xs">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <Truck className="h-5 w-5 shrink-0 text-[#350D19]" />
                      <h2 className="font-display text-base font-extrabold text-[#1F1216] sm:text-lg">
                        حالة حساب الشحن على المتجر بالكامل
                      </h2>
                    </div>
                    <p className="text-xs leading-relaxed text-[#5C474E]">
                      تحكّم فوري في تفعيل أو إلغاء حساب مصاريف الشحن لجميع المنتجات وفي إجمالي فاتورة واتساب.
                    </p>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center justify-center rounded-full border px-4 py-1.5 text-xs font-bold ${
                      shippingStopped
                        ? 'border-[#FECDD3] bg-[#FFF1F2] text-[#E11D48]'
                        : 'border-[#FDE68A] bg-[#FAF7F5] text-[#B45309]'
                    }`}
                  >
                    {shippingStopped
                      ? 'الشحن متوقف / ملغي على المتجر'
                      : 'حساب الشحن مفعّل على المتجر'}
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={busy || !shippingStopped}
                    onClick={() => void handleToggleStoreShipping(false)}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-5 py-2.5 text-xs font-bold transition cursor-pointer disabled:cursor-default ${
                      !shippingStopped
                        ? 'border-[#350D19] bg-[#350D19] text-white shadow-xs'
                        : 'border-[#D6C7BE] bg-white text-[#3B242B] hover:border-[#350D19] hover:text-[#350D19]'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>تفعيل حساب الشحن على المتجر</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy || shippingStopped}
                    onClick={() => void handleToggleStoreShipping(true)}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold text-white shadow-xs transition cursor-pointer disabled:cursor-default ${
                      shippingStopped
                        ? 'bg-[#E11D48]/65'
                        : 'bg-[#E11D48] hover:bg-[#BE123C]'
                    }`}
                  >
                    <Power className="h-4 w-4 shrink-0" />
                    <span>إلغاء / إيقاف حساب الشحن على المتجر بالكامل</span>
                  </button>
                </div>
              </div>

              {/* Card 2: Automatic Free-Shipping Threshold */}
              <div className="rounded-2xl border border-[#D6C7BE] bg-white p-5 shadow-xs space-y-4">
                <h3 className="font-display text-base font-extrabold text-[#1F1216]">
                  إعداد الشحن المجاني التلقائي
                </h3>

                {shippingStopped && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-xs font-bold text-[#E11D48]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      حساب الشحن متوقف حالياً على المتجر بالكامل — لا تُضاف أي مصاريف شحن في السلة أو فاتورة واتساب. لإدارة حد الشحن المجاني أعد تفعيل حساب الشحن أولاً.
                    </span>
                  </div>
                )}

                <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                  <label
                    className={`inline-flex min-h-[44px] items-center gap-2 text-xs font-bold ${
                      shippingStopped ? 'text-[#8C737B] cursor-not-allowed' : 'text-[#3B242B] cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={!shippingStopped && freeShippingEnabledDraft}
                      disabled={shippingStopped}
                      onChange={(e) => setFreeShippingEnabledDraft(e.target.checked)}
                      className="h-4 w-4 accent-[#4A1525] disabled:opacity-50"
                    />
                    <span>تفعيل الشحن المجاني عند تجاوز حد الطلب</span>
                  </label>

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-[#3B242B]">
                        الحد الأدنى لإجمالي الطلب بعد الخصم (ج.م)
                      </label>
                      <input
                        type="number"
                        min={0}
                        disabled={shippingStopped}
                        value={shippingStopped ? '' : shippingThresholdDraft}
                        onChange={(e) => setShippingThresholdDraft(e.target.value)}
                        placeholder={shippingStopped ? 'متوقف' : '15000'}
                        className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2 font-mono text-sm text-[#1F1216] placeholder:text-[#8C737B] disabled:cursor-not-allowed disabled:bg-[#F0E9E4] disabled:text-[#8C737B] sm:w-44"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={busy || shippingStopped}
                      onClick={() => void handleSaveShippingThreshold()}
                      className="min-h-[44px] rounded-xl bg-[#350D19] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#6B1D34] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                    >
                      حفظ الشحن المجاني
                    </button>
                  </div>
                </div>
              </div>

              {/* Card 3: Add Governorate & List (Matching 999.png) */}
              <div className="rounded-2xl border border-[#D6C7BE] bg-white p-5 shadow-xs space-y-5">
                <h3 className="font-display text-base font-extrabold text-[#1F1216]">
                  إضافة محافظة أو منطقة جديدة
                </h3>

                <form
                  onSubmit={handleAddGov}
                  className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end"
                >
                  <div className="space-y-1 md:col-span-5">
                    <label className="block text-[11px] font-bold text-[#3B242B]">
                      اسم المحافظة / المنطقة <span className="text-[#E11D48]">*</span>
                    </label>
                    <input
                      required
                      value={newGovName}
                      onChange={(e) => setNewGovName(e.target.value)}
                      placeholder="مثال: القاهرة"
                      className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1 md:col-span-3">
                    <label className="block text-[11px] font-bold text-[#3B242B]">
                      سعر الشحن (ج.م) <span className="text-[#E11D48]">*</span>
                    </label>
                    <input
                      required
                      type="number"
                      min={0}
                      value={newGovFee}
                      onChange={(e) => setNewGovFee(e.target.value)}
                      placeholder="70"
                      className="box-border min-h-[44px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3.5 py-2 font-mono text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <label className="inline-flex min-h-[44px] items-center justify-center gap-2 text-xs font-bold text-[#3B242B] md:col-span-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newGovActive}
                      onChange={(e) => setNewGovActive(e.target.checked)}
                      className="h-4 w-4 accent-[#4A1525]"
                    />
                    <span>التوصيل متاح</span>
                  </label>

                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#350D19] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#6B1D34] disabled:opacity-60 md:col-span-2 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>إضافة</span>
                  </button>
                </form>

                {/* 3-Column Governorate Cards Grid */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {allGovernorates.map((g) => {
                    const isEditing = editingGovId === g.id;
                    if (isEditing) {
                      return (
                        <div
                          key={g.id}
                          className="space-y-2.5 rounded-xl border border-[#D97706] bg-[#FAF7F5] p-3.5"
                        >
                          <input
                            value={editingGovDraft.name}
                            onChange={(e) =>
                              setEditingGovDraft({ ...editingGovDraft, name: e.target.value })
                            }
                            placeholder="اسم المحافظة"
                            className="box-border min-h-[40px] w-full rounded-lg border border-[#D6C7BE] bg-white px-3 text-xs font-bold text-[#1F1216]"
                          />
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              value={editingGovDraft.shipping_fee}
                              onChange={(e) =>
                                setEditingGovDraft({
                                  ...editingGovDraft,
                                  shipping_fee: e.target.value,
                                })
                              }
                              className="box-border min-h-[40px] w-24 rounded-lg border border-[#D6C7BE] bg-white px-2.5 font-mono text-xs text-[#1F1216]"
                            />
                            <span className="text-[11px] text-[#5C474E]">ج.م</span>
                            <label className="mr-auto inline-flex items-center gap-1.5 text-[11px] font-bold text-[#3B242B] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editingGovDraft.is_active}
                                onChange={(e) =>
                                  setEditingGovDraft({
                                    ...editingGovDraft,
                                    is_active: e.target.checked,
                                  })
                                }
                                className="h-3.5 w-3.5 accent-[#4A1525]"
                              />
                              <span>متاح</span>
                            </label>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSaveGovEdit(g.id)}
                              className="flex-1 min-h-[36px] rounded-lg bg-[#350D19] text-[11px] font-bold text-white cursor-pointer"
                            >
                              حفظ
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingGovId(null)}
                              className="flex-1 min-h-[36px] rounded-lg border border-[#D6C7BE] bg-white text-[11px] font-bold text-[#3B242B] cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={g.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-3.5 transition ${
                          g.is_active
                            ? 'border-[#D6C7BE] bg-[#FAF7F5]'
                            : 'border-[#E7DED8] bg-[#F0E9E4] opacity-75'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-extrabold text-[#1F1216]">
                              {g.name}
                            </p>
                            {!g.is_active && (
                              <span className="shrink-0 rounded bg-[#FFF1F2] px-1.5 py-0.5 text-[9px] font-bold text-[#E11D48]">
                                متوقف
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 font-mono text-xs font-bold text-[#D97706] tabular-nums">
                            {formatCurrency(g.shipping_fee)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStartEditGov(g)}
                            className="min-h-[36px] rounded-lg border border-[#D6C7BE] bg-white px-3 text-[11px] font-bold text-[#3B242B] hover:border-[#D97706] hover:text-[#6B1D34] cursor-pointer"
                          >
                            تعديل
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteGov(g)}
                            aria-label={`حذف ${g.name}`}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#FECDD3] bg-[#FFF1F2] text-[#E11D48] hover:bg-[#FFE4E6] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* EXPENSES */}
          {activeTab === 'expenses' && (
            <div className="space-y-5">
              <form onSubmit={handleAddExpense} className="grid gap-3 rounded-2xl border border-[#E7DED8] bg-white p-5 sm:grid-cols-2 lg:grid-cols-5">
                <input required value={expDraft.title} onChange={(e) => setExpDraft({ ...expDraft, title: e.target.value })} placeholder="بند المصروف *" className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-xs" />
                <input value={expDraft.category} onChange={(e) => setExpDraft({ ...expDraft, category: e.target.value })} placeholder="التصنيف" className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-xs" />
                <input required type="number" value={expDraft.amount} onChange={(e) => setExpDraft({ ...expDraft, amount: e.target.value })} placeholder="المبلغ (ج.م)" className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-xs font-mono" />
                <input type="date" value={expDraft.expense_date} onChange={(e) => setExpDraft({ ...expDraft, expense_date: e.target.value })} className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-xs" />
                <button type="submit" className="rounded-xl bg-[#4A1525] px-4 py-2 text-xs font-bold text-white cursor-pointer">
                  إضافة مصروف
                </button>
              </form>

              <div className="divide-y divide-[#F0E9E4] rounded-2xl border border-[#E7DED8] bg-white">
                {expenses.length === 0 ? (
                  <p className="p-8 text-center text-xs text-[#6E565E]">لا توجد مصروفات مسجلة.</p>
                ) : (
                  expenses.map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between px-4 py-3 text-xs">
                      <div>
                        <p className="font-bold">{ex.title}</p>
                        <p className="text-[#6E565E]">{ex.category} · {ex.expense_date}</p>
                      </div>
                      <span className="font-mono font-bold text-[#6B1D34] tabular-nums">
                        {formatCurrency(ex.amount)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* REPORTS */}
          {activeTab === 'reports' && (
            <FinancialReportsTab orders={orders} expenses={expenses} settings={settings} />
          )}

          {/* STAFF (matches 89.png layout in storefront burgundy/amber/ivory palette) */}
          {activeTab === 'staff' && (
            <div className="rounded-2xl border border-[#E7DED8] bg-white p-5 sm:p-6 shadow-xs space-y-6">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-extrabold text-[#1F1216]">
                    {staffDraft.id ? `تعديل بيانات الموظف: ${staffDraft.full_name}` : 'إضافة موظف جديد'}
                  </h2>
                  {staffDraft.id && (
                    <button
                      type="button"
                      onClick={() =>
                        setStaffDraft({
                          id: '',
                          full_name: '',
                          phone: '',
                          employee_code: '',
                          password: '',
                          pin: '',
                          permissions: [],
                          is_active: true,
                        })
                      }
                      className="rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-1.5 text-xs font-bold text-[#4A1525] hover:bg-[#F0E9E4] cursor-pointer"
                    >
                      إلغاء التعديل
                    </button>
                  )}
                </div>

                {/* 5-column inputs row incl. required unique employee_code */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-[#1F1216]">
                      الاسم <span className="text-[#E11D48]">*</span>
                    </label>
                    <input
                      value={staffDraft.full_name}
                      onChange={(e) => setStaffDraft({ ...staffDraft, full_name: e.target.value })}
                      placeholder="اسم الموظف"
                      className="box-border min-h-[42px] w-full rounded-xl border border-[#E7DED8] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#4A1525] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-[#1F1216]">
                      كود الموظف <span className="text-[#E11D48]">*</span>
                    </label>
                    <input
                      dir="ltr"
                      value={staffDraft.employee_code}
                      onChange={(e) => setStaffDraft({ ...staffDraft, employee_code: e.target.value })}
                      placeholder="EMP01"
                      className="box-border min-h-[42px] w-full rounded-xl border border-[#E7DED8] bg-white px-3 py-2 text-right font-mono text-xs font-bold text-[#4A1525] focus:border-[#4A1525] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-[#1F1216]">
                      رقم الموبايل <span className="text-[#E11D48]">*</span>
                    </label>
                    <input
                      dir="ltr"
                      value={staffDraft.phone}
                      onChange={(e) => setStaffDraft({ ...staffDraft, phone: e.target.value })}
                      placeholder="01XXXXXXXXX"
                      className="box-border min-h-[42px] w-full rounded-xl border border-[#E7DED8] bg-white px-3 py-2 text-right font-mono text-xs text-[#1F1216] focus:border-[#4A1525] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-[#1F1216]">
                      كلمة السر {!staffDraft.id && <span className="text-[#E11D48]">*</span>}
                    </label>
                    <input
                      type="password"
                      value={staffDraft.password}
                      onChange={(e) => setStaffDraft({ ...staffDraft, password: e.target.value })}
                      placeholder={staffDraft.id ? 'اتركها فارغة للإبقاء' : 'كلمة المرور'}
                      className="box-border min-h-[42px] w-full rounded-xl border border-[#E7DED8] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#4A1525] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-[#1F1216]">
                      كلمة السر الإضافية {!staffDraft.id && <span className="text-[#E11D48]">*</span>}
                    </label>
                    <input
                      type="password"
                      value={staffDraft.pin}
                      onChange={(e) => setStaffDraft({ ...staffDraft, pin: e.target.value })}
                      placeholder={staffDraft.id ? 'اتركها فارغة للإبقاء' : 'PIN إضافي'}
                      className="box-border min-h-[42px] w-full rounded-xl border border-[#E7DED8] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#4A1525] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/30"
                    />
                  </div>
                </div>

                {/* Boxed permissions card per 89.png */}
                <div className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#1F1216]">
                      الصلاحيات الممنوحة (تُفرض في قاعدة البيانات):
                    </span>
                    <label className="inline-flex items-center gap-2 text-xs font-extrabold text-[#4A1525] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={staffDraft.permissions.includes('all')}
                        onChange={(e) =>
                          setStaffDraft((prev) => ({
                            ...prev,
                            permissions: e.target.checked ? (['all'] as PermissionKey[]) : [],
                          }))
                        }
                        className="h-4 w-4 accent-[#4A1525]"
                      />
                      <span>تحديد الكل (صلاحيات كاملة)</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3 md:grid-cols-5">
                    {PERMISSION_KEYS.map((pk) => {
                      const hasAll = staffDraft.permissions.includes('all');
                      const checked = hasAll || staffDraft.permissions.includes(pk.key);
                      return (
                        <label
                          key={pk.key}
                          className="inline-flex items-center gap-2 text-xs font-semibold text-[#3B242B] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setStaffDraft((prev) => {
                                if (prev.permissions.includes('all')) {
                                  const withoutAll = PERMISSION_KEYS.map((x) => x.key).filter(
                                    (k) => k !== pk.key
                                  );
                                  return { ...prev, permissions: withoutAll };
                                }
                                const next = prev.permissions.includes(pk.key)
                                  ? prev.permissions.filter((x) => x !== pk.key)
                                  : [...prev.permissions, pk.key];
                                return { ...prev, permissions: next };
                              })
                            }
                            className="h-3.5 w-3.5 accent-[#4A1525]"
                          />
                          <span>{pk.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-[#1F1216] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={staffDraft.is_active}
                      onChange={(e) =>
                        setStaffDraft((prev) => ({ ...prev, is_active: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#4A1525]"
                    />
                    <span>حساب الموظف نشط</span>
                  </label>

                  <button
                    type="button"
                    disabled={staffBusy}
                    onClick={async () => {
                      const cleanName = staffDraft.full_name.trim();
                      const cleanCode = staffDraft.employee_code.trim();
                      const cleanPhone = normalizeDigits(staffDraft.phone).replace(/[^\d+]/g, '');
                      if (!cleanName || !cleanPhone || !cleanCode) {
                        notify('يرجى إدخال اسم الموظف وكود الموظف ورقم الموبايل.');
                        return;
                      }
                      const existingDir = extractStaffDirectory(settings);
                      const normalizedNewCode = normalizeLookupCode(cleanCode);
                      const duplicateEntry = existingDir.find(
                        (entry) =>
                          normalizeLookupCode(entry.employee_code) === normalizedNewCode &&
                          (!staffDraft.id || entry.staff_id !== staffDraft.id)
                      );
                      if (duplicateEntry) {
                        notify(`كود الموظف "${cleanCode}" مستخدم بالفعل لموظف آخر.`);
                        return;
                      }
                      if (!staffDraft.id && (!staffDraft.password.trim() || !staffDraft.pin.trim())) {
                        notify('يرجى إدخال كلمة السر وكلمة السر الإضافية (PIN) للموظف الجديد.');
                        return;
                      }
                      if (staffDraft.permissions.length === 0) {
                        notify('يرجى تحديد صلاحية واحدة على الأقل للموظف.');
                        return;
                      }
                      setStaffBusy(true);
                      try {
                        const { data: upsertData, error } = await supabase.rpc('admin_upsert_staff', {
                          p_token: session.token,
                          p_full_name: cleanName,
                          p_phone: cleanPhone,
                          p_password: staffDraft.password.trim() || null,
                          p_pin: staffDraft.pin.trim() || null,
                          p_permissions: staffDraft.permissions,
                          p_id: staffDraft.id || null,
                          p_role: 'staff',
                          p_is_active: staffDraft.is_active,
                        });
                        const upsertLogicErr = extractRpcError(upsertData);
                        if (error || upsertLogicErr) {
                          notify(
                            formatDbError(
                              error || new Error(upsertLogicErr || 'تعذر حفظ حساب الموظف'),
                              'تعذر حفظ حساب الموظف عبر admin_upsert_staff'
                            )
                          );
                          return;
                        }
                        const savedStaffId = staffDraft.id || extractRpcId(upsertData);
                        try {
                          const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
                          const livePm = await loadLatestPaymentMethodsMap();
                          const liveDir = extractStaffDirectory({ ...settings, payment_methods: livePm });
                          const filteredDir = liveDir.filter((entry) => {
                            if (savedStaffId && entry.staff_id === savedStaffId) return false;
                            if (normalizeLookupCode(entry.employee_code) === normalizedNewCode) return false;
                            return true;
                          });
                          const nextDir = [
                            ...filteredDir,
                            {
                              staff_id: savedStaffId,
                              full_name: cleanName,
                              employee_code: cleanCode,
                              is_active: staffDraft.is_active,
                            },
                          ];
                          const updatedPm = mergeNestedMetaKeys(livePm, localPm, {
                            [STAFF_DIRECTORY_META_KEY]: nextDir,
                          });
                          await supabase.rpc('admin_update_settings', {
                            p_token: session.token,
                            p_data: {
                              payment_methods: updatedPm,
                              updated_at: new Date().toISOString(),
                            },
                          });
                        } catch (dirErr) {
                          console.warn('[staff_directory] sync warning:', dirErr);
                        }
                        const wasEdit = Boolean(staffDraft.id);
                        setStaffDraft({
                          id: '',
                          full_name: '',
                          phone: '',
                          employee_code: '',
                          password: '',
                          pin: '',
                          permissions: [],
                          is_active: true,
                        });
                        await Promise.all([loadAdminTables('staff'), syncCatalogAfterMutation()]);
                        notify(wasEdit ? 'تم حفظ تعديلات الموظف بنجاح.' : 'تم إضافة الموظف بنجاح.');
                      } finally {
                        setStaffBusy(false);
                      }
                    }}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#4A1525] px-6 py-2.5 text-xs font-extrabold text-[#FBBF24] shadow-xs transition hover:bg-[#350D19] disabled:opacity-60 cursor-pointer"
                  >
                    {staffBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{staffDraft.id ? 'حفظ التعديلات' : 'إضافة الموظف'}</span>
                  </button>
                </div>
              </div>

              <div className="border-t border-[#E7DED8] pt-5 space-y-3">
                <h3 className="font-display text-sm font-extrabold text-[#1F1216]">
                  قائمة الموظفين ({staffList.length})
                </h3>
                {staffList.length === 0 ? (
                  <p className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-6 text-center text-xs text-[#5C474E]">
                    لا يوجد موظفون مسجّلون حالياً.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {staffList.map((st) => {
                      const permsRaw: unknown = st.permissions;
                      let rawPerms: string[] = [];
                      if (Array.isArray(permsRaw)) {
                        rawPerms = permsRaw.map(String);
                      } else if (typeof permsRaw === 'string') {
                        const s = permsRaw.trim();
                        if (s.startsWith('[') || s.startsWith('{')) {
                          try {
                            const parsed = JSON.parse(s);
                            if (Array.isArray(parsed)) rawPerms = parsed.map(String);
                            else if (parsed && typeof parsed === 'object') {
                              rawPerms = Object.entries(parsed as Record<string, unknown>)
                                .filter(([, v]) => Boolean(v))
                                .map(([k]) => k);
                            }
                          } catch {
                            rawPerms = s ? [s] : [];
                          }
                        } else if (s) {
                          rawPerms = [s];
                        }
                      } else if (permsRaw && typeof permsRaw === 'object') {
                        rawPerms = Object.entries(permsRaw as Record<string, unknown>)
                          .filter(([, v]) => Boolean(v))
                          .map(([k]) => k);
                      }
                      const permLabels = rawPerms.includes('all')
                        ? 'صلاحيات كاملة'
                        : rawPerms
                            .map((k) => PERMISSION_KEYS.find((pk) => pk.key === k)?.label || k)
                            .join(' · ') || 'بدون صلاحيات';
                      const isConfirming = confirmDeleteStaffId === st.id;
                      const staffDirMatch = extractStaffDirectory(settings).find(
                        (d) => d.staff_id && d.staff_id === st.id
                      );
                      const displayEmployeeCode = String(
                        st.employee_code || staffDirMatch?.employee_code || ''
                      ).trim();

                      return (
                        <div
                          key={st.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-4 py-3 text-xs"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-extrabold text-[#1F1216]">{st.full_name}</span>
                              {displayEmployeeCode && (
                                <span
                                  dir="ltr"
                                  className="rounded-md border border-[#D6C7BE] bg-white px-2 py-0.5 font-mono text-[11px] font-extrabold text-[#4A1525]"
                                >
                                  {displayEmployeeCode}
                                </span>
                              )}
                              <span className="text-[#5C474E]">—</span>
                              <span dir="ltr" className="font-mono font-bold text-[#1F1216]">
                                {st.phone}
                              </span>
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                                  st.is_active
                                    ? 'bg-[#D1FAE5] text-[#047857]'
                                    : 'bg-[#FFF1F2] text-[#E11D48]'
                                }`}
                              >
                                {st.is_active ? 'نشط' : 'موقوف'}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#5C474E]">{permLabels}</p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteStaffId(null);
                                setStaffDraft({
                                  id: st.id,
                                  full_name: st.full_name || '',
                                  phone: st.phone || '',
                                  employee_code: displayEmployeeCode,
                                  password: '',
                                  pin: '',
                                  permissions: rawPerms as PermissionKey[],
                                  is_active: st.is_active !== false,
                                });
                              }}
                              className="inline-flex min-h-[34px] items-center rounded-lg border border-[#D6C7BE] bg-white px-3.5 text-[11px] font-bold text-[#1F1216] hover:border-[#4A1525] hover:text-[#4A1525] cursor-pointer"
                            >
                              تعديل
                            </button>

                            {isConfirming ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={staffBusy}
                                  onClick={async () => {
                                    setStaffBusy(true);
                                    try {
                                      const { data: delStaffData, error } = await supabase.rpc('admin_delete_staff', {
                                        p_token: session.token,
                                        p_staff_id: st.id,
                                      });
                                      const delStaffLogicErr = extractRpcError(delStaffData);
                                      if (error || delStaffLogicErr) {
                                        notify(
                                          formatDbError(
                                            error || new Error(delStaffLogicErr || 'تعذر حذف الموظف'),
                                            'تعذر حذف الموظف عبر admin_delete_staff'
                                          )
                                        );
                                        return;
                                      }
                                      try {
                                        const localPm = (settings.payment_methods || {}) as Record<string, unknown>;
                                        const livePm = await loadLatestPaymentMethodsMap();
                                        const liveDir = extractStaffDirectory({ ...settings, payment_methods: livePm });
                                        const nextDir = liveDir.filter((entry) => entry.staff_id !== st.id);
                                        const updatedPm = mergeNestedMetaKeys(livePm, localPm, {
                                          [STAFF_DIRECTORY_META_KEY]: nextDir,
                                        });
                                        await supabase.rpc('admin_update_settings', {
                                          p_token: session.token,
                                          p_data: {
                                            payment_methods: updatedPm,
                                            updated_at: new Date().toISOString(),
                                          },
                                        });
                                      } catch (dirErr) {
                                        console.warn('[staff_directory] delete sync warning:', dirErr);
                                      }
                                      setConfirmDeleteStaffId(null);
                                      if (staffDraft.id === st.id) {
                                        setStaffDraft({
                                          id: '',
                                          full_name: '',
                                          phone: '',
                                          employee_code: '',
                                          password: '',
                                          pin: '',
                                          permissions: [],
                                          is_active: true,
                                        });
                                      }
                                      await Promise.all([loadAdminTables('staff'), syncCatalogAfterMutation()]);
                                      notify(`تم حذف الموظف "${st.full_name}" وإنهاء جلساته.`);
                                    } finally {
                                      setStaffBusy(false);
                                    }
                                  }}
                                  className="inline-flex min-h-[34px] items-center rounded-lg bg-[#E11D48] px-3 text-[11px] font-bold text-white hover:bg-[#BE123C] cursor-pointer"
                                >
                                  تأكيد
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteStaffId(null)}
                                  className="inline-flex min-h-[34px] items-center rounded-lg border border-[#D6C7BE] bg-white px-2.5 text-[11px] font-bold text-[#5C474E] cursor-pointer"
                                >
                                  إلغاء
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteStaffId(st.id)}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-3 text-[11px] font-bold text-[#E11D48] hover:bg-[#FFE4E6] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>حذف</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PROMO CODES */}
          {activeTab === 'promocodes' && (
            <PromoCodesPanel
              settings={settings}
              sessionToken={session.token}
              onSaved={async () => {
                await syncCatalogAfterMutation();
              }}
              notify={notify}
            />
          )}

          {/* STANDALONE STAFF REPORT (directly below staff in sidebar, NOT nested inside staff) */}
          {activeTab === 'staffreport' && (
            <StaffReportPanel
              orders={orders}
              staffList={staffList}
              settings={settings}
            />
          )}

          {/* LOGS */}
          {activeTab === 'logs' && (
            <div className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="font-display text-lg font-extrabold text-[#3B242B]">
                  سجل النشاط والويب هوك ({filteredLogs.length} / {logs.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleMarkAllLogsRead()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E7DED8] bg-white px-3 py-1.5 text-xs font-semibold text-[#6B1D34] hover:bg-[#FAF7F5] cursor-pointer"
                  >
                    <CheckCheck className="h-4 w-4 text-[#D97706]" />
                    <span>تحديد الكل كمقروء</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogClearConfirmStep(1)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3 py-1.5 text-xs font-bold text-[#BE123C] hover:bg-[#FFE4E6] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>حذف سجل الإشعارات بالكامل</span>
                  </button>
                </div>
              </div>

              {/* Search & Staff Actor Filter (Items 3 & 4) */}
              <div className="flex flex-col gap-2.5 rounded-2xl border border-[#E7DED8] bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 sm:max-w-md">
                  <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C737B]" />
                  <input
                    type="search"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="ابحث في السجلات (الموظف، الإجراء، الكود، المعرّف)..."
                    className="box-border min-h-[40px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] pr-9 pl-3 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', 'الكل'],
                      ['staff', 'الموظفين'],
                      ['admin', 'المدير العام'],
                      ['system', 'النظام'],
                    ] as ['all' | 'staff' | 'admin' | 'system', string][]
                  ).map(([key, label]) => (
                    <button
                      key={`log-filter-${key}`}
                      type="button"
                      onClick={() => setLogActorFilter(key)}
                      className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                        logActorFilter === key
                          ? 'bg-[#4A1525] text-white'
                          : 'bg-[#FAF7F5] text-[#5C474E] hover:bg-[#EAE0D5]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-[#F0E9E4] rounded-2xl border border-[#E7DED8] bg-white">
                {filteredLogs.length === 0 ? (
                  <p className="p-8 text-center text-xs text-[#6E565E]">لا توجد سجلات مطابقة.</p>
                ) : (
                  filteredLogs.map((lg) => {
                    const isUnread = lg.is_read === false;
                    const summary = (lg as ActivityLog & { summary?: string | null }).summary;
                    const rawActorType = String(lg.actor_type || '').trim().toLowerCase();
                    const isStaff = rawActorType === 'staff';
                    const isAdmin = rawActorType === 'admin';
                    const actorLabel = isStaff
                      ? `موظف: ${lg.actor_name || 'غير محدد'}`
                      : isAdmin
                        ? `مدير عام: ${lg.actor_name || 'الإدارة'}`
                        : `نظام${lg.actor_name ? `: ${lg.actor_name}` : ''}`;

                    return (
                      <div
                        key={lg.id}
                        className={`flex flex-col gap-2 px-4 py-3 text-xs transition-colors sm:flex-row sm:items-start sm:justify-between ${
                          isUnread
                            ? 'border-r-4 border-r-[#D97706] bg-[#FFFBEB]'
                            : 'bg-white opacity-90'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {isUnread && (
                              <span
                                aria-label="غير مقروء"
                                className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#D97706]"
                              />
                            )}
                            <p className={isUnread ? 'font-extrabold text-[#350D19]' : 'font-semibold text-[#5C474E]'}>
                              {summary || lg.action}
                            </p>
                            {isUnread && (
                              <span className="rounded-md bg-[#4A1525] px-2 py-0.5 text-[10px] font-bold text-[#FBBF24]">
                                جديد
                              </span>
                            )}
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                isStaff
                                  ? 'border border-[#D97706]/40 bg-[#FEF3C7] text-[#92400E]'
                                  : isAdmin
                                    ? 'bg-[#4A1525]/12 text-[#4A1525]'
                                    : 'bg-slate-100 text-[#5C474E]'
                              }`}
                            >
                              {actorLabel}
                            </span>
                          </div>
                          <p className={isUnread ? 'text-[#5C474E] font-medium' : 'text-[#8C737B]'}>
                            {lg.entity_type || 'عام'}
                            {lg.entity_id ? ` (#${lg.entity_id})` : ''}
                            {summary ? ` · ${lg.action}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-2 sm:justify-end shrink-0">
                          <span dir="ltr" className={`font-mono text-[10px] ${isUnread ? 'font-bold text-[#4A1525]' : 'text-[#8C737B]'}`}>
                            {new Date(lg.created_at).toLocaleString('ar-EG')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setLogPendingDelete(lg)}
                            title="حذف هذا السجل"
                            aria-label="حذف هذا السجل"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#FECDD3] bg-[#FFF1F2] text-[#E11D48] hover:bg-[#FFE4E6] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ITEMS 2 & 5: SETTINGS, 3-SLOT HEADER BANNERS & FULL PAYMENT METHODS */}
          {activeTab === 'settings' && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="space-y-4 rounded-2xl border border-[#E7DED8] bg-white p-5">
                <h2 className="font-display text-base font-extrabold text-[#6B1D34]">
                  هوية المتجر والتواصل
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input value={settingsForm.store_name} onChange={(e) => setSettingsForm({ ...settingsForm, store_name: e.target.value })} placeholder="اسم المتجر" className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-sm" />
                  <input value={settingsForm.brand_subtitle} onChange={(e) => setSettingsForm({ ...settingsForm, brand_subtitle: e.target.value })} placeholder="الوصف المختصر" className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-sm" />
                  <input dir="ltr" value={settingsForm.whatsapp_number} onChange={(e) => setSettingsForm({ ...settingsForm, whatsapp_number: e.target.value })} placeholder="رقم واتساب محلي" className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-sm text-right" />
                  <input dir="ltr" value={settingsForm.whatsapp_intl} onChange={(e) => setSettingsForm({ ...settingsForm, whatsapp_intl: e.target.value })} placeholder="رقم واتساب دولي" className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-sm text-right" />
                  <input value={settingsForm.address} onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })} placeholder="العنوان" className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-sm sm:col-span-2" />
                  <input dir="ltr" value={settingsForm.facebook_url} onChange={(e) => setSettingsForm({ ...settingsForm, facebook_url: e.target.value })} placeholder="رابط فيسبوك" className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-xs text-right" />
                  <input dir="ltr" value={settingsForm.instagram_url} onChange={(e) => setSettingsForm({ ...settingsForm, instagram_url: e.target.value })} placeholder="رابط إنستجرام" className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-xs text-right" />
                </div>
                <textarea rows={2} value={settingsForm.hero_welcome_text} onChange={(e) => setSettingsForm({ ...settingsForm, hero_welcome_text: e.target.value })} placeholder="النص الترحيبي بالواجهة" className="w-full rounded-xl border border-[#E7DED8] bg-[#FAF7F5] px-3 py-2 text-sm" />

                <ImageUploadField
                  label="شعار المتجر (Logo)"
                  value={settingsForm.logo_url}
                  sessionToken={session.token}
                  onChange={(url) => setSettingsForm({ ...settingsForm, logo_url: url })}
                />
              </div>

              {/* 3 Independent Header Banner Slots */}
              <div className="space-y-4 rounded-2xl border border-[#E7DED8] bg-white p-5">
                <div>
                  <h2 className="font-display text-base font-extrabold text-[#6B1D34]">
                    بانرات الهيدر المتحركة (3 شرائح)
                  </h2>
                  <p className="mt-1 text-xs text-[#6E565E]">
                    الشرائح الفارغة يتم تخطيها تلقائياً في المتجر حتى لا تظهر أي صور مكسورة.
                  </p>
                </div>
                <div className="grid gap-4">
                  <ImageUploadField label="الهيدر الأول (Header 1 — الرئيسي)" value={settingsForm.header_slot_1} sessionToken={session.token} onChange={(url) => setSettingsForm({ ...settingsForm, header_slot_1: url })} placeholder="/header-1.jpeg" />
                  <ImageUploadField label="الهيدر الثاني (Header 2 — اختياري)" value={settingsForm.header_slot_2} sessionToken={session.token} onChange={(url) => setSettingsForm({ ...settingsForm, header_slot_2: url })} placeholder="اتركه فارغاً أو ارفع صورة" />
                  <ImageUploadField label="الهيدر الثالث (Header 3 — اختياري)" value={settingsForm.header_slot_3} sessionToken={session.token} onChange={(url) => setSettingsForm({ ...settingsForm, header_slot_3: url })} placeholder="اتركه فارغاً أو ارفع صورة" />
                </div>
              </div>

              {/* ITEM 4: 2-COLUMN PAYMENT CARDS, EDITABLE FIELDS, TOGGLEABLE NON-GREEN BADGES & LIVE SUPABASE SAVE */}
              <div className="space-y-4 rounded-2xl border border-[#D6C7BE] bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D6C7BE] pb-3">
                  <div>
                    <h2 className="font-display text-base font-extrabold text-[#350D19]">
                      طرق الدفع والشارات الترويجية
                    </h2>
                    <p className="mt-0.5 text-xs text-[#5C474E]">
                      جميع الحقول قابلة للتعديل مباشرة. اضغط «حفظ الإعدادات وطرق الدفع» لتثبيت التغييرات في السلة فوراً.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                        isSettingsDirty
                          ? 'bg-[#F59E0B] text-white'
                          : 'bg-[#FAF7F5] border border-[#D6C7BE] text-[#5C474E]'
                      }`}
                    >
                      {isSettingsDirty ? 'توجد تغييرات غير محفوظة' : 'جميع التغييرات محفوظة'}
                    </span>
                  </div>
                </div>

                {/* 2-Column Grid of Payment Cards */}
                <div className="grid gap-4 lg:grid-cols-2">
                  {/* 1. COD */}
                  <div className="flex flex-col space-y-3 rounded-2xl border border-[#D6C7BE] bg-[#FAF7F5] p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D6C7BE] pb-2.5">
                      <label className="flex items-center gap-2 text-sm font-extrabold text-[#1F1216] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settingsForm.cod_enabled}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, cod_enabled: e.target.checked });
                          }}
                          className="h-4 w-4 accent-[#4A1525]"
                        />
                        <span>الدفع عند الاستلام (COD)</span>
                      </label>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
                          settingsForm.cod_enabled ? 'bg-[#4A1525]' : 'bg-[#E11D48]'
                        }`}
                      >
                        {settingsForm.cod_enabled ? 'مفعّل' : 'موقوف'}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-[#3B242B]">تعليمات الدفع عند الاستلام</label>
                      <textarea
                        rows={2}
                        value={settingsForm.cod_instructions}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, cod_instructions: e.target.value });
                        }}
                        placeholder="تعليمات الدفع عند الاستلام..."
                        className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                      />
                    </div>

                    <div className="mt-auto space-y-2 rounded-xl border border-[#D6C7BE] bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-[#1F1216] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settingsForm.cod_badge_enabled}
                            onChange={(e) => {
                              setSaveStatus(null);
                              setSettingsForm({ ...settingsForm, cod_badge_enabled: e.target.checked });
                            }}
                            className="accent-[#EA580C]"
                          />
                          <span>ظاهرة</span>
                        </label>
                        {settingsForm.cod_badge_enabled && settingsForm.cod_badge.trim() ? (
                          <span className="rounded-full bg-[#EA580C] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                            {settingsForm.cod_badge}
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-[#6E565E]">
                            مخفية حالياً في السلة
                          </span>
                        )}
                      </div>
                      <input
                        value={settingsForm.cod_badge}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, cod_badge: e.target.value });
                        }}
                        placeholder='نص الشارة (مثال: شحن مجاني)'
                        className="w-full rounded-lg border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-1.5 text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* 2. Vodafone Cash */}
                  <div className="flex flex-col space-y-3 rounded-2xl border border-[#D6C7BE] bg-[#FAF7F5] p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D6C7BE] pb-2.5">
                      <label className="flex items-center gap-2 text-sm font-extrabold text-[#1F1216] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settingsForm.vf_enabled}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, vf_enabled: e.target.checked });
                          }}
                          className="h-4 w-4 accent-[#4A1525]"
                        />
                        <span>فودافون كاش</span>
                      </label>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
                          settingsForm.vf_enabled ? 'bg-[#4A1525]' : 'bg-[#E11D48]'
                        }`}
                      >
                        {settingsForm.vf_enabled ? 'مفعّل' : 'موقوف'}
                      </span>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#3B242B]">رقم المحفظة</label>
                        <input
                          dir="ltr"
                          value={settingsForm.vf_account_number}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, vf_account_number: e.target.value });
                          }}
                          placeholder="010xxxxxxxx"
                          className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs font-mono text-right text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#3B242B]">اسم صاحب المحفظة</label>
                        <input
                          value={settingsForm.vf_account_name}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, vf_account_name: e.target.value });
                          }}
                          placeholder="اسم صاحب الحساب"
                          className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-[#3B242B]">تعليمات التحويل</label>
                      <textarea
                        rows={2}
                        value={settingsForm.vf_instructions}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, vf_instructions: e.target.value });
                        }}
                        placeholder="تعليمات التحويل عبر فودافون كاش..."
                        className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                      />
                    </div>

                    <div className="mt-auto space-y-2 rounded-xl border border-[#D6C7BE] bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-[#1F1216] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settingsForm.vf_badge_enabled}
                            onChange={(e) => {
                              setSaveStatus(null);
                              setSettingsForm({ ...settingsForm, vf_badge_enabled: e.target.checked });
                            }}
                            className="accent-[#EA580C]"
                          />
                          <span>ظاهرة</span>
                        </label>
                        {settingsForm.vf_badge_enabled && settingsForm.vf_badge.trim() ? (
                          <span className="rounded-full bg-[#EA580C] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                            {settingsForm.vf_badge}
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-[#6E565E]">
                            مخفية حالياً في السلة
                          </span>
                        )}
                      </div>
                      <input
                        value={settingsForm.vf_badge}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, vf_badge: e.target.value });
                        }}
                        placeholder='نص الشارة (مثال: شحن مجاني بدون حد أدنى)'
                        className="w-full rounded-lg border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-1.5 text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* 3. InstaPay */}
                  <div className="flex flex-col space-y-3 rounded-2xl border border-[#D6C7BE] bg-[#FAF7F5] p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D6C7BE] pb-2.5">
                      <label className="flex items-center gap-2 text-sm font-extrabold text-[#1F1216] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settingsForm.ipa_enabled}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, ipa_enabled: e.target.checked });
                          }}
                          className="h-4 w-4 accent-[#4A1525]"
                        />
                        <span>إنستا باي (InstaPay)</span>
                      </label>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
                          settingsForm.ipa_enabled ? 'bg-[#4A1525]' : 'bg-[#E11D48]'
                        }`}
                      >
                        {settingsForm.ipa_enabled ? 'مفعّل' : 'موقوف'}
                      </span>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#3B242B]">عنوان IPA / رقم الحساب</label>
                        <input
                          dir="ltr"
                          value={settingsForm.ipa_account_number}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, ipa_account_number: e.target.value });
                          }}
                          placeholder="name@instapay"
                          className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs font-mono text-right text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#3B242B]">اسم صاحب الحساب</label>
                        <input
                          value={settingsForm.ipa_account_name}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, ipa_account_name: e.target.value });
                          }}
                          placeholder="اسم صاحب الحساب"
                          className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-[#3B242B]">تعليمات التحويل</label>
                      <textarea
                        rows={2}
                        value={settingsForm.ipa_instructions}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, ipa_instructions: e.target.value });
                        }}
                        placeholder="تعليمات التحويل عبر إنستا باي..."
                        className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                      />
                    </div>

                    <div className="mt-auto space-y-2 rounded-xl border border-[#D6C7BE] bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-[#1F1216] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settingsForm.ipa_badge_enabled}
                            onChange={(e) => {
                              setSaveStatus(null);
                              setSettingsForm({ ...settingsForm, ipa_badge_enabled: e.target.checked });
                            }}
                            className="accent-[#4A1525]"
                          />
                          <span>ظاهرة</span>
                        </label>
                        {settingsForm.ipa_badge_enabled && settingsForm.ipa_badge.trim() ? (
                          <span className="rounded-full bg-[#4A1525] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                            {settingsForm.ipa_badge}
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-[#6E565E]">
                            مخفية حالياً في السلة
                          </span>
                        )}
                      </div>
                      <input
                        value={settingsForm.ipa_badge}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, ipa_badge: e.target.value });
                        }}
                        placeholder="نص الشارة (مثال: تحويل فوري)"
                        className="w-full rounded-lg border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-1.5 text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* 4. Kashier */}
                  <div className="flex flex-col space-y-3 rounded-2xl border border-[#D6C7BE] bg-[#FAF7F5] p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D6C7BE] pb-2.5">
                      <label className="flex items-center gap-2 text-sm font-extrabold text-[#1F1216] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settingsForm.kashier_enabled}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, kashier_enabled: e.target.checked });
                          }}
                          className="h-4 w-4 accent-[#4A1525]"
                        />
                        <span>{settingsForm.kashier_label || 'كاشير (Kashier)'}</span>
                      </label>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
                          settingsForm.kashier_enabled ? 'bg-[#4A1525]' : 'bg-[#E11D48]'
                        }`}
                      >
                        {settingsForm.kashier_enabled ? 'مفعّل' : 'موقوف'}
                      </span>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#3B242B]">الاسم الظاهر للعميل</label>
                        <input
                          value={settingsForm.kashier_label}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, kashier_label: e.target.value });
                          }}
                          placeholder="كاشير (Kashier)"
                          className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#3B242B]">معرف التاجر (Merchant ID)</label>
                        <input
                          dir="ltr"
                          value={settingsForm.kashier_merchant_id}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, kashier_merchant_id: e.target.value });
                          }}
                          placeholder="MID-xxxxx-xxx"
                          className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs font-mono text-right text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                        />
                      </div>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#3B242B]">وضع التشغيل</label>
                        <select
                          value={settingsForm.kashier_mode}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({
                              ...settingsForm,
                              kashier_mode: e.target.value === 'live' ? 'live' : 'test',
                            });
                          }}
                          className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                        >
                          <option value="test">اختبار (test)</option>
                          <option value="live">فعلي (live)</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#3B242B]">ملاحظة المفاتيح (غير سرية)</label>
                        <input
                          value={settingsForm.kashier_key_note}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, kashier_key_note: e.target.value });
                          }}
                          placeholder="تُحفظ المفاتيح السرية على الخادم فقط"
                          className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-[#3B242B]">تعليمات العميل عند الدفع عبر كاشير</label>
                      <textarea
                        rows={2}
                        value={settingsForm.kashier_customer_instructions}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({
                            ...settingsForm,
                            kashier_customer_instructions: e.target.value,
                          });
                        }}
                        placeholder="اكتب التعليمات التي ستظهر للعميل عند اختيار كاشير..."
                        className="w-full rounded-xl border border-[#D6C7BE] bg-white px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none focus:ring-2 focus:ring-[#FBBF24]/40"
                      />
                    </div>

                    <div className="mt-auto space-y-2 rounded-xl border border-[#D6C7BE] bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-[#1F1216] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settingsForm.kashier_badge_enabled}
                            onChange={(e) => {
                              setSaveStatus(null);
                              setSettingsForm({
                                ...settingsForm,
                                kashier_badge_enabled: e.target.checked,
                              });
                            }}
                            className="accent-[#4A1525]"
                          />
                          <span>ظاهرة</span>
                        </label>
                        {settingsForm.kashier_badge_enabled && settingsForm.kashier_badge.trim() ? (
                          <span className="rounded-full bg-[#4A1525] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                            {settingsForm.kashier_badge}
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-[#6E565E]">
                            مخفية حالياً في السلة
                          </span>
                        )}
                      </div>
                      <input
                        value={settingsForm.kashier_badge}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, kashier_badge: e.target.value });
                        }}
                        placeholder="نص الشارة (مثال: دفع إلكتروني آمن)"
                        className="w-full rounded-lg border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-1.5 text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-3 border-t border-[#D6C7BE] pt-4">
                  <p className="text-xs font-extrabold text-[#1F1216]">
                    تغيير كلمة مرور المدير (اختياري)
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 max-w-2xl">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-[#1F1216]">
                        كلمة المرور الحالية {newAdminPassword.trim() ? <span className="text-[#E11D48]">*</span> : null}
                      </label>
                      <input
                        type="password"
                        required={Boolean(newAdminPassword.trim())}
                        value={currentAdminPassword}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setCurrentAdminPassword(e.target.value);
                        }}
                        placeholder="مطلوبة عند تغيير كلمة المرور"
                        className="w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-[#1F1216]">
                        كلمة المرور الجديدة
                      </label>
                      <input
                        type="password"
                        value={newAdminPassword}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setNewAdminPassword(e.target.value);
                        }}
                        placeholder="اتركه فارغاً لعدم التغيير"
                        className="w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] px-3 py-2 text-xs text-[#1F1216] focus:border-[#D97706] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#D6C7BE] bg-white p-4 shadow-xs">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-[#350D19] to-[#6B1D34] px-6 py-3 text-sm font-bold text-white shadow-sm cursor-pointer hover:brightness-110 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  <span>حفظ الإعدادات وطرق الدفع</span>
                </button>

                {saveStatus && (
                  <div
                    role="status"
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
                      saveStatus.type === 'success'
                        ? 'bg-[#4A1525] text-white'
                        : 'bg-[#FFF1F2] border border-[#FECDD3] text-[#E11D48]'
                    }`}
                  >
                    {saveStatus.type === 'success' ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <AlertCircle className="h-4 w-4" />
                    )}
                    <span>{saveStatus.message}</span>
                  </div>
                )}

                {isSettingsDirty && !saveStatus && (
                  <span className="text-xs font-bold text-[#D97706]">
                    لديك تعديلات غير محفوظة بعد — اضغط للحفظ وتحديث السلة.
                  </span>
                )}
              </div>
            </form>
          )}
          </div>
        </div>
      </div>

      {/* Printable Order Invoice Modal (Thermal 57/58/80/110mm, A5, A4, Custom mm) */}
      {printOrder && (() => {
        const pageConfig = resolvePrintPageConfig(
          orderPrintPreset,
          orderPrintCustomW,
          orderPrintCustomH,
          orderPrintOrientation
        );
        const canChooseOrientation =
          orderPrintPreset === 'a5' ||
          orderPrintPreset === 'a4' ||
          (orderPrintPreset === 'custom' && orderPrintCustomH > 0);
        const rawSubtotal = Math.max(0, Number(printOrder.subtotal || 0));
        const discountTotal = Math.max(0, Number(printOrder.discount_total || 0));
        const originalSubtotal = rawSubtotal + discountTotal;
        const effectiveShipping = Math.max(0, Number(printOrder.shipping_fee || 0));
        const effectiveTotal = Math.max(
          0,
          Number(printOrder.total_amount ?? rawSubtotal + effectiveShipping)
        );
        const invoicePaymentLabel = getPaymentMethodLabel(
          printOrder.payment_method,
          printOrder.payment_channel,
          settings
        );

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="طباعة فاتورة الطلب"
            className="fixed inset-0 z-[70] flex flex-col bg-[#1F1216]/60 backdrop-blur-[2px] p-3 sm:p-6 overflow-y-auto"
          >
            <div className="mx-auto w-full max-w-3xl rounded-2xl border border-[#D6C7BE] bg-[#FAF7F5] shadow-2xl overflow-hidden">
              {/* Controls */}
              <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-[#E7DED8] bg-white px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="مقاس ورق الفاتورة"
                    value={orderPrintPreset}
                    onChange={(e) => setOrderPrintPreset(e.target.value as PrintPaperPreset)}
                    className="rounded-lg border border-[#E7DED8] bg-[#FAF7F5] px-2.5 py-1.5 text-xs font-semibold"
                  >
                    {PRINT_PRESET_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  {orderPrintPreset === 'custom' && (
                    <>
                      <label className="flex items-center gap-1 text-[11px] font-semibold text-[#5C474E]">
                        <span>العرض (mm)</span>
                        <input
                          type="number"
                          min={40}
                          max={350}
                          value={orderPrintCustomW}
                          onChange={(e) => setOrderPrintCustomW(Number(e.target.value) || 80)}
                          className="w-16 rounded-lg border border-[#E7DED8] px-2 py-1 text-xs font-mono"
                        />
                      </label>
                      <label
                        className="flex items-center gap-1 text-[11px] font-semibold text-[#5C474E]"
                        title="0 = رول حراري متصل بارتفاع تلقائي"
                      >
                        <span>الطول (mm)</span>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={orderPrintCustomH}
                          onChange={(e) =>
                            setOrderPrintCustomH(Math.max(0, Number(e.target.value) || 0))
                          }
                          className="w-16 rounded-lg border border-[#E7DED8] px-2 py-1 text-xs font-mono"
                        />
                      </label>
                    </>
                  )}

                  {canChooseOrientation && (
                    <select
                      aria-label="اتجاه طباعة الفاتورة"
                      value={orderPrintOrientation}
                      onChange={(e) =>
                        setOrderPrintOrientation(e.target.value as PrintOrientation)
                      }
                      className="rounded-lg border border-[#E7DED8] bg-[#FAF7F5] px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <option value="portrait">طولي (Portrait)</option>
                      <option value="landscape">عرضي (Landscape)</option>
                    </select>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => triggerChromePrint(pageConfig, '#order-invoice-print-area')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-[#350D19] to-[#4A1525] px-4 py-2 text-xs font-bold text-white cursor-pointer hover:brightness-110"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>طباعة الفاتورة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintOrder(null)}
                    aria-label="إغلاق نافذة الطباعة"
                    className="rounded-xl border border-[#D6C7BE] bg-white p-2 text-[#5C474E] cursor-pointer hover:bg-[#FAF7F5]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <p className="w-full text-[11px] text-[#5C474E]">
                  المقاس الفعّال:{' '}
                  <strong className="font-mono text-[#4A1525]">
                    {pageConfig.widthMm}mm ×{' '}
                    {pageConfig.heightMm > 0 ? `${pageConfig.heightMm}mm` : 'تلقائي (رول حراري)'}
                  </strong>
                  {!pageConfig.isThermalRoll && (
                    <span> · {pageConfig.orientation === 'landscape' ? 'عرضي' : 'طولي'}</span>
                  )}
                </p>
              </div>

              {/* Preview / Printable Sheet */}
              <div className="p-4 sm:p-6 overflow-x-auto">
                <div
                  id="order-invoice-print-area"
                  dir="rtl"
                  className="print-area mx-auto rounded-xl border border-[#E7DED8] bg-white p-4 text-[#1F1216] shadow-xs"
                  style={{ maxWidth: `${pageConfig.widthMm}mm` }}
                >
                  <div className="border-b border-dashed border-[#D6C7BE] pb-2.5 text-center">
                    <h3 className="font-display text-base font-extrabold text-[#4A1525]">
                      {normalizeStoreSettings(settings).store_name}
                    </h3>
                    {settings.whatsapp_number && (
                      <p dir="ltr" className="font-mono text-[11px] text-[#5C474E]">
                        {settings.whatsapp_number}
                      </p>
                    )}
                    <p className="mt-1 text-[11px] font-bold text-[#1F1216]">
                      فاتورة طلب #{printOrder.order_number || printOrder.id.slice(0, 8)}
                    </p>
                    {printOrder.invoice_code && (
                      <p dir="ltr" className="font-mono text-[10px] text-[#5C474E]">
                        {printOrder.invoice_code}
                      </p>
                    )}
                    <p className="text-[10px] text-[#5C474E]">
                      {formatCairoDateTime(printOrder.created_at)}
                    </p>
                  </div>

                  <div className="mt-2.5 space-y-1 border-b border-dashed border-[#D6C7BE] pb-2.5 text-[11px]">
                    <p>
                      <strong>العميل:</strong> {printOrder.customer_name}
                    </p>
                    <p>
                      <strong>الموبايل:</strong>{' '}
                      <span dir="ltr" className="font-mono">
                        {printOrder.customer_phone}
                      </span>
                    </p>
                    {printOrder.governorate_name && (
                      <p>
                        <strong>المحافظة:</strong> {printOrder.governorate_name}
                      </p>
                    )}
                    {printOrder.address && (
                      <p>
                        <strong>العنوان:</strong> {printOrder.address}
                      </p>
                    )}
                    <p>
                      <strong>طريقة الدفع:</strong> {invoicePaymentLabel}
                    </p>
                    {printOrder.payment_reference && (
                      <p>
                        <strong>مرجع الدفع:</strong>{' '}
                        <span dir="ltr" className="font-mono">
                          {printOrder.payment_reference}
                        </span>
                      </p>
                    )}
                  </div>

                  <table className="mt-2.5 w-full border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-[#D6C7BE] text-right text-[#5C474E]">
                        <th className="py-1 font-bold">الصنف</th>
                        <th className="py-1 text-center font-bold">ك</th>
                        <th className="py-1 text-left font-bold">السعر</th>
                        <th className="py-1 text-left font-bold">الإجمالي</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0E9E4]">
                      {(printOrder.items || []).map((item, idx) => (
                        <tr key={item.id || `p-item-${idx}`} className="print-break-avoid">
                          <td className="py-1.5 pl-1 align-top">
                            <span className="font-semibold">{item.product_name}</span>
                            {item.variant_label && (
                              <span className="block text-[10px] text-[#5C474E]">
                                {item.variant_label}
                              </span>
                            )}
                            {(() => {
                              const resolvedCode = resolveDisplayProductCode(item);
                              return resolvedCode ? (
                                <span className="block font-mono text-[9px] text-[#5C474E]">
                                  {resolvedCode}
                                </span>
                              ) : null;
                            })()}
                          </td>
                          <td className="py-1.5 text-center align-top font-mono tabular-nums">
                            {item.quantity}
                          </td>
                          <td className="py-1.5 text-left align-top font-mono tabular-nums">
                            {formatCurrency(item.unit_price)}
                          </td>
                          <td className="py-1.5 text-left align-top font-mono font-bold tabular-nums">
                            {formatCurrency(item.line_total || item.unit_price * item.quantity)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <dl className="mt-2.5 space-y-1 border-t border-dashed border-[#D6C7BE] pt-2.5 text-[11px]">
                    {discountTotal > 0 && (
                      <>
                        <div className="flex justify-between">
                          <dt>الإجمالي قبل الخصم</dt>
                          <dd className="font-mono tabular-nums">
                            {formatCurrency(originalSubtotal)}
                          </dd>
                        </div>
                        <div className="flex justify-between font-semibold text-[#B45309]">
                          <dt>إجمالي الخصم</dt>
                          <dd className="font-mono tabular-nums">
                            -{formatCurrency(discountTotal)}
                          </dd>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between">
                      <dt>المجموع الفرعي</dt>
                      <dd className="font-mono tabular-nums">{formatCurrency(rawSubtotal)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>الشحن</dt>
                      <dd className="font-mono tabular-nums">
                        {effectiveShipping > 0 ? formatCurrency(effectiveShipping) : 'مجاني'}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-[#D6C7BE] pt-1.5 text-xs font-extrabold text-[#4A1525]">
                      <dt>الإجمالي المستحق</dt>
                      <dd className="font-mono tabular-nums">{formatCurrency(effectiveTotal)}</dd>
                    </div>
                  </dl>

                  {printOrder.notes && (
                    <p className="mt-2.5 border-t border-dashed border-[#D6C7BE] pt-2 text-[10px] text-[#5C474E]">
                      <strong>ملاحظات:</strong> {printOrder.notes}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* In-app confirmation modal: Clear ALL activity logs (double confirmation, Item 3) */}
      {logClearConfirmStep > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-[#FECDD3] bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-[#BE123C]">
                <AlertCircle className="h-5 w-5 shrink-0" />
                <h3 className="font-display text-base font-extrabold">
                  {logClearConfirmStep === 1
                    ? 'حذف سجل الإشعارات بالكامل'
                    : 'تأكيد نهائي لا يمكن التراجع عنه'}
                </h3>
              </div>
              <button
                type="button"
                disabled={logDeleteBusy}
                onClick={() => setLogClearConfirmStep(0)}
                className="rounded-lg p-1 text-[#5C474E] hover:bg-[#FAF7F5] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[#5C474E]">
              {logClearConfirmStep === 1
                ? `سيتم حذف جميع السجلات والإشعارات المسجّلة (${logs.length} سجل) من قاعدة البيانات عبر admin_clear_activity_logs.`
                : 'هل أنت متأكد تماماً من مسح سجل الإشعارات بالكامل نهائياً؟ لا يمكن استرجاع البيانات بعد الحذف.'}
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={logDeleteBusy}
                onClick={() => setLogClearConfirmStep(0)}
                className="min-h-[40px] rounded-xl border border-[#E7DED8] bg-white px-4 text-xs font-bold text-[#3B242B] hover:bg-[#FAF7F5] cursor-pointer"
              >
                إلغاء
              </button>
              {logClearConfirmStep === 1 ? (
                <button
                  type="button"
                  onClick={() => setLogClearConfirmStep(2)}
                  className="min-h-[40px] rounded-xl bg-[#E11D48] px-4 text-xs font-bold text-white hover:bg-[#BE123C] cursor-pointer"
                >
                  متابعة للتأكيد النهائي
                </button>
              ) : (
                <button
                  type="button"
                  disabled={logDeleteBusy}
                  onClick={() => void handleClearAllLogs()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#9F1239] px-4 text-xs font-bold text-white hover:bg-[#881337] disabled:opacity-60 cursor-pointer"
                >
                  {logDeleteBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>نعم، احذف السجل بالكامل</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* In-app confirmation modal: Delete a specific activity log (Item 3) */}
      {logPendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-[#FECDD3] bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display text-base font-extrabold text-[#BE123C]">
                حذف سجل محدد
              </h3>
              <button
                type="button"
                disabled={logDeleteBusy}
                onClick={() => setLogPendingDelete(null)}
                className="rounded-lg p-1 text-[#5C474E] hover:bg-[#FAF7F5] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-xl border border-[#E7DED8] bg-[#FAF7F5] p-3 text-xs space-y-1">
              <p className="font-bold text-[#1F1216]">
                {(logPendingDelete as ActivityLog & { summary?: string | null }).summary ||
                  logPendingDelete.action}
              </p>
              <p className="text-[#5C474E]">
                {logPendingDelete.actor_name || logPendingDelete.actor_type || 'نظام'} ·{' '}
                {new Date(logPendingDelete.created_at).toLocaleString('ar-EG')}
              </p>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={logDeleteBusy}
                onClick={() => setLogPendingDelete(null)}
                className="min-h-[40px] rounded-xl border border-[#E7DED8] bg-white px-4 text-xs font-bold text-[#3B242B] hover:bg-[#FAF7F5] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={logDeleteBusy}
                onClick={() => void handleDeleteSingleLog(logPendingDelete)}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#E11D48] px-4 text-xs font-bold text-white hover:bg-[#BE123C] disabled:opacity-60 cursor-pointer"
              >
                {logDeleteBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>تأكيد حذف السجل</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-app modal: Clear ALL orders (double confirmation) OR delete SPECIFIC order (Item 6) */}
      {ordersDeleteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden rounded-2xl border border-[#FECDD3] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#F0E9E4] bg-[#FFF1F2] px-5 py-3.5">
              <div className="flex items-center gap-2 text-[#BE123C]">
                <Trash2 className="h-4 w-4 shrink-0" />
                <h3 className="font-display text-base font-extrabold">مسح سجل الأوردرات</h3>
              </div>
              <button
                type="button"
                disabled={ordersDeleteBusy}
                onClick={() => {
                  setOrdersDeleteModalOpen(false);
                  setOrdersDeleteMode('menu');
                  setOrderPendingDelete(null);
                }}
                className="rounded-lg p-1 text-[#5C474E] hover:bg-white/70 cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-4 text-xs">
              {ordersDeleteMode === 'menu' && (
                <div className="space-y-3">
                  <p className="text-[#5C474E] leading-relaxed">
                    اختر نوع الحذف المطلوب. <strong>تنبيه:</strong> حذف الطلبات لا يسترجع كميات المخزون تلقائياً.
                  </p>
                  <button
                    type="button"
                    onClick={() => setOrdersDeleteMode('specific')}
                    className="flex w-full items-center justify-between rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] p-3.5 text-right transition hover:border-[#D97706] cursor-pointer"
                  >
                    <div>
                      <p className="font-bold text-[#350D19]">حذف طلب محدد</p>
                      <p className="mt-0.5 text-[11px] text-[#5C474E]">
                        ابحث برقم الطلب أو الفاتورة أو اسم العميل أو الهاتف
                      </p>
                    </div>
                    <Search className="h-4 w-4 shrink-0 text-[#B45309]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrdersDeleteMode('confirm_all_1')}
                    className="flex w-full items-center justify-between rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3.5 text-right transition hover:bg-[#FFE4E6] cursor-pointer"
                  >
                    <div>
                      <p className="font-bold text-[#BE123C]">
                        حذف جميع الأوردرات بالكامل ({orders.length})
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#9F1239]">
                        يتطلب تأكيدين متتاليين — لا يمكن التراجع بعد التنفيذ
                      </p>
                    </div>
                    <AlertCircle className="h-4 w-4 shrink-0 text-[#BE123C]" />
                  </button>
                </div>
              )}

              {(ordersDeleteMode === 'confirm_all_1' || ordersDeleteMode === 'confirm_all_2') && (
                <div className="space-y-4">
                  <p className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3 leading-relaxed text-[#9F1239]">
                    {ordersDeleteMode === 'confirm_all_1'
                      ? `التأكيد الأول: سيتم حذف جميع الطلبات (${orders.length} طلب) مع بنودها نهائياً عبر admin_clear_orders دون تعديل كميات المخزون.`
                      : 'التأكيد الثاني والنهائي: هل أنت متأكد تماماً من مسح سجل الأوردرات بالكامل من قاعدة البيانات؟'}
                  </p>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <button
                      type="button"
                      disabled={ordersDeleteBusy}
                      onClick={() => setOrdersDeleteMode('menu')}
                      className="min-h-[40px] rounded-xl border border-[#E7DED8] bg-white px-4 text-xs font-bold text-[#3B242B] cursor-pointer"
                    >
                      رجوع
                    </button>
                    {ordersDeleteMode === 'confirm_all_1' ? (
                      <button
                        type="button"
                        onClick={() => setOrdersDeleteMode('confirm_all_2')}
                        className="min-h-[40px] rounded-xl bg-[#E11D48] px-4 text-xs font-bold text-white hover:bg-[#BE123C] cursor-pointer"
                      >
                        متابعة للتأكيد الثاني
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={ordersDeleteBusy}
                        onClick={() => void handleClearAllOrders()}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#9F1239] px-4 text-xs font-bold text-white hover:bg-[#881337] disabled:opacity-60 cursor-pointer"
                      >
                        {ordersDeleteBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        <span>نعم، امسح جميع الأوردرات</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {ordersDeleteMode === 'specific' && (
                <div className="space-y-3">
                  {orderPendingDelete ? (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3 space-y-1 text-[#9F1239]">
                        <p className="font-bold">
                          تأكيد حذف الطلب #{orderPendingDelete.order_number || orderPendingDelete.invoice_code || orderPendingDelete.id}
                        </p>
                        <p>
                          العميل: {orderPendingDelete.customer_name} ({orderPendingDelete.customer_phone})
                        </p>
                        <p className="font-mono font-bold">
                          الإجمالي: {formatCurrency(orderPendingDelete.total_amount)}
                        </p>
                        <p className="text-[11px]">
                          ملاحظة: حذف الطلب لا يسترجع كميات المخزون تلقائياً.
                        </p>
                      </div>
                      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                        <button
                          type="button"
                          disabled={ordersDeleteBusy}
                          onClick={() => setOrderPendingDelete(null)}
                          className="min-h-[40px] rounded-xl border border-[#E7DED8] bg-white px-4 text-xs font-bold text-[#3B242B] cursor-pointer"
                        >
                          إلغاء
                        </button>
                        <button
                          type="button"
                          disabled={ordersDeleteBusy}
                          onClick={() => void handleDeleteSingleOrder(orderPendingDelete)}
                          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#E11D48] px-4 text-xs font-bold text-white hover:bg-[#BE123C] disabled:opacity-60 cursor-pointer"
                        >
                          {ordersDeleteBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>تأكيد حذف الطلب</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="relative">
                        <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C737B]" />
                        <input
                          type="search"
                          value={ordersDeleteSearch}
                          onChange={(e) => setOrdersDeleteSearch(e.target.value)}
                          placeholder="ابحث برقم الطلب، الفاتورة، الاسم، أو الهاتف..."
                          className="box-border min-h-[40px] w-full rounded-xl border border-[#D6C7BE] bg-[#FAF7F5] pr-9 pl-3 text-xs text-[#1F1216] focus:border-[#D97706] focus:outline-none"
                        />
                      </div>
                      <div className="max-h-60 divide-y divide-[#F0E9E4] overflow-y-auto rounded-xl border border-[#E7DED8]">
                        {filteredOrdersForDelete.length === 0 ? (
                          <p className="p-5 text-center text-[#6E565E]">لا توجد طلبات مطابقة.</p>
                        ) : (
                          filteredOrdersForDelete.map((ord) => (
                            <div
                              key={`del-ord-${ord.id}`}
                              className="flex items-center justify-between gap-2 p-2.5 hover:bg-[#FAF7F5]"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-bold text-[#1F1216]">
                                  #{ord.order_number || '—'} · {ord.customer_name}
                                </p>
                                <p dir="ltr" className="text-right font-mono text-[10px] text-[#5C474E]">
                                  {ord.invoice_code ? `${ord.invoice_code} · ` : ''}
                                  {ord.customer_phone} · {formatCurrency(ord.total_amount)}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setOrderPendingDelete(ord)}
                                className="shrink-0 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-2.5 py-1.5 text-[11px] font-bold text-[#BE123C] hover:bg-[#FFE4E6] cursor-pointer"
                              >
                                حذف
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setOrdersDeleteMode('menu')}
                        className="min-h-[38px] rounded-xl border border-[#E7DED8] bg-white px-4 text-xs font-bold text-[#3B242B] cursor-pointer"
                      >
                        رجوع
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
