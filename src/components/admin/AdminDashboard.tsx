import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  ProductVariant,
  StaffMember,
  StoreSettings,
} from '../../types';
import { supabase } from '../../lib/supabase';
import {
  extractCategoryImageOverrides,
  extractHeaderBanners,
  extractPromoBannerConfig,
  getCategoryCardImageUrl,
  getPaymentMethodConfig,
  normalizeStoreSettings,
  resolveStoreCategories,
} from '../../lib/brand';
import {
  formatCurrency,
  getProductBeforeDiscountPrice,
  getProductVariants,
  isStoreShippingStopped,
  RESERVED_BEFORE_DISCOUNT_KEY,
  RESERVED_VARIANTS_KEY,
} from '../../lib/pricing';
import { formatCairoDateTime, getPaymentMethodLabel } from '../../lib/whatsapp';
import { broadcastCatalogInvalidation } from '../../lib/realtimeSync';
import { downloadProductsExcelTemplate, parseProductsExcelFile } from '../../lib/excel';
import { ImageUploadField } from './ImageUploadField';
import { FinancialReportsTab } from './FinancialReportsTab';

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
  onRefreshCatalog: () => Promise<void>;
}

type AdminTab =
  | 'orders'
  | 'categories'
  | 'products'
  | 'offers'
  | 'shipping'
  | 'expenses'
  | 'reports'
  | 'staff'
  | 'logs'
  | 'settings';

const PERMISSION_KEYS: { key: PermissionKey; label: string }[] = [
  { key: 'all', label: 'كل الصلاحيات' },
  { key: 'orders', label: 'الطلبات' },
  { key: 'categories', label: 'الأقسام' },
  { key: 'branches', label: 'الفروع' },
  { key: 'products', label: 'المنتجات' },
  { key: 'offers', label: 'العروض' },
  { key: 'shipping', label: 'الشحن والمحافظات' },
  { key: 'expenses', label: 'المصروفات' },
  { key: 'reports', label: 'التقارير المالية' },
  { key: 'staff', label: 'الموظفون' },
  { key: 'logs', label: 'السجلات' },
  { key: 'settings', label: 'الإعدادات' },
];

const EASYKASH_CHANNEL_TOGGLES: { id: string; label: string }[] = [
  { id: 'card', label: 'بطاقة بنكية' },
  { id: 'apple_pay', label: 'Apple Pay' },
  { id: 'meeza', label: 'ميزة' },
  { id: 'mobile_wallets', label: 'محافظ إلكترونية' },
  { id: 'fawry', label: 'فوري' },
  { id: 'aman_cash', label: 'أمان كاش' },
  { id: 'valu_direct', label: 'فاليو' },
  { id: 'souhoola', label: 'سهولة' },
  { id: 'aman_installments', label: 'أمان تقسيط' },
  { id: 'klivvr', label: 'كليفر' },
  { id: 'tru', label: 'ترو' },
  { id: 'contact', label: 'كونتكت' },
  { id: 'nbe_12m', label: 'البنك الأهلي 12 شهر' },
  { id: 'nbe_18m', label: 'البنك الأهلي 18 شهر' },
];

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
    { id: 'shipping', label: 'المحافظات والشحن', icon: <Truck className="h-4 w-4" />, perm: 'shipping' },
    { id: 'expenses', label: 'المصاريف', icon: <Wallet className="h-4 w-4" />, perm: 'expenses' },
    { id: 'reports', label: 'التقارير والأرباح', icon: <BarChart3 className="h-4 w-4" />, perm: 'reports' },
    { id: 'staff', label: 'الموظفين', icon: <Users className="h-4 w-4" />, perm: 'staff' },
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

  const buildSettingsForm = useCallback((src: StoreSettings) => {
    const banners = extractHeaderBanners(src);
    const cod = getPaymentMethodConfig(src, 'cod');
    const vf = getPaymentMethodConfig(src, 'vodafone_cash');
    const ipa = getPaymentMethodConfig(src, 'instapay');
    const ek = getPaymentMethodConfig(src, 'easycash');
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
      // EasyKash
      ek_enabled: Boolean(ek.enabled),
      ek_account_number: ek.account_number || '',
      ek_account_name: ek.account_name || '',
      ek_instructions: ek.instructions || '',
      ek_badge_enabled: Boolean(ek.badge_enabled),
      ek_badge: ek.badge ?? 'بطاقات · محافظ · تقسيط',
      ek_installment_min_amount: Number(ek.installment_min_amount ?? 1000),
      ek_enabled_options: { ...(ek.enabled_options || {}) } as Record<string, boolean>,
    };
  }, []);

  const codCfg = getPaymentMethodConfig(settings, 'cod');
  const vfCfg = getPaymentMethodConfig(settings, 'vodafone_cash');
  const ipaCfg = getPaymentMethodConfig(settings, 'instapay');
  const ekCfg = getPaymentMethodConfig(settings, 'easycash');

  const [settingsForm, setSettingsForm] = useState(() => buildSettingsForm(settings));
  const [savedBaselineJson, setSavedBaselineJson] = useState(() =>
    JSON.stringify(buildSettingsForm(settings))
  );
  const [newAdminPassword, setNewAdminPassword] = useState('');

  const isSettingsDirty =
    JSON.stringify(settingsForm) !== savedBaselineJson || Boolean(newAdminPassword.trim());

  // Re-sync settings form from latest Supabase settings when there are no unsaved edits
  useEffect(() => {
    const incoming = buildSettingsForm(settings);
    const incomingJson = JSON.stringify(incoming);
    if (incomingJson !== savedBaselineJson && JSON.stringify(settingsForm) === savedBaselineJson) {
      setSettingsForm(incoming);
      setSavedBaselineJson(incomingJson);
    }
  }, [settings, buildSettingsForm, savedBaselineJson, settingsForm]);

  // Shipping controls
  const [shippingThresholdDraft, setShippingThresholdDraft] = useState(
    String(settings.free_shipping_threshold || 15000)
  );
  const [freeShippingEnabledDraft, setFreeShippingEnabledDraft] = useState(
    Boolean(settings.free_shipping_enabled)
  );
  const [newGovName, setNewGovName] = useState('');
  const [newGovFee, setNewGovFee] = useState('60');
  const [allGovernorates, setAllGovernorates] = useState<Governorate[]>(governorates);

  useEffect(() => {
    setAllGovernorates(governorates);
  }, [governorates]);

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

  // Quick Product Editor state
  const [prodDraft, setProdDraft] = useState({
    id: '',
    product_code: '',
    name: '',
    category_id: categories[0]?.id || '',
    branch_id: '',
    sale_price: '',
    before_discount_price: '',
    cost_price: '',
    stock_quantity: '10',
    warranty: 'ضمان عامين',
    description: '',
    img1: '',
    img2: '',
    img3: '',
    img4: '',
    specsText: '',
    is_featured: false,
    is_active: true,
    variants: [] as ProductVariant[],
  });

  // Quick Category & Branch drafts
  const [catName, setCatName] = useState('');
  const [catAccent, setCatAccent] = useState('#2563EB');
  const [catHero, setCatHero] = useState(true);
  const [branchName, setBranchName] = useState('');
  const [branchCatId, setBranchCatId] = useState(categories[0]?.id || '');

  // Quick Offer draft
  const [offerDraft, setOfferDraft] = useState({
    title: '',
    description: '',
    discount_type: 'percentage' as 'percentage' | 'fixed_price',
    discount_value: '10',
    target_type: 'all' as 'all' | 'category' | 'branch' | 'products',
    target_ids: '',
    ends_at: '',
  });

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

  useEffect(() => {
    const synced = extractPromoBannerConfig(settings);
    setPromoBannerDraft({
      ...synced,
      ends_at_local: synced.ends_at && !Number.isNaN(Date.parse(synced.ends_at))
        ? new Date(Date.parse(synced.ends_at) - new Date().getTimezoneOffset() * 60000)
            .toISOString()
            .slice(0, 16)
        : '',
    });
  }, [settings]);

  // Quick Expense draft
  const [expDraft, setExpDraft] = useState({
    title: '',
    category: 'عام',
    amount: '',
    expense_date: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  // Quick Staff draft
  const [staffDraft, setStaffDraft] = useState({
    full_name: '',
    phone: '',
    password: '',
    pin: '',
    permissions: ['orders'] as PermissionKey[],
  });

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  };

  const loadAdminTables = useCallback(async () => {
    const [ordRes, expRes, logRes, stfRes, govRes] = await Promise.all([
      can('orders') || can('reports')
        ? supabase.from('orders').select('*').order('created_at', { ascending: false }).limit(200)
        : Promise.resolve({ data: [] }),
      can('expenses') || can('reports')
        ? supabase.from('expenses').select('*').order('expense_date', { ascending: false }).limit(200)
        : Promise.resolve({ data: [] }),
      can('logs')
        ? supabase.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(150)
        : Promise.resolve({ data: [] }),
      can('staff')
        ? supabase
            .from('staff_accounts')
            .select('id, full_name, phone, role, permissions, is_active, created_at, last_login_at')
        : Promise.resolve({ data: [] }),
      can('shipping')
        ? supabase.from('governorates').select('*').order('sort_order', { ascending: true })
        : Promise.resolve({ data: [] }),
    ]);

    const loadedOrders = (ordRes.data || []) as Order[];
    if (loadedOrders.length > 0 && (can('orders') || can('reports'))) {
      const orderIds = loadedOrders.map((o) => o.id).filter(Boolean);
      const { data: itemsData } = await supabase
        .from('order_items')
        .select('*')
        .in('order_id', orderIds);
      if (Array.isArray(itemsData)) {
        const grouped: Record<string, OrderItem[]> = {};
        for (const row of itemsData as OrderItem[]) {
          const oid = String(row.order_id || '');
          if (!oid) continue;
          if (!grouped[oid]) grouped[oid] = [];
          grouped[oid].push(row);
        }
        for (const ord of loadedOrders) {
          if (grouped[ord.id]?.length) {
            ord.items = grouped[ord.id];
          }
        }
      }
    }

    setOrders(loadedOrders);
    setExpenses((expRes.data || []) as Expense[]);
    setLogs((logRes.data || []) as ActivityLog[]);
    setStaffList((stfRes.data || []) as StaffMember[]);
    if ((govRes.data || []).length > 0) {
      setAllGovernorates(govRes.data as Governorate[]);
    }
  }, [can]);

  useEffect(() => {
    void loadAdminTables();
  }, [loadAdminTables]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setSaveStatus(null);
    try {
      const existingPm = (settings.payment_methods || {}) as Record<string, Record<string, unknown>>;
      const updatedPaymentMethods = {
        ...existingPm,
        __header_banners__: {
          slot_1: settingsForm.header_slot_1.trim(),
          slot_2: settingsForm.header_slot_2.trim(),
          slot_3: settingsForm.header_slot_3.trim(),
          __initialized_empty__: true,
        },
        __category_images__: categoryImages,
        cod: {
          ...codCfg,
          enabled: settingsForm.cod_enabled,
          instructions: settingsForm.cod_instructions,
          badge_enabled: settingsForm.cod_badge_enabled,
          badge: settingsForm.cod_badge,
        },
        vodafone_cash: {
          ...vfCfg,
          enabled: settingsForm.vf_enabled,
          account_number: settingsForm.vf_account_number,
          account_name: settingsForm.vf_account_name,
          instructions: settingsForm.vf_instructions,
          badge_enabled: settingsForm.vf_badge_enabled,
          badge: settingsForm.vf_badge,
        },
        instapay: {
          ...ipaCfg,
          enabled: settingsForm.ipa_enabled,
          account_number: settingsForm.ipa_account_number,
          account_name: settingsForm.ipa_account_name,
          instructions: settingsForm.ipa_instructions,
          badge_enabled: settingsForm.ipa_badge_enabled,
          badge: settingsForm.ipa_badge,
        },
        easycash: {
          ...ekCfg,
          enabled: settingsForm.ek_enabled,
          account_number: settingsForm.ek_account_number,
          account_name: settingsForm.ek_account_name,
          instructions: settingsForm.ek_instructions,
          badge_enabled: settingsForm.ek_badge_enabled,
          badge: settingsForm.ek_badge,
          installment_min_amount: Number(settingsForm.ek_installment_min_amount) || 0,
          enabled_options: settingsForm.ek_enabled_options,
        },
      };

      const { data: savedRow, error } = await supabase
        .from('store_settings')
        .update({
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
        })
        .eq('id', 1)
        .select('*')
        .single();

      if (error) throw error;
      if (!savedRow) {
        throw new Error('لم يتم تأكيد الحفظ من قاعدة البيانات');
      }

      if (newAdminPassword.trim()) {
        await supabase.rpc('admin_change_password', {
          p_token: session.token,
          p_new_password: newAdminPassword.trim(),
        });
        setNewAdminPassword('');
      }

      // Re-sync local state directly from the persisted Supabase row
      const normalizedSaved = normalizeStoreSettings(savedRow as Partial<StoreSettings>);
      const nextForm = buildSettingsForm(normalizedSaved);
      setSettingsForm(nextForm);
      setSavedBaselineJson(JSON.stringify(nextForm));

      broadcastCatalogInvalidation();
      await onRefreshCatalog();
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
      const nextEnabled = stopShipping ? true : freeShippingEnabledDraft;
      const nextThreshold = stopShipping
        ? 0
        : Math.max(1, Number(shippingThresholdDraft) || 15000);

      const { error } = await supabase
        .from('store_settings')
        .update({
          free_shipping_enabled: nextEnabled,
          free_shipping_threshold: nextThreshold,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);

      if (error) throw error;

      setFreeShippingEnabledDraft(nextEnabled);
      setShippingThresholdDraft(String(nextThreshold));
      setSettingsForm((prev) => ({
        ...prev,
        free_shipping_enabled: nextEnabled,
        free_shipping_threshold: nextThreshold,
      }));
      broadcastCatalogInvalidation();
      await onRefreshCatalog();
      notify(stopShipping ? 'تم إيقاف الشحن على مستوى المتجر فوراً.' : 'تم تفعيل الشحن على مستوى المتجر.');
    } catch (err) {
      notify(`تعذر تحديث حالة الشحن: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveShippingThreshold = async () => {
    setBusy(true);
    try {
      const thresholdVal = Math.max(0, Number(shippingThresholdDraft) || 0);
      const { error } = await supabase
        .from('store_settings')
        .update({
          free_shipping_enabled: freeShippingEnabledDraft,
          free_shipping_threshold: thresholdVal,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);
      if (error) throw error;
      setSettingsForm((prev) => ({
        ...prev,
        free_shipping_enabled: freeShippingEnabledDraft,
        free_shipping_threshold: thresholdVal,
      }));
      broadcastCatalogInvalidation();
      await onRefreshCatalog();
      notify('تم حفظ إعدادات الشحن المجاني.');
    } catch (err) {
      notify(`تعذر الحفظ: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCategoryImage = async (catId: string, url: string) => {
    const cleanUrl = url.trim();
    if (cleanUrl.startsWith('data:') || cleanUrl.startsWith('blob:')) {
      notify('لا يُسمح بحفظ صور base64 أو blob في قاعدة البيانات، استخدم رفع ImgBB فقط.');
      return;
    }
    const nextMap = { ...categoryImages };
    if (cleanUrl) nextMap[catId] = cleanUrl;
    else delete nextMap[catId];
    setCategoryImages(nextMap);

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
      notify(`تعذر حفظ صورة القسم: ${error.message}`);
      return;
    }
    broadcastCatalogInvalidation();
    await onRefreshCatalog();
    notify('تم تحديث صورة القسم بنجاح.');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodDraft.name.trim()) return;
    setBusy(true);
    try {
      const specsObj: Record<string, string> = {};
      prodDraft.specsText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .forEach((line) => {
          const [k, ...rest] = line.split(':');
          if (k && rest.length > 0) specsObj[k.trim()] = rest.join(':').trim();
        });
      if (prodDraft.before_discount_price && Number(prodDraft.before_discount_price) > 0) {
        specsObj[RESERVED_BEFORE_DISCOUNT_KEY] = String(Number(prodDraft.before_discount_price));
      }
      if (prodDraft.variants.length > 0) {
        specsObj[RESERVED_VARIANTS_KEY] = JSON.stringify(prodDraft.variants);
      }

      const images = [prodDraft.img1, prodDraft.img2, prodDraft.img3, prodDraft.img4]
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith('data:') && !s.startsWith('blob:'));

      const payload = {
        product_code: prodDraft.product_code.trim() || null,
        name: prodDraft.name.trim(),
        category_id: prodDraft.category_id || null,
        branch_id: prodDraft.branch_id || null,
        sale_price: Number(prodDraft.sale_price) || 0,
        stock_quantity: Math.max(0, Math.round(Number(prodDraft.stock_quantity) || 0)),
        warranty: prodDraft.warranty.trim() || null,
        description: prodDraft.description.trim() || null,
        images,
        extra_specs: specsObj,
        is_featured: prodDraft.is_featured,
        is_active: prodDraft.is_active,
        updated_at: new Date().toISOString(),
      };

      let savedId = prodDraft.id;
      if (prodDraft.id) {
        const { error } = await supabase.from('products').update(payload).eq('id', prodDraft.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from('products').insert(payload).select('id').single();
        if (error) throw error;
        savedId = data?.id || '';
      }

      if (savedId && prodDraft.cost_price !== '') {
        await supabase.from('product_costs').upsert({
          product_id: savedId,
          cost_price: Number(prodDraft.cost_price) || 0,
          updated_at: new Date().toISOString(),
        });
      }

      setProdDraft({
        id: '',
        product_code: '',
        name: '',
        category_id: categories[0]?.id || '',
        branch_id: '',
        sale_price: '',
        before_discount_price: '',
        cost_price: '',
        stock_quantity: '10',
        warranty: 'ضمان عامين',
        description: '',
        img1: '',
        img2: '',
        img3: '',
        img4: '',
        specsText: '',
        is_featured: false,
        is_active: true,
        variants: [],
      });
      broadcastCatalogInvalidation();
      await onRefreshCatalog();
      notify('تم حفظ المنتج بنجاح.');
    } catch (err) {
      notify(`تعذر حفظ المنتج: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleExcelSync = async (download: boolean) => {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/catalog-excel', {
        method: download ? 'GET' : 'POST',
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'تعذر تنفيذ مزامنة Excel');
      }
      if (download) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'products-master.xlsx';
        a.click();
        URL.revokeObjectURL(url);
        notify('تم تحميل النسخة الاحتياطية Excel.');
      } else {
        notify('تم تحديث نسخة Excel الاحتياطية في التخزين الخاص.');
      }
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleExcelImport = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const rows = await parseProductsExcelFile(file);
      const { error } = await supabase.rpc('admin_bulk_import_excel', {
        p_token: session.token,
        p_rows: rows,
      });
      if (error) throw error;
      broadcastCatalogInvalidation();
      await onRefreshCatalog();
      notify(`تم استيراد ${rows.length} منتج من ملف Excel بنجاح.`);
    } catch (err) {
      notify(`فشل الاستيراد: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleOrderStatus = async (orderId: string, nextStatus: OrderStatus) => {
    setBusy(true);
    try {
      const { error } = await supabase.rpc('admin_update_order_status', {
        p_token: session.token,
        p_order_id: orderId,
        p_status: nextStatus,
      });
      if (error) {
        const { error: fbErr } = await supabase
          .from('orders')
          .update({ status: nextStatus, updated_at: new Date().toISOString() })
          .eq('id', orderId);
        if (fbErr) throw fbErr;
      }
      await loadAdminTables();
      notify(
        nextStatus === 'cancelled'
          ? 'تم إلغاء الطلب واستعادة الكميات للمخزون.'
          : ['preparing', 'shipped', 'delivered'].includes(nextStatus)
          ? 'تم تحديث حالة الطلب وخصم الكميات من المخزون.'
          : 'تم تحديث حالة الطلب.'
      );
    } catch (err) {
      notify(`تعذر التحديث: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    const slug = catName
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^\u0600-\u06FFa-z0-9-]/g, '');
    const { error } = await supabase.from('categories').insert({
      name: catName.trim(),
      slug: slug || `cat-${Date.now()}`,
      accent_color: catAccent,
      show_in_hero: catHero,
      sort_order: categories.length + 1,
      is_active: true,
    });
    if (error) return notify(error.message);
    setCatName('');
    broadcastCatalogInvalidation();
    await onRefreshCatalog();
    notify('تم إضافة القسم.');
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchName.trim()) return;
    const { error } = await supabase.from('branches').insert({
      name: branchName.trim(),
      category_id: branchCatId || null,
      sort_order: branches.length + 1,
      is_active: true,
    });
    if (error) return notify(error.message);
    setBranchName('');
    broadcastCatalogInvalidation();
    await onRefreshCatalog();
    notify('تم إضافة الفرع.');
  };

  const handleAddOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerDraft.title.trim()) return;
    const targetIds = offerDraft.target_ids
      .split(/[\n,]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const { error } = await supabase.from('offers').insert({
      title: offerDraft.title.trim(),
      description: offerDraft.description.trim() || null,
      discount_type: offerDraft.discount_type,
      discount_value: Number(offerDraft.discount_value) || 0,
      target_type: offerDraft.target_type,
      target_ids: targetIds,
      ends_at: offerDraft.ends_at ? new Date(offerDraft.ends_at).toISOString() : null,
      is_active: true,
    });
    if (error) return notify(error.message);
    setOfferDraft({
      title: '',
      description: '',
      discount_type: 'percentage',
      discount_value: '10',
      target_type: 'all',
      target_ids: '',
      ends_at: '',
    });
    broadcastCatalogInvalidation();
    await onRefreshCatalog();
    notify('تم إضافة العرض.');
  };

  const handleSavePromoBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    setPromoBannerSaving(true);
    try {
      const existingPm = (settings.payment_methods || {}) as Record<string, unknown>;
      const endsAtIso = promoBannerDraft.ends_at_local
        ? new Date(promoBannerDraft.ends_at_local).toISOString()
        : '';
      const { error } = await supabase
        .from('store_settings')
        .update({
          payment_methods: {
            ...existingPm,
            __promo_banner__: {
              enabled: promoBannerDraft.enabled,
              title: promoBannerDraft.title.trim(),
              subtitle: promoBannerDraft.subtitle.trim(),
              cta_label: promoBannerDraft.cta_label.trim() || 'تسوّق العروض',
              ends_at: endsAtIso,
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);
      if (error) {
        notify(`تعذر حفظ بانر العد التنازلي: ${error.message}`);
        return;
      }
      broadcastCatalogInvalidation();
      await onRefreshCatalog();
      notify('تم حفظ إعدادات بانر العد التنازلي بنجاح.');
    } finally {
      setPromoBannerSaving(false);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expDraft.title.trim()) return;
    const { error } = await supabase.from('expenses').insert({
      title: expDraft.title.trim(),
      category: expDraft.category,
      amount: Number(expDraft.amount) || 0,
      expense_date: expDraft.expense_date,
      notes: expDraft.notes.trim() || null,
    });
    if (error) return notify(error.message);
    setExpDraft({
      title: '',
      category: 'عام',
      amount: '',
      expense_date: new Date().toISOString().slice(0, 10),
      notes: '',
    });
    await loadAdminTables();
    notify('تم تسجيل المصروف.');
  };

  const handleAddGov = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGovName.trim()) return;
    const { error } = await supabase.from('governorates').insert({
      name: newGovName.trim(),
      shipping_fee: Math.max(0, Number(newGovFee) || 0),
      is_active: true,
      sort_order: allGovernorates.length + 1,
    });
    if (error) return notify(error.message);
    setNewGovName('');
    broadcastCatalogInvalidation();
    await onRefreshCatalog();
    await loadAdminTables();
    notify('تم إضافة المحافظة بنجاح.');
  };

  const handleUpdateGovFee = async (gov: Governorate, fee: number) => {
    const { error } = await supabase
      .from('governorates')
      .update({ shipping_fee: Math.max(0, fee) })
      .eq('id', gov.id);
    if (error) return notify(error.message);
    broadcastCatalogInvalidation();
    await onRefreshCatalog();
    await loadAdminTables();
    notify(`تم تحديث شحن ${gov.name}.`);
  };

  const handleToggleGovActive = async (gov: Governorate) => {
    const { error } = await supabase
      .from('governorates')
      .update({ is_active: !gov.is_active })
      .eq('id', gov.id);
    if (error) return notify(error.message);
    broadcastCatalogInvalidation();
    await onRefreshCatalog();
    await loadAdminTables();
  };

  const handleDeleteGov = async (gov: Governorate) => {
    const { error } = await supabase.from('governorates').delete().eq('id', gov.id);
    if (error) return notify(error.message);
    broadcastCatalogInvalidation();
    await onRefreshCatalog();
    await loadAdminTables();
    notify(`تم حذف ${gov.name}.`);
  };

  const handleMarkAllLogsRead = async () => {
    await supabase.from('activity_logs').update({ is_read: true }).eq('is_read', false);
    await loadAdminTables();
    notify('تم تحديد جميع السجلات كمقروءة.');
  };

  const shippingStopped = isStoreShippingStopped(settings);
  const unreadLogsCount = logs.filter((lg) => !lg.is_read).length;
  const newOrdersCount = orders.filter((o) => o.status === 'new').length;

  return (
    <div className="fixed inset-0 z-[55] flex flex-col bg-[#F4F6FA] text-[#0F172A]">
      {/* Clean Top Bar (no horizontal tab strip) */}
      <div className="no-print flex items-center justify-between gap-3 border-b border-[#CBD5E1] bg-white px-4 py-3 shadow-xs sm:px-6 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="فتح قائمة الإدارة"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#CBD5E1] bg-[#F4F6FA] text-[#1E3A8A] hover:border-[#0284C7] lg:hidden cursor-pointer"
          >
            <Menu className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate font-display text-base font-extrabold text-[#1E3A8A] sm:text-lg">
              لوحة إدارة {normalizeStoreSettings(settings).store_name}
            </h1>
            <p className="truncate text-[11px] text-slate-600">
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
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#CBD5E1] bg-[#F4F6FA] text-[#1E3A8A] transition hover:border-[#0284C7] cursor-pointer"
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
            onClick={() => {
              void onRefreshCatalog();
              void loadAdminTables();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-[#F4F6FA] px-3 py-2 text-xs font-bold text-[#1E3A8A] cursor-pointer hover:border-[#0284C7]"
            title="تحديث البيانات"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden md:inline">تحديث</span>
          </button>
          <button
            type="button"
            onClick={() => {
              clearAdminHash();
              onClose();
            }}
            aria-label="العودة للمتجر"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-[#1E3A8A] to-[#1D4ED8] px-3.5 py-2 text-xs font-bold text-white shadow-xs cursor-pointer hover:brightness-110"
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
        <div className="no-print fixed left-4 top-20 z-[80] rounded-xl border border-white/20 bg-[#1E3A8A] px-4 py-2.5 text-xs font-bold text-white shadow-xl">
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
            className="no-print fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px] lg:hidden"
          />
        )}

        {/* Vertical Right Sidebar (RTL) */}
        <aside
          aria-label="أقسام لوحة الإدارة"
          className={`no-print fixed inset-y-0 right-0 z-50 flex w-64 flex-col border-l border-[#CBD5E1] bg-white shadow-xl transition-transform duration-200 lg:static lg:z-auto lg:w-64 lg:shrink-0 lg:translate-x-0 lg:shadow-none ${
            sidebarOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <div className="flex items-center justify-between border-b border-[#CBD5E1] px-4 py-3 lg:hidden">
            <span className="font-display text-sm font-extrabold text-[#1E3A8A]">أقسام الإدارة</span>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="إغلاق القائمة"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-[#F4F6FA] cursor-pointer"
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
                      ? 'bg-gradient-to-l from-[#1E3A8A] to-[#1D4ED8] text-white shadow-sm'
                      : 'text-[#1E293B] hover:bg-[#F4F6FA] hover:text-[#1E3A8A]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className={active ? 'text-[#38BDF8]' : 'text-[#0284C7]'}>{t.icon}</span>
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
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="mx-auto max-w-6xl">
            {/* ITEM 7: ORDERS CARDS */}
            {activeTab === 'orders' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-extrabold text-[#1E293B]">
                  الأوردرات ({orders.length})
                </h2>
                <p className="text-xs text-slate-500">
                  التحويل إلى «قيد التجهيز / تم الشحن / تم التسليم» يخصم المخزون تلقائياً، و«ملغي» يسترجع الكميات.
                </p>
              </div>

              {orders.length === 0 ? (
                <div className="rounded-2xl border border-[#E2E8F0] bg-white p-10 text-center text-sm text-slate-500">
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
                        ? 'bg-[#2563EB] text-white'
                        : ord.payment_status === 'failed'
                        ? 'bg-[#E11D48] text-white'
                        : ord.payment_status === 'pending'
                        ? 'bg-[#F59E0B] text-white'
                        : 'bg-[#F0F9FF] text-[#1D4ED8] border border-[#DBEAFE]';

                    return (
                      <article
                        key={ord.id}
                        className="overflow-hidden rounded-2xl border border-[#DBEAFE] bg-white shadow-xs"
                      >
                        {/* Card Header */}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] bg-[#F0F9FF] px-4 py-3">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-mono text-base font-extrabold text-[#1D4ED8] tabular-nums">
                              #{ord.order_number || '—'}
                            </span>
                            {ord.invoice_code && (
                              <span dir="ltr" className="rounded-lg border border-[#DBEAFE] bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-[#1E293B]">
                                {ord.invoice_code}
                              </span>
                            )}
                            <span className="text-[11px] text-slate-500">
                              {formatCairoDateTime(ord.created_at)}
                            </span>
                            <span className={`rounded-lg px-2.5 py-0.5 text-[11px] font-bold ${statusBadgeTone}`}>
                              {paymentLabel}
                              {ord.payment_status ? ` · ${ord.payment_status}` : ''}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <label className="text-[11px] font-bold text-slate-600">
                              حالة الطلب:
                            </label>
                            <select
                              value={ord.status}
                              onChange={(e) =>
                                void handleOrderStatus(ord.id, e.target.value as OrderStatus)
                              }
                              className="rounded-xl border border-[#DBEAFE] bg-white px-3 py-1.5 text-xs font-bold text-[#1D4ED8] focus:border-[#2563EB] focus:outline-none cursor-pointer"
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
                          className={`flex items-center gap-2 border-b border-[#E2E8F0] px-4 py-1.5 text-[11px] font-semibold ${
                            ord.status === 'cancelled'
                              ? 'bg-[#FFF1F2] text-[#E11D48]'
                              : ord.stock_deducted || ['preparing', 'shipped', 'delivered'].includes(ord.status)
                              ? 'bg-[#F0F9FF] text-[#0369A1]'
                              : 'bg-slate-50 text-slate-600'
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
                        <div className="grid gap-3 border-b border-[#E2E8F0] bg-white px-4 py-3 text-xs sm:grid-cols-3">
                          <div>
                            <p className="font-bold text-slate-400">العميل</p>
                            <p className="mt-0.5 text-sm font-bold text-[#1E293B]">{ord.customer_name}</p>
                            <p dir="ltr" className="font-mono text-xs text-[#1D4ED8] text-right">
                              {ord.customer_phone}
                            </p>
                            {ord.customer_phone_2 && (
                              <p dir="ltr" className="font-mono text-[11px] text-slate-500 text-right">
                                {ord.customer_phone_2}
                              </p>
                            )}
                          </div>
                          <div>
                            <p className="font-bold text-slate-400">العنوان والمحافظة</p>
                            <p className="mt-0.5 font-semibold text-[#1E293B]">
                              {ord.governorate_name || '—'}
                            </p>
                            <p className="mt-0.5 text-slate-600">{ord.address || '—'}</p>
                          </div>
                          <div>
                            <p className="font-bold text-slate-400">ملاحظات / مرجع الدفع</p>
                            <p className="mt-0.5 text-slate-600">{ord.notes || 'لا توجد ملاحظات'}</p>
                            {ord.payment_reference && (
                              <p dir="ltr" className="mt-1 font-mono text-[11px] font-semibold text-[#06B6D4] text-right">
                                Ref: {ord.payment_reference}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Items Table */}
                        <div className="overflow-x-auto px-4 py-3">
                          <table className="w-full min-w-[560px] text-right text-xs">
                            <thead>
                              <tr className="border-b border-[#E2E8F0] text-slate-500">
                                <th className="py-2 font-bold">الكود</th>
                                <th className="py-2 font-bold">المنتج</th>
                                <th className="py-2 text-center font-bold">الكمية</th>
                                <th className="py-2 text-left font-bold">سعر الوحدة</th>
                                <th className="py-2 text-left font-bold">الإجمالي</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#F1F5F9]">
                              {itemsList.length > 0 ? (
                                itemsList.map((item, idx) => (
                                  <tr key={item.id || `${ord.id}-item-${idx}`}>
                                    <td className="py-2 font-mono text-[11px] text-slate-500">
                                      {item.product_code || '—'}
                                    </td>
                                    <td className="py-2 font-semibold text-[#1E293B]">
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
                                    <td className="py-2 text-left font-mono font-bold text-[#1D4ED8] tabular-nums">
                                      {formatCurrency(item.line_total || item.unit_price * item.quantity)}
                                    </td>
                                  </tr>
                                ))
                              ) : (
                                <tr>
                                  <td colSpan={5} className="py-3 text-center text-slate-400">
                                    تفاصيل الأصناف غير محمّلة لهذا الطلب
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>

                          {/* Totals */}
                          <div className="mt-3 flex flex-wrap items-center justify-end gap-6 border-t border-[#E2E8F0] pt-3 text-xs">
                            <span className="text-slate-600">
                              المجموع الفرعي:{' '}
                              <strong className="font-mono text-[#1E293B] tabular-nums">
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
                            <span className="text-slate-600">
                              الشحن:{' '}
                              <strong className="font-mono text-[#1E293B] tabular-nums">
                                {ord.shipping_fee > 0 ? formatCurrency(ord.shipping_fee) : 'مجاني'}
                              </strong>
                            </span>
                            <span className="text-sm font-extrabold text-[#1D4ED8]">
                              الإجمالي:{' '}
                              <span className="font-mono tabular-nums">
                                {formatCurrency(ord.total_amount)}
                              </span>
                            </span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* CATEGORIES & BRANCHES (including Category Card Images for رف الجهاز التفاعلي) */}
          {activeTab === 'categories' && (
            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-4 rounded-2xl border border-[#E2E8F0] bg-white p-5">
                <h2 className="font-display text-base font-extrabold text-[#1D4ED8]">
                  الأقسام والفروع والهيرو — صور رف الجهاز التفاعلي ({shelfCategories.length})
                </h2>
                <form onSubmit={handleAddCategory} className="space-y-2">
                  <input
                    required
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="اسم القسم الجديد"
                    className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs">
                      <input type="color" value={catAccent} onChange={(e) => setCatAccent(e.target.value)} />
                      <span>لون مميز</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={catHero}
                        onChange={(e) => setCatHero(e.target.checked)}
                        className="accent-[#2563EB]"
                      />
                      <span>عرض بالواجهة</span>
                    </label>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>إضافة</span>
                    </button>
                  </div>
                </form>
                <div className="space-y-3 pt-2">
                  {shelfCategories.map((c) => {
                    const isPersisted = categories.some((dbCat) => dbCat.id === c.id);
                    return (
                      <div key={c.id} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2">
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-bold text-[#1E293B]">{c.name}</span>
                          {isPersisted && (
                            <button
                              type="button"
                              onClick={async () => {
                                await supabase.from('categories').delete().eq('id', c.id);
                                broadcastCatalogInvalidation();
                                await onRefreshCatalog();
                              }}
                              className="rounded p-1 text-red-600 hover:bg-red-50 cursor-pointer"
                              aria-label="حذف القسم"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                        <ImageUploadField
                          label={`صورة بطاقة "${c.name}"`}
                          value={getCategoryCardImageUrl(c, categoryImages)}
                          sessionToken={session.token}
                          onChange={(url) => void handleSaveCategoryImage(c.id, url)}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-4 rounded-2xl border border-[#E2E8F0] bg-white p-5">
                <h2 className="font-display text-base font-extrabold text-[#1D4ED8]">
                  الفروع ({branches.length})
                </h2>
                <form onSubmit={handleAddBranch} className="space-y-2">
                  <input
                    required
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="اسم الفرع الجديد"
                    className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm"
                  />
                  <div className="flex items-center gap-2">
                    <select
                      value={branchCatId}
                      onChange={(e) => setBranchCatId(e.target.value)}
                      className="flex-1 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs"
                    >
                      <option value="">بدون قسم محدد</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>إضافة</span>
                    </button>
                  </div>
                </form>
                <div className="divide-y divide-[#F1F5F9]">
                  {branches.map((b) => (
                    <div key={b.id} className="flex items-center justify-between py-2.5 text-sm">
                      <span>{b.name}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await supabase.from('branches').delete().eq('id', b.id);
                          broadcastCatalogInvalidation();
                          await onRefreshCatalog();
                        }}
                        className="rounded p-1 text-red-600 hover:bg-red-50 cursor-pointer"
                        aria-label="حذف الفرع"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* PRODUCTS */}
          {activeTab === 'products' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-lg font-extrabold text-[#1E293B]">
                  المنتجات ({products.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadProductsExcelTemplate(products)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DBEAFE] bg-white px-3 py-2 text-xs font-semibold text-[#1D4ED8] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>قالب Excel</span>
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DBEAFE] bg-white px-3 py-2 text-xs font-semibold text-[#1D4ED8]">
                    <Upload className="h-3.5 w-3.5" />
                    <span>استيراد Excel</span>
                    <input
                      type="file"
                      accept=".xlsx,.xls"
                      className="hidden"
                      onChange={(e) => void handleExcelImport(e.target.files?.[0])}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleExcelSync(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>تصدير/مزامنة السحابة</span>
                  </button>
                </div>
              </div>

              <form onSubmit={handleSaveProduct} className="space-y-4 rounded-2xl border border-[#E2E8F0] bg-white p-5">
                <h3 className="font-display text-sm font-bold text-[#1D4ED8]">
                  {prodDraft.id ? 'تعديل منتج' : 'إضافة منتج جديد'}
                </h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <input
                    required
                    value={prodDraft.name}
                    onChange={(e) => setProdDraft({ ...prodDraft, name: e.target.value })}
                    placeholder="اسم المنتج *"
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm"
                  />
                  <input
                    value={prodDraft.product_code}
                    onChange={(e) => setProdDraft({ ...prodDraft, product_code: e.target.value })}
                    placeholder="كود المنتج (مثال: ASG-101)"
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm font-mono"
                  />
                  <select
                    value={prodDraft.category_id}
                    onChange={(e) => setProdDraft({ ...prodDraft, category_id: e.target.value })}
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm"
                  >
                    <option value="">اختر القسم</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    type="number"
                    value={prodDraft.sale_price}
                    onChange={(e) => setProdDraft({ ...prodDraft, sale_price: e.target.value })}
                    placeholder="سعر البيع (ج.م) *"
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm font-mono"
                  />
                  <input
                    type="number"
                    value={prodDraft.before_discount_price}
                    onChange={(e) =>
                      setProdDraft({ ...prodDraft, before_discount_price: e.target.value })
                    }
                    placeholder="السعر قبل الخصم (اختياري)"
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm font-mono"
                  />
                  <input
                    type="number"
                    value={prodDraft.cost_price}
                    onChange={(e) => setProdDraft({ ...prodDraft, cost_price: e.target.value })}
                    placeholder="سعر التكلفة (خاص بالتقارير)"
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm font-mono"
                  />
                  <input
                    type="number"
                    value={prodDraft.stock_quantity}
                    onChange={(e) => setProdDraft({ ...prodDraft, stock_quantity: e.target.value })}
                    placeholder="المخزون"
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm font-mono"
                  />
                  <input
                    value={prodDraft.warranty}
                    onChange={(e) => setProdDraft({ ...prodDraft, warranty: e.target.value })}
                    placeholder="الضمان"
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm"
                  />
                  <div className="flex items-center gap-4 px-2 text-xs font-semibold">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={prodDraft.is_featured}
                        onChange={(e) => setProdDraft({ ...prodDraft, is_featured: e.target.checked })}
                        className="accent-[#2563EB]"
                      />
                      <span>مميز</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={prodDraft.is_active}
                        onChange={(e) => setProdDraft({ ...prodDraft, is_active: e.target.checked })}
                        className="accent-[#2563EB]"
                      />
                      <span>نشط</span>
                    </label>
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={prodDraft.description}
                  onChange={(e) => setProdDraft({ ...prodDraft, description: e.target.value })}
                  placeholder="وصف المنتج"
                  className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm"
                />
                <textarea
                  rows={2}
                  value={prodDraft.specsText}
                  onChange={(e) => setProdDraft({ ...prodDraft, specsText: e.target.value })}
                  placeholder={'المواصفات (سطر لكل مواصفة: المفتاح: القيمة)'}
                  className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs"
                />

                <div className="grid gap-3 sm:grid-cols-2">
                  <ImageUploadField label="صورة 1 (الرئيسية)" value={prodDraft.img1} sessionToken={session.token} onChange={(url) => setProdDraft({ ...prodDraft, img1: url })} />
                  <ImageUploadField label="صورة 2" value={prodDraft.img2} sessionToken={session.token} onChange={(url) => setProdDraft({ ...prodDraft, img2: url })} />
                  <ImageUploadField label="صورة 3" value={prodDraft.img3} sessionToken={session.token} onChange={(url) => setProdDraft({ ...prodDraft, img3: url })} />
                  <ImageUploadField label="صورة 4" value={prodDraft.img4} sessionToken={session.token} onChange={(url) => setProdDraft({ ...prodDraft, img4: url })} />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-5 py-2.5 text-sm font-bold text-white cursor-pointer"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    <span>{prodDraft.id ? 'حفظ التعديلات' : 'إضافة المنتج'}</span>
                  </button>
                  {prodDraft.id && (
                    <button
                      type="button"
                      onClick={() => setProdDraft({ ...prodDraft, id: '', name: '' })}
                      className="rounded-xl border border-[#E2E8F0] px-4 py-2.5 text-xs font-semibold cursor-pointer"
                    >
                      إلغاء
                    </button>
                  )}
                </div>
              </form>

              <div className="overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white">
                <table className="w-full min-w-[640px] text-right text-xs">
                  <thead className="border-b border-[#E2E8F0] bg-[#F0F9FF] font-bold text-[#1D4ED8]">
                    <tr>
                      <th className="p-3">المنتج</th>
                      <th className="p-3">الكود</th>
                      <th className="p-3">السعر</th>
                      <th className="p-3">المخزون</th>
                      <th className="p-3">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {products.map((p) => (
                      <tr key={p.id}>
                        <td className="p-3 font-bold">{p.name}</td>
                        <td className="p-3 font-mono">{p.product_code || '—'}</td>
                        <td className="p-3 font-mono text-[#1D4ED8] tabular-nums">
                          {formatCurrency(p.sale_price)}
                        </td>
                        <td className="p-3 font-mono tabular-nums">{p.stock_quantity}</td>
                        <td className="p-3 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const imgs = Array.isArray(p.images) ? p.images : [];
                              setProdDraft({
                                id: p.id,
                                product_code: p.product_code || '',
                                name: p.name,
                                category_id: p.category_id || '',
                                branch_id: p.branch_id || '',
                                sale_price: String(p.sale_price),
                                before_discount_price: String(getProductBeforeDiscountPrice(p) || ''),
                                cost_price: '',
                                stock_quantity: String(p.stock_quantity),
                                warranty: p.warranty || '',
                                description: p.description || '',
                                img1: imgs[0] || '',
                                img2: imgs[1] || '',
                                img3: imgs[2] || '',
                                img4: imgs[3] || '',
                                specsText: '',
                                is_featured: Boolean(p.is_featured),
                                is_active: p.is_active !== false,
                                variants: getProductVariants(p),
                              });
                            }}
                            className="font-bold text-[#2563EB] hover:underline cursor-pointer"
                          >
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await supabase.from('products').delete().eq('id', p.id);
                              broadcastCatalogInvalidation();
                              await onRefreshCatalog();
                            }}
                            className="text-red-600 hover:underline cursor-pointer"
                          >
                            حذف
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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

              <form onSubmit={handleAddOffer} className="space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-5">
                <h2 className="font-display text-base font-extrabold text-[#4A1525]">
                  إضافة عرض ترويجي
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <input required value={offerDraft.title} onChange={(e) => setOfferDraft({ ...offerDraft, title: e.target.value })} placeholder="عنوان العرض *" className="rounded-xl border border-[#E2E8F0] bg-[#FAF7F5] px-3 py-2 text-sm" />
                  <input value={offerDraft.description} onChange={(e) => setOfferDraft({ ...offerDraft, description: e.target.value })} placeholder="وصف مختصر للعرض" className="rounded-xl border border-[#E2E8F0] bg-[#FAF7F5] px-3 py-2 text-sm" />
                  <select value={offerDraft.discount_type} onChange={(e) => setOfferDraft({ ...offerDraft, discount_type: e.target.value as 'percentage' | 'fixed_price' })} className="rounded-xl border border-[#E2E8F0] bg-[#FAF7F5] px-3 py-2 text-sm">
                    <option value="percentage">نسبة خصم (%)</option>
                    <option value="fixed_price">سعر ثابت (ج.م)</option>
                  </select>
                  <input required type="number" value={offerDraft.discount_value} onChange={(e) => setOfferDraft({ ...offerDraft, discount_value: e.target.value })} placeholder="القيمة" className="rounded-xl border border-[#E2E8F0] bg-[#FAF7F5] px-3 py-2 text-sm font-mono" />
                  <select value={offerDraft.target_type} onChange={(e) => setOfferDraft({ ...offerDraft, target_type: e.target.value as 'all' | 'category' | 'branch' | 'products' })} className="rounded-xl border border-[#E2E8F0] bg-[#FAF7F5] px-3 py-2 text-sm">
                    <option value="all">جميع المنتجات</option>
                    <option value="category">قسم محدد</option>
                    <option value="branch">فرع محدد</option>
                    <option value="products">منتجات محددة</option>
                  </select>
                  <input value={offerDraft.target_ids} onChange={(e) => setOfferDraft({ ...offerDraft, target_ids: e.target.value })} placeholder="معرّفات/أسماء (مفصولة بفاصلة)" className="rounded-xl border border-[#E2E8F0] bg-[#FAF7F5] px-3 py-2 text-sm" />
                  <input type="datetime-local" value={offerDraft.ends_at} onChange={(e) => setOfferDraft({ ...offerDraft, ends_at: e.target.value })} className="rounded-xl border border-[#E2E8F0] bg-[#FAF7F5] px-3 py-2 text-xs" />
                </div>
                <button type="submit" className="rounded-xl bg-[#4A1525] px-5 py-2 text-xs font-bold text-white cursor-pointer hover:bg-[#6B1D34]">
                  حفظ العرض
                </button>
              </form>

              <div className="space-y-2">
                {offers.map((o) => (
                  <div key={o.id} className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm">
                    <div>
                      <p className="font-bold">{o.title}</p>
                      <p className="text-xs text-slate-500">
                        {o.discount_type === 'percentage' ? `خصم ${o.discount_value}%` : `سعر ثابت ${formatCurrency(o.discount_value)}`} · {o.target_type}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await supabase.from('offers').delete().eq('id', o.id);
                        broadcastCatalogInvalidation();
                        await onRefreshCatalog();
                      }}
                      className="text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ITEM 4: SHIPPING & GOVERNORATES */}
          {activeTab === 'shipping' && (
            <div className="space-y-5">
              {/* Top Store-Wide Shipping Toggle Card */}
              <div
                className={`rounded-2xl border p-5 shadow-xs ${
                  shippingStopped
                    ? 'border-red-200 bg-red-50'
                    : 'border-[#DBEAFE] bg-[#F0F9FF]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-base font-extrabold text-[#1E293B]">
                        حالة الشحن على مستوى المتجر
                      </h2>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-bold ${
                          shippingStopped
                            ? 'bg-[#E11D48] text-white'
                            : 'bg-[#2563EB] text-white'
                        }`}
                      >
                        {shippingStopped ? (
                          <>
                            <Lock className="h-3 w-3" />
                            <span>الشحن موقوف</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3 w-3" />
                            <span>الشحن نشط</span>
                          </>
                        )}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {shippingStopped
                        ? 'تم قفل الشحن وإخفاء بنود الشحن في السلة والفاتورة (الحد الأدنى للشحن المجاني مقفول على 0).'
                        : 'الشحن مفعّل لجميع المحافظات النشطة ويُحتسب تلقائياً عند إتمام الطلب.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleStoreShipping(!shippingStopped)}
                    className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold text-white shadow-sm transition cursor-pointer ${
                      shippingStopped
                        ? 'bg-[#2563EB] hover:bg-[#1D4ED8]'
                        : 'bg-[#E11D48] hover:bg-[#BE123C]'
                    }`}
                  >
                    <Power className="h-4 w-4" />
                    <span>{shippingStopped ? 'تفعيل الشحن الآن' : 'إيقاف الشحن فوراً'}</span>
                  </button>
                </div>
              </div>

              {/* Automatic Free-Shipping Threshold Controls */}
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5">
                <h3 className="font-display text-sm font-extrabold text-[#1D4ED8]">
                  إعداد الشحن المجاني التلقائي
                </h3>
                <div className="mt-3 flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 text-xs font-bold text-[#1E293B]">
                    <input
                      type="checkbox"
                      checked={freeShippingEnabledDraft}
                      disabled={shippingStopped}
                      onChange={(e) => setFreeShippingEnabledDraft(e.target.checked)}
                      className="accent-[#2563EB]"
                    />
                    <span>تفعيل الشحن المجاني التلقائي عند تجاوز الحد</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">الحد الأدنى:</span>
                    <input
                      type="number"
                      min={0}
                      disabled={shippingStopped}
                      value={shippingThresholdDraft}
                      onChange={(e) => setShippingThresholdDraft(e.target.value)}
                      className="w-32 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-mono disabled:opacity-60"
                    />
                    <span className="text-xs text-slate-500">ج.م</span>
                  </div>
                  <button
                    type="button"
                    disabled={busy || shippingStopped}
                    onClick={() => void handleSaveShippingThreshold()}
                    className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
                  >
                    حفظ الحد
                  </button>
                </div>
              </div>

              {/* Governorates CRUD */}
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 space-y-4">
                <h3 className="font-display text-base font-extrabold text-[#1D4ED8]">
                  إدارة المحافظات وأسعار الشحن ({allGovernorates.length})
                </h3>

                <form onSubmit={handleAddGov} className="flex flex-wrap items-center gap-2">
                  <input
                    required
                    value={newGovName}
                    onChange={(e) => setNewGovName(e.target.value)}
                    placeholder="اسم المحافظة الجديدة"
                    className="flex-1 min-w-[180px] rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs"
                  />
                  <input
                    required
                    type="number"
                    min={0}
                    value={newGovFee}
                    onChange={(e) => setNewGovFee(e.target.value)}
                    placeholder="سعر الشحن"
                    className="w-28 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-mono"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>إضافة محافظة</span>
                  </button>
                </form>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {allGovernorates.map((g) => (
                    <div
                      key={g.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${
                        g.is_active ? 'border-[#E2E8F0] bg-[#F8FAFC]' : 'border-slate-200 bg-slate-100 opacity-70'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#1E293B]">{g.name}</p>
                        <button
                          type="button"
                          onClick={() => void handleToggleGovActive(g)}
                          className={`text-[10px] font-bold hover:underline cursor-pointer ${
                            g.is_active ? 'text-[#0284C7]' : 'text-[#E11D48]'
                          }`}
                        >
                          {g.is_active ? 'نشط (اضغط للإيقاف)' : 'موقوف (اضغط للتفعيل)'}
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          defaultValue={g.shipping_fee}
                          onBlur={(e) => void handleUpdateGovFee(g, Number(e.target.value) || 0)}
                          className="w-18 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-xs font-mono text-left"
                        />
                        <button
                          type="button"
                          onClick={() => void handleDeleteGov(g)}
                          aria-label={`حذف ${g.name}`}
                          className="rounded p-1 text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* EXPENSES */}
          {activeTab === 'expenses' && (
            <div className="space-y-5">
              <form onSubmit={handleAddExpense} className="grid gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-5 sm:grid-cols-2 lg:grid-cols-5">
                <input required value={expDraft.title} onChange={(e) => setExpDraft({ ...expDraft, title: e.target.value })} placeholder="بند المصروف *" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs" />
                <input value={expDraft.category} onChange={(e) => setExpDraft({ ...expDraft, category: e.target.value })} placeholder="التصنيف" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs" />
                <input required type="number" value={expDraft.amount} onChange={(e) => setExpDraft({ ...expDraft, amount: e.target.value })} placeholder="المبلغ (ج.م)" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-mono" />
                <input type="date" value={expDraft.expense_date} onChange={(e) => setExpDraft({ ...expDraft, expense_date: e.target.value })} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs" />
                <button type="submit" className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-bold text-white cursor-pointer">
                  إضافة مصروف
                </button>
              </form>

              <div className="divide-y divide-[#F1F5F9] rounded-2xl border border-[#E2E8F0] bg-white">
                {expenses.length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-500">لا توجد مصروفات مسجلة.</p>
                ) : (
                  expenses.map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between px-4 py-3 text-xs">
                      <div>
                        <p className="font-bold">{ex.title}</p>
                        <p className="text-slate-500">{ex.category} · {ex.expense_date}</p>
                      </div>
                      <span className="font-mono font-bold text-[#1D4ED8] tabular-nums">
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

          {/* STAFF */}
          {activeTab === 'staff' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5">
                <h2 className="font-display text-base font-extrabold text-[#1D4ED8]">
                  حسابات الموظفين ({staffList.length})
                </h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <input value={staffDraft.full_name} onChange={(e) => setStaffDraft({ ...staffDraft, full_name: e.target.value })} placeholder="الاسم" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs" />
                  <input dir="ltr" value={staffDraft.phone} onChange={(e) => setStaffDraft({ ...staffDraft, phone: e.target.value })} placeholder="الهاتف" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-right" />
                  <input type="password" value={staffDraft.password} onChange={(e) => setStaffDraft({ ...staffDraft, password: e.target.value })} placeholder="كلمة المرور" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs" />
                  <input type="password" value={staffDraft.pin} onChange={(e) => setStaffDraft({ ...staffDraft, pin: e.target.value })} placeholder="PIN إضافي" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs" />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {PERMISSION_KEYS.map((pk) => {
                    const checked = staffDraft.permissions.includes(pk.key);
                    return (
                      <label key={pk.key} className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-[11px] font-semibold">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setStaffDraft((prev) => ({
                              ...prev,
                              permissions: checked
                                ? prev.permissions.filter((x) => x !== pk.key)
                                : [...prev.permissions, pk.key],
                            }))
                          }
                          className="accent-[#2563EB]"
                        />
                        <span>{pk.label}</span>
                      </label>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const { error } = await supabase.rpc('admin_upsert_staff', {
                      p_token: session.token,
                      p_full_name: staffDraft.full_name,
                      p_phone: staffDraft.phone,
                      p_password: staffDraft.password,
                      p_pin: staffDraft.pin,
                      p_permissions: staffDraft.permissions,
                    });
                    if (error) return notify(error.message);
                    await loadAdminTables();
                    notify('تم حفظ حساب الموظف.');
                  }}
                  className="mt-4 rounded-xl bg-[#2563EB] px-5 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  حفظ حساب الموظف
                </button>
              </div>

              <div className="divide-y divide-[#F1F5F9] rounded-2xl border border-[#E2E8F0] bg-white">
                {staffList.map((st) => (
                  <div key={st.id} className="flex items-center justify-between px-4 py-3 text-xs">
                    <div>
                      <p className="font-bold">{st.full_name}</p>
                      <p className="font-mono text-slate-500">{st.phone}</p>
                    </div>
                    <span className={st.is_active ? 'font-bold text-[#0284C7]' : 'font-bold text-[#E11D48]'}>
                      {st.is_active ? 'نشط' : 'موقوف'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* LOGS */}
          {activeTab === 'logs' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-extrabold text-[#1E293B]">
                  سجل النشاط والويب هوك ({logs.length})
                </h2>
                <button
                  type="button"
                  onClick={() => void handleMarkAllLogsRead()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DBEAFE] bg-white px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] cursor-pointer"
                >
                  <CheckCheck className="h-4 w-4 text-[#0284C7]" />
                  <span>تحديد الكل كمقروء</span>
                </button>
              </div>
              <div className="divide-y divide-[#F1F5F9] rounded-2xl border border-[#E2E8F0] bg-white">
                {logs.length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-500">لا توجد سجلات.</p>
                ) : (
                  logs.map((lg) => (
                    <div key={lg.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-xs">
                      <div>
                        <p className="font-bold">{lg.action}</p>
                        <p className="text-slate-500">
                          {lg.actor_name || lg.actor_type || 'نظام'} · {lg.entity_type || ''}
                        </p>
                      </div>
                      <span dir="ltr" className="font-mono text-[10px] text-slate-400">
                        {new Date(lg.created_at).toLocaleString('ar-EG')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ITEMS 2 & 5: SETTINGS, 3-SLOT HEADER BANNERS & FULL PAYMENT METHODS */}
          {activeTab === 'settings' && (
            <form onSubmit={handleSaveSettings} className="space-y-6">
              <div className="space-y-4 rounded-2xl border border-[#E2E8F0] bg-white p-5">
                <h2 className="font-display text-base font-extrabold text-[#1D4ED8]">
                  هوية المتجر والتواصل
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input value={settingsForm.store_name} onChange={(e) => setSettingsForm({ ...settingsForm, store_name: e.target.value })} placeholder="اسم المتجر" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm" />
                  <input value={settingsForm.brand_subtitle} onChange={(e) => setSettingsForm({ ...settingsForm, brand_subtitle: e.target.value })} placeholder="الوصف المختصر" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm" />
                  <input dir="ltr" value={settingsForm.whatsapp_number} onChange={(e) => setSettingsForm({ ...settingsForm, whatsapp_number: e.target.value })} placeholder="رقم واتساب محلي" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-right" />
                  <input dir="ltr" value={settingsForm.whatsapp_intl} onChange={(e) => setSettingsForm({ ...settingsForm, whatsapp_intl: e.target.value })} placeholder="رقم واتساب دولي" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-right" />
                  <input value={settingsForm.address} onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })} placeholder="العنوان" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm sm:col-span-2" />
                  <input dir="ltr" value={settingsForm.facebook_url} onChange={(e) => setSettingsForm({ ...settingsForm, facebook_url: e.target.value })} placeholder="رابط فيسبوك" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-right" />
                  <input dir="ltr" value={settingsForm.instagram_url} onChange={(e) => setSettingsForm({ ...settingsForm, instagram_url: e.target.value })} placeholder="رابط إنستجرام" className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-right" />
                </div>
                <textarea rows={2} value={settingsForm.hero_welcome_text} onChange={(e) => setSettingsForm({ ...settingsForm, hero_welcome_text: e.target.value })} placeholder="النص الترحيبي بالواجهة" className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm" />

                <ImageUploadField
                  label="شعار المتجر (Logo)"
                  value={settingsForm.logo_url}
                  sessionToken={session.token}
                  onChange={(url) => setSettingsForm({ ...settingsForm, logo_url: url })}
                />
              </div>

              {/* 3 Independent Header Banner Slots */}
              <div className="space-y-4 rounded-2xl border border-[#E2E8F0] bg-white p-5">
                <div>
                  <h2 className="font-display text-base font-extrabold text-[#1D4ED8]">
                    بانرات الهيدر المتحركة (3 شرائح)
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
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
              <div className="space-y-4 rounded-2xl border border-[#CBD5E1] bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#CBD5E1] pb-3">
                  <div>
                    <h2 className="font-display text-base font-extrabold text-[#1E3A8A]">
                      طرق الدفع والشارات الترويجية
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600">
                      جميع الحقول قابلة للتعديل مباشرة. اضغط «حفظ الإعدادات وطرق الدفع» لتثبيت التغييرات في السلة فوراً.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                        isSettingsDirty
                          ? 'bg-[#F59E0B] text-white'
                          : 'bg-[#F4F6FA] border border-[#CBD5E1] text-slate-600'
                      }`}
                    >
                      {isSettingsDirty ? 'توجد تغييرات غير محفوظة' : 'جميع التغييرات محفوظة'}
                    </span>
                  </div>
                </div>

                {/* 2-Column Grid of Payment Cards */}
                <div className="grid gap-4 lg:grid-cols-2">
                  {/* 1. COD */}
                  <div className="flex flex-col space-y-3 rounded-2xl border border-[#CBD5E1] bg-[#F4F6FA] p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] pb-2.5">
                      <label className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settingsForm.cod_enabled}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, cod_enabled: e.target.checked });
                          }}
                          className="h-4 w-4 accent-[#2563EB]"
                        />
                        <span>الدفع عند الاستلام (COD)</span>
                      </label>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
                          settingsForm.cod_enabled ? 'bg-[#2563EB]' : 'bg-[#E11D48]'
                        }`}
                      >
                        {settingsForm.cod_enabled ? 'مفعّل' : 'موقوف'}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-[#1E293B]">تعليمات الدفع عند الاستلام</label>
                      <textarea
                        rows={2}
                        value={settingsForm.cod_instructions}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, cod_instructions: e.target.value });
                        }}
                        placeholder="تعليمات الدفع عند الاستلام..."
                        className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/40"
                      />
                    </div>

                    <div className="mt-auto space-y-2 rounded-xl border border-[#CBD5E1] bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A] cursor-pointer">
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
                          <span className="text-[10px] font-semibold text-slate-500">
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
                        className="w-full rounded-lg border border-[#CBD5E1] bg-[#F4F6FA] px-3 py-1.5 text-xs text-[#0F172A] focus:border-[#0284C7] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* 2. Vodafone Cash */}
                  <div className="flex flex-col space-y-3 rounded-2xl border border-[#CBD5E1] bg-[#F4F6FA] p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] pb-2.5">
                      <label className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settingsForm.vf_enabled}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, vf_enabled: e.target.checked });
                          }}
                          className="h-4 w-4 accent-[#2563EB]"
                        />
                        <span>فودافون كاش</span>
                      </label>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
                          settingsForm.vf_enabled ? 'bg-[#2563EB]' : 'bg-[#E11D48]'
                        }`}
                      >
                        {settingsForm.vf_enabled ? 'مفعّل' : 'موقوف'}
                      </span>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#1E293B]">رقم المحفظة</label>
                        <input
                          dir="ltr"
                          value={settingsForm.vf_account_number}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, vf_account_number: e.target.value });
                          }}
                          placeholder="010xxxxxxxx"
                          className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-mono text-right text-[#0F172A] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/40"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#1E293B]">اسم صاحب المحفظة</label>
                        <input
                          value={settingsForm.vf_account_name}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, vf_account_name: e.target.value });
                          }}
                          placeholder="اسم صاحب الحساب"
                          className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/40"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-[#1E293B]">تعليمات التحويل</label>
                      <textarea
                        rows={2}
                        value={settingsForm.vf_instructions}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, vf_instructions: e.target.value });
                        }}
                        placeholder="تعليمات التحويل عبر فودافون كاش..."
                        className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/40"
                      />
                    </div>

                    <div className="mt-auto space-y-2 rounded-xl border border-[#CBD5E1] bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A] cursor-pointer">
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
                          <span className="text-[10px] font-semibold text-slate-500">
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
                        className="w-full rounded-lg border border-[#CBD5E1] bg-[#F4F6FA] px-3 py-1.5 text-xs text-[#0F172A] focus:border-[#0284C7] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* 3. InstaPay */}
                  <div className="flex flex-col space-y-3 rounded-2xl border border-[#CBD5E1] bg-[#F4F6FA] p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] pb-2.5">
                      <label className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settingsForm.ipa_enabled}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, ipa_enabled: e.target.checked });
                          }}
                          className="h-4 w-4 accent-[#2563EB]"
                        />
                        <span>إنستا باي (InstaPay)</span>
                      </label>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
                          settingsForm.ipa_enabled ? 'bg-[#2563EB]' : 'bg-[#E11D48]'
                        }`}
                      >
                        {settingsForm.ipa_enabled ? 'مفعّل' : 'موقوف'}
                      </span>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#1E293B]">عنوان IPA / رقم الحساب</label>
                        <input
                          dir="ltr"
                          value={settingsForm.ipa_account_number}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, ipa_account_number: e.target.value });
                          }}
                          placeholder="name@instapay"
                          className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-mono text-right text-[#0F172A] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/40"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#1E293B]">اسم صاحب الحساب</label>
                        <input
                          value={settingsForm.ipa_account_name}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, ipa_account_name: e.target.value });
                          }}
                          placeholder="اسم صاحب الحساب"
                          className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/40"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-[#1E293B]">تعليمات التحويل</label>
                      <textarea
                        rows={2}
                        value={settingsForm.ipa_instructions}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, ipa_instructions: e.target.value });
                        }}
                        placeholder="تعليمات التحويل عبر إنستا باي..."
                        className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/40"
                      />
                    </div>

                    <div className="mt-auto space-y-2 rounded-xl border border-[#CBD5E1] bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settingsForm.ipa_badge_enabled}
                            onChange={(e) => {
                              setSaveStatus(null);
                              setSettingsForm({ ...settingsForm, ipa_badge_enabled: e.target.checked });
                            }}
                            className="accent-[#2563EB]"
                          />
                          <span>ظاهرة</span>
                        </label>
                        {settingsForm.ipa_badge_enabled && settingsForm.ipa_badge.trim() ? (
                          <span className="rounded-full bg-[#2563EB] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                            {settingsForm.ipa_badge}
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-slate-500">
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
                        className="w-full rounded-lg border border-[#CBD5E1] bg-[#F4F6FA] px-3 py-1.5 text-xs text-[#0F172A] focus:border-[#0284C7] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* 4. EasyKash */}
                  <div className="flex flex-col space-y-3 rounded-2xl border border-[#CBD5E1] bg-[#F4F6FA] p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] pb-2.5">
                      <label className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settingsForm.ek_enabled}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, ek_enabled: e.target.checked });
                          }}
                          className="h-4 w-4 accent-[#2563EB]"
                        />
                        <span>إيزي كاش (EasyKash)</span>
                      </label>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold text-white ${
                          settingsForm.ek_enabled ? 'bg-[#2563EB]' : 'bg-[#E11D48]'
                        }`}
                      >
                        {settingsForm.ek_enabled ? 'مفعّل' : 'موقوف'}
                      </span>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#1E293B]">رقم المحفظة / الحساب</label>
                        <input
                          dir="ltr"
                          value={settingsForm.ek_account_number}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, ek_account_number: e.target.value });
                          }}
                          placeholder="رقم حساب / محفظة إيزي كاش"
                          className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-mono text-right text-[#0F172A] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/40"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold text-[#1E293B]">اسم صاحب الحساب</label>
                        <input
                          value={settingsForm.ek_account_name}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({ ...settingsForm, ek_account_name: e.target.value });
                          }}
                          placeholder="اسم صاحب الحساب"
                          className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/40"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-[#1E293B]">تعليمات بوابة إيزي كاش</label>
                      <textarea
                        rows={2}
                        value={settingsForm.ek_instructions}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, ek_instructions: e.target.value });
                        }}
                        placeholder="تعليمات بوابة إيزي كاش..."
                        className="w-full rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-xs text-[#0F172A] focus:border-[#0284C7] focus:outline-none focus:ring-2 focus:ring-[#38BDF8]/40"
                      />
                    </div>

                    <div className="space-y-2 rounded-xl border border-[#CBD5E1] bg-white p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settingsForm.ek_badge_enabled}
                            onChange={(e) => {
                              setSaveStatus(null);
                              setSettingsForm({ ...settingsForm, ek_badge_enabled: e.target.checked });
                            }}
                            className="accent-[#2563EB]"
                          />
                          <span>ظاهرة</span>
                        </label>
                        {settingsForm.ek_badge_enabled && settingsForm.ek_badge.trim() ? (
                          <span className="rounded-full bg-[#2563EB] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                            {settingsForm.ek_badge}
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-slate-500">
                            مخفية حالياً في السلة
                          </span>
                        )}
                      </div>
                      <input
                        value={settingsForm.ek_badge}
                        onChange={(e) => {
                          setSaveStatus(null);
                          setSettingsForm({ ...settingsForm, ek_badge: e.target.value });
                        }}
                        placeholder="نص الشارة"
                        className="w-full rounded-lg border border-[#CBD5E1] bg-[#F4F6FA] px-3 py-1.5 text-xs text-[#0F172A] focus:border-[#0284C7] focus:bg-white focus:outline-none"
                      />
                    </div>

                    <div className="space-y-2 border-t border-[#CBD5E1] pt-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-[#1E293B]">
                          الحد الأدنى العام للتقسيط (ج.م)
                        </label>
                        <input
                          type="number"
                          value={settingsForm.ek_installment_min_amount}
                          onChange={(e) => {
                            setSaveStatus(null);
                            setSettingsForm({
                              ...settingsForm,
                              ek_installment_min_amount: Number(e.target.value) || 0,
                            });
                          }}
                          className="w-28 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-mono text-[#0F172A]"
                        />
                      </div>
                      <p className="text-[11px] font-bold text-slate-600">القنوات وخطط التقسيط المفعّلة:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {EASYKASH_CHANNEL_TOGGLES.map((ch) => {
                          const enabled = settingsForm.ek_enabled_options[ch.id] !== false;
                          return (
                            <label
                              key={ch.id}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2 py-1 text-[10px] font-semibold text-[#0F172A] cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={enabled}
                                onChange={() => {
                                  setSaveStatus(null);
                                  setSettingsForm((prev) => ({
                                    ...prev,
                                    ek_enabled_options: {
                                      ...prev.ek_enabled_options,
                                      [ch.id]: !enabled,
                                    },
                                  }));
                                }}
                                className="accent-[#2563EB]"
                              />
                              <span>{ch.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="border-t border-[#CBD5E1] pt-4">
                  <label className="mb-1 block text-xs font-bold text-[#0F172A]">
                    تغيير كلمة مرور المدير (اختياري)
                  </label>
                  <input
                    type="password"
                    value={newAdminPassword}
                    onChange={(e) => {
                      setSaveStatus(null);
                      setNewAdminPassword(e.target.value);
                    }}
                    placeholder="اتركه فارغاً لعدم التغيير"
                    className="w-full max-w-sm rounded-xl border border-[#CBD5E1] bg-[#F4F6FA] px-3 py-2 text-xs text-[#0F172A] focus:border-[#0284C7] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#CBD5E1] bg-white p-4 shadow-xs">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-[#1E3A8A] to-[#1D4ED8] px-6 py-3 text-sm font-bold text-white shadow-sm cursor-pointer hover:brightness-110 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  <span>حفظ الإعدادات وطرق الدفع</span>
                </button>

                {saveStatus && (
                  <div
                    role="status"
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold ${
                      saveStatus.type === 'success'
                        ? 'bg-[#2563EB] text-white'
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
    </div>
  );
};
