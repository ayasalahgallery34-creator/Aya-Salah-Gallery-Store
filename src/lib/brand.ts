import type {
  Category,
  HeaderBannersConfig,
  PaymentMethodConfig,
  PaymentMethodKey,
  Product,
  ProductPromoMarqueeConfig,
  ProductPromoMarqueeMode,
  PromoBannerConfig,
  PromoMarqueeConfig,
  PromoMarqueeVisibilityMode,
  StoreSettings,
} from '../types';

export const BRAND_NAME = 'AYA SALAH GALLERY';
export const BRAND_ARABIC_TAGLINE = 'المنتجات السعودية في بيتك';
export const BRAND_SUBTITLE = 'جودة .. أناقة .. ثقة — للأجهزة المنزلية والمنتجات السعودية الأصلية';
export const BRAND_HERO_WELCOME =
  'اكتشفي تشكيلة مختارة من المنتجات السعودية والأجهزة المنزلية الفاخرة لبيتك — جودة مضمونة، شحن سريع لجميع محافظات مصر، ودفع آمن بكل سهولة.';
export const BRAND_LOGO_URL = '/logo.jpeg';
export const BRAND_HEADER_SLOT_1 = '/header-1.jpeg';
export const BRAND_WHATSAPP_NUMBER = '00966557373524';
export const BRAND_WHATSAPP_INTL = '966557373524';
export const BRAND_ADDRESS = 'توصيل لجميع أنحاء جمهورية مصر العربية';
export const BRAND_FACEBOOK_URL =
  'https://www.facebook.com/share/1KN9T2yUkg/?mibextid=wwXIfr';
export const BRAND_YOUTUBE_URL = 'https://www.youtube.com/@aya-salah-gallery';
export const BRAND_TIKTOK_URL =
  'https://www.tiktok.com/@aya.salah.alsayeh?_r=1&_t=ZS-9CQA65hguet';
export const BRAND_INSTAGRAM_URL =
  'https://www.instagram.com/ayasalahgallery?lqvp=a3kwaHp6Z2k5Y3J4&utm_source=qr';
export const CACHE_NAMESPACE = 'aya-salah-gallery';

const LEGACY_PATTERNS = [
  'أحمد عثمان',
  'احمد عثمان',
  'خال العروسة',
  'khal_al3rosa',
  'khal.al3rosa',
  'khal-al3rosa',
  '61593109514472',
  'ais-pre-5t22fjmhoaxyxbrohb5zlk-732111366275.europe-west3.run.app',
];

function containsLegacyToken(val: unknown): boolean {
  if (typeof val !== 'string' || !val.trim()) return false;
  return LEGACY_PATTERNS.some((p) => val.toLowerCase().includes(p.toLowerCase()));
}

function normalizeSocialUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || containsLegacyToken(trimmed)) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function normalizeDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

export function normalizeEgyptianPhone(input: string | null | undefined): string {
  let digits = normalizeDigits(String(input || '')).replace(/\D/g, '');
  if (digits.startsWith('0020')) digits = digits.slice(2);
  if (digits.startsWith('20') && digits.length === 12 && digits[2] === '1') {
    digits = `0${digits.slice(2)}`;
  }
  return digits;
}

export function isValidEgyptianMobile(input: string | null | undefined): boolean {
  const normalized = normalizeEgyptianPhone(input);
  return /^01[0125]\d{8}$/.test(normalized);
}

export function normalizeArabicText(input: string): string {
  return normalizeDigits(input || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ');
}

export function getDefaultPaymentMethods(): Record<string, PaymentMethodConfig> {
  return {
    cod: {
      enabled: true,
      label: 'الدفع عند الاستلام',
      badge: 'شحن مجاني',
      badge_enabled: false,
      instructions: 'ادفع نقداً للمندوب عند الاستلام ومعاينة المنتج والتأكد من مطابقته.',
    },
    instapay: {
      enabled: true,
      label: 'إنستا باي (InstaPay)',
      badge: 'تحويل فوري',
      badge_enabled: true,
      account_name: BRAND_NAME,
      account_number: '',
      payment_link: '',
      instructions: 'حوّل إجمالي الطلب عبر إنستا باي ثم أرسل صورة إيصال التحويل عبر واتساب لتأكيد الطلب فوراً.',
    },
    vodafone_cash: {
      enabled: true,
      label: 'فودافون كاش',
      badge: 'شحن مجاني بدون حد أدنى',
      badge_enabled: false,
      account_name: BRAND_NAME,
      account_number: '',
      payment_link: '',
      instructions: 'حوّل المبلغ إلى رقم فودافون كاش ثم أرسل لقطة شاشة التحويل عبر واتساب المتجر.',
    },
    kashier: {
      enabled: false,
      label: 'كاشير (Kashier)',
      badge: 'دفع إلكتروني آمن',
      badge_enabled: false,
      merchant_id: '',
      mode: 'test',
      customer_instructions: '',
      instructions: '',
      key_note: 'تُحفظ المفاتيح السرية (API Key / Secret) على الخادم فقط في متغيرات البيئة ولا تُكتب في الواجهة.',
    },
    easycash: {
      enabled: false,
      label: 'إيزي كاش (بطاقات / محافظ / تقسيط)',
      badge: 'دفع إلكتروني آمن',
      badge_enabled: false,
      instructions: 'ادفع إلكترونياً عبر البطاقات البنكية أو المحافظ الإلكترونية أو خطط التقسيط.',
    },
  };
}

export function getDefaultStoreSettings(): StoreSettings {
  return {
    id: 1,
    store_name: BRAND_NAME,
    brand_subtitle: BRAND_SUBTITLE,
    hero_welcome_text: BRAND_HERO_WELCOME,
    logo_url: BRAND_LOGO_URL,
    header_banner_url: BRAND_HEADER_SLOT_1,
    header_banners: {
      slot_1: BRAND_HEADER_SLOT_1,
      slot_2: '',
      slot_3: '',
    },
    address: BRAND_ADDRESS,
    whatsapp_number: BRAND_WHATSAPP_NUMBER,
    whatsapp_intl: BRAND_WHATSAPP_INTL,
    facebook_url: BRAND_FACEBOOK_URL,
    instagram_url: BRAND_INSTAGRAM_URL,
    free_shipping_enabled: false,
    free_shipping_threshold: 15000,
    payment_methods: getDefaultPaymentMethods(),
  };
}

export function extractHeaderBanners(settings: StoreSettings | null | undefined): HeaderBannersConfig {
  const pm = (settings?.payment_methods ?? {}) as Record<string, unknown>;
  const raw = pm.__header_banners__ as Partial<HeaderBannersConfig> | undefined;
  const legacySingle = (settings?.header_banner_url || '').trim();

  if (raw && typeof raw === 'object') {
    const slot1 = typeof raw.slot_1 === 'string' ? raw.slot_1.trim() : legacySingle;
    const slot2 = typeof raw.slot_2 === 'string' ? raw.slot_2.trim() : '';
    const slot3 = typeof raw.slot_3 === 'string' ? raw.slot_3.trim() : '';
    // Keep Header 1 default only if all slots are untouched and empty
    if (!slot1 && !slot2 && !slot3 && !raw.__initialized_empty__) {
      return { slot_1: BRAND_HEADER_SLOT_1, slot_2: '', slot_3: '' };
    }
    return { slot_1: slot1, slot_2: slot2, slot_3: slot3 };
  }

  return {
    slot_1: legacySingle && !containsLegacyToken(legacySingle) ? legacySingle : BRAND_HEADER_SLOT_1,
    slot_2: '',
    slot_3: '',
  };
}

export function getActiveHeaderBannerList(settings: StoreSettings | null | undefined): {
  slot: 1 | 2 | 3;
  url: string;
}[] {
  const banners = settings?.header_banners ?? extractHeaderBanners(settings);
  const candidates: { slot: 1 | 2 | 3; url: string }[] = [
    { slot: 1, url: (banners.slot_1 || '').trim() },
    { slot: 2, url: (banners.slot_2 || '').trim() },
    { slot: 3, url: (banners.slot_3 || '').trim() },
  ];
  return candidates.filter((item) => {
    if (!item.url) return false;
    if (item.url.startsWith('data:') || item.url.startsWith('blob:')) return false;
    return item.url.startsWith('/') || item.url.startsWith('https://') || item.url.startsWith('http://');
  });
}

export function normalizeStoreSettings(raw: Partial<StoreSettings> | null | undefined): StoreSettings {
  const defaults = getDefaultStoreSettings();
  if (!raw) return defaults;

  const isLegacyStore = containsLegacyToken(raw.store_name);
  const storeName = !raw.store_name || isLegacyStore ? BRAND_NAME : raw.store_name;
  const brandSubtitle =
    !raw.brand_subtitle || isLegacyStore || containsLegacyToken(raw.brand_subtitle)
      ? BRAND_SUBTITLE
      : raw.brand_subtitle;
  const heroWelcome =
    !raw.hero_welcome_text || isLegacyStore || containsLegacyToken(raw.hero_welcome_text)
      ? BRAND_HERO_WELCOME
      : raw.hero_welcome_text;
  const logoUrl =
    !raw.logo_url || raw.logo_url === '/logo.jpg' || containsLegacyToken(raw.logo_url)
      ? BRAND_LOGO_URL
      : raw.logo_url;
  const address =
    !raw.address || isLegacyStore || containsLegacyToken(raw.address)
      ? BRAND_ADDRESS
      : raw.address;
  const rawWaNumberDigits =
    typeof raw.whatsapp_number === 'string'
      ? normalizeDigits(raw.whatsapp_number).replace(/[^\d]/g, '')
      : '';
  const isInvalidWaNumber =
    !rawWaNumberDigits ||
    rawWaNumberDigits.length < 9 ||
    rawWaNumberDigits.startsWith('20') ||
    rawWaNumberDigits.startsWith('0020') ||
    rawWaNumberDigits.startsWith('01') ||
    rawWaNumberDigits.startsWith('9661');
  const whatsappNumber =
    !raw.whatsapp_number || isInvalidWaNumber || containsLegacyToken(raw.whatsapp_number)
      ? BRAND_WHATSAPP_NUMBER
      : raw.whatsapp_number;
  const rawWaIntlDigits =
    typeof raw.whatsapp_intl === 'string'
      ? normalizeDigits(raw.whatsapp_intl).replace(/[^\d]/g, '')
      : '';
  const isInvalidWaIntl =
    !rawWaIntlDigits ||
    rawWaIntlDigits.length < 9 ||
    rawWaIntlDigits.startsWith('20') ||
    rawWaIntlDigits.startsWith('0020') ||
    rawWaIntlDigits.startsWith('01') ||
    rawWaIntlDigits.startsWith('9661');
  const whatsappIntl =
    !raw.whatsapp_intl || isInvalidWaIntl || containsLegacyToken(raw.whatsapp_intl)
      ? BRAND_WHATSAPP_INTL
      : raw.whatsapp_intl;
  const facebookUrl = normalizeSocialUrl(raw.facebook_url, BRAND_FACEBOOK_URL);
  const instagramUrl = normalizeSocialUrl(raw.instagram_url, BRAND_INSTAGRAM_URL);

  const rawPm = (raw.payment_methods || {}) as Record<string, Record<string, unknown>>;
  const defaultPm = getDefaultPaymentMethods();
  const mergedPm: Record<string, unknown> = { ...rawPm };

  (['cod', 'instapay', 'vodafone_cash', 'kashier', 'easycash'] as const).forEach((key) => {
    const rawEntry = rawPm[key];
    const incoming =
      rawEntry && typeof rawEntry === 'object' && !Array.isArray(rawEntry)
        ? (rawEntry as Partial<PaymentMethodConfig>)
        : {};
    const cleanIncoming: Partial<PaymentMethodConfig> = { ...incoming };
    const rawEnabled = (incoming as Record<string, unknown>).enabled;
    cleanIncoming.enabled =
      key === 'easycash'
        ? false
        : rawEnabled === false || rawEnabled === 'false' || rawEnabled === 0
        ? false
        : rawEnabled === true || rawEnabled === 'true' || rawEnabled === 1
        ? true
        : defaultPm[key].enabled;
    if (key === 'kashier') {
      cleanIncoming.label =
        typeof cleanIncoming.label === 'string' && cleanIncoming.label.trim()
          ? cleanIncoming.label
          : defaultPm.kashier.label;
      cleanIncoming.mode = cleanIncoming.mode === 'live' ? 'live' : 'test';
      cleanIncoming.merchant_id =
        typeof cleanIncoming.merchant_id === 'string' ? cleanIncoming.merchant_id : '';
      cleanIncoming.customer_instructions =
        typeof cleanIncoming.customer_instructions === 'string'
          ? cleanIncoming.customer_instructions
          : typeof cleanIncoming.instructions === 'string'
          ? cleanIncoming.instructions
          : '';
      cleanIncoming.key_note =
        typeof cleanIncoming.key_note === 'string' && cleanIncoming.key_note.trim()
          ? cleanIncoming.key_note
          : defaultPm.kashier.key_note;
    } else if (
      (key === 'cod' || key === 'instapay' || key === 'vodafone_cash') &&
      (typeof cleanIncoming.label !== 'string' || !cleanIncoming.label.trim())
    ) {
      cleanIncoming.label = defaultPm[key].label;
    }
    if (containsLegacyToken(cleanIncoming.account_name)) {
      cleanIncoming.account_name = BRAND_NAME;
    }
    if (containsLegacyToken(cleanIncoming.account_number)) {
      cleanIncoming.account_number = '';
    }
    mergedPm[key] = {
      ...defaultPm[key],
      ...cleanIncoming,
    };
  });

  const normalized: StoreSettings = {
    id: raw.id ?? 1,
    store_name: storeName,
    brand_subtitle: brandSubtitle,
    hero_welcome_text: heroWelcome,
    logo_url: logoUrl,
    header_banner_url: raw.header_banner_url || BRAND_HEADER_SLOT_1,
    address,
    whatsapp_number: whatsappNumber,
    whatsapp_intl: whatsappIntl,
    facebook_url: facebookUrl,
    instagram_url: instagramUrl,
    free_shipping_enabled: Boolean(raw.free_shipping_enabled),
    free_shipping_threshold: Number(raw.free_shipping_threshold ?? 15000),
    payment_methods: mergedPm,
    updated_at: raw.updated_at,
  };
  normalized.header_banners = extractHeaderBanners(normalized);
  normalized.header_banner_url = normalized.header_banners.slot_1 || '';
  return normalized;
}

export function extractCategoryImageOverrides(
  settings: StoreSettings | null | undefined
): Record<string, string> {
  const pm = (settings?.payment_methods ?? {}) as Record<string, unknown>;
  const raw = pm.__category_images__;
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim() && !v.startsWith('data:') && !v.startsWith('blob:')) {
      result[k] = v.trim();
    }
  }
  return result;
}

export const DEFAULT_PROMO_BANNER: PromoBannerConfig = {
  enabled: true,
  title: 'عروض حصرية لفترة محدودة',
  subtitle: 'خصومات مميزة على الأجهزة المنزلية والمنتجات السعودية الأصلية',
  cta_label: 'تسوّق العروض',
  ends_at: '',
};

function parsePromoEnabledFlag(value: unknown): boolean {
  return !(value === false || value === 'false' || value === 0);
}

export function extractPromoBannerConfig(
  settings: StoreSettings | null | undefined
): PromoBannerConfig {
  const pm = (settings?.payment_methods ?? {}) as Record<string, unknown>;
  const raw = pm.__promo_banner__ as Partial<PromoBannerConfig> | undefined;
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PROMO_BANNER };
  }
  return {
    enabled: parsePromoEnabledFlag(raw.enabled),
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : DEFAULT_PROMO_BANNER.title,
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle.trim() : DEFAULT_PROMO_BANNER.subtitle,
    cta_label:
      typeof raw.cta_label === 'string' && raw.cta_label.trim()
        ? raw.cta_label.trim()
        : DEFAULT_PROMO_BANNER.cta_label,
    ends_at: typeof raw.ends_at === 'string' ? raw.ends_at.trim() : '',
  };
}

export const PROMO_MARQUEE_MODE_SPEC_KEY = '__promo_marquee_mode__';
export const PROMO_MARQUEE_TEXT_SPEC_KEY = '__promo_marquee_text__';

export const PROMO_MARQUEE_DURATION_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: 'دائم (لا يختفي أبداً)' },
  { value: 60, label: 'دقيقة واحدة (60 ثانية)' },
  { value: 120, label: 'دقيقتان' },
  { value: 300, label: '5 دقائق' },
  { value: 600, label: '10 دقائق' },
  { value: 900, label: '15 دقيقة' },
  { value: 1800, label: '30 دقيقة' },
  { value: 3600, label: '60 دقيقة' },
];

export const DEFAULT_PROMO_MARQUEE: PromoMarqueeConfig = {
  enabled: true,
  phrases: [
    'شحن سريع لجميع محافظات مصر',
    'منتجات أصلية بضمان معتمد',
    'عروض حصرية لفترة محدودة',
    'دفع آمن عند الاستلام أو أونلاين',
  ],
  speed_seconds: 28,
  visibility_mode: 'permanent',
  duration_seconds: 0,
};

export function parsePromoMarqueeLines(raw: string): string[] {
  return String(raw || '')
    .split(/[\n|]+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function extractPromoMarqueeConfig(
  settings: StoreSettings | null | undefined
): PromoMarqueeConfig {
  const pm = (settings?.payment_methods ?? {}) as Record<string, unknown>;
  const raw = pm.__promo_marquee__ as Partial<PromoMarqueeConfig> | undefined;
  if (!raw || typeof raw !== 'object') {
    return {
      enabled: DEFAULT_PROMO_MARQUEE.enabled,
      phrases: [...DEFAULT_PROMO_MARQUEE.phrases],
      speed_seconds: DEFAULT_PROMO_MARQUEE.speed_seconds,
      visibility_mode: 'permanent',
      duration_seconds: 0,
    };
  }
  const enabled = parsePromoEnabledFlag(raw.enabled);
  const parsedFromArray = Array.isArray(raw.phrases)
    ? raw.phrases.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  const parsedFromText =
    typeof (raw as { text?: unknown }).text === 'string'
      ? parsePromoMarqueeLines(String((raw as { text?: unknown }).text))
      : [];
  const phrases =
    parsedFromArray.length > 0
      ? parsedFromArray
      : parsedFromText.length > 0
        ? parsedFromText
        : enabled
          ? [...DEFAULT_PROMO_MARQUEE.phrases]
          : [];
  const speedNum = Number(raw.speed_seconds ?? (raw as { speed?: unknown }).speed);
  const rawDuration = Math.round(Number(raw.duration_seconds));
  const isTimed =
    raw.visibility_mode === 'timed' &&
    Number.isFinite(rawDuration) &&
    PROMO_MARQUEE_DURATION_OPTIONS.some((opt) => opt.value > 0 && opt.value === rawDuration);
  const visibilityMode: PromoMarqueeVisibilityMode = isTimed ? 'timed' : 'permanent';
  const durationSeconds = isTimed ? rawDuration : 0;

  return {
    enabled,
    phrases,
    speed_seconds:
      Number.isFinite(speedNum) && speedNum >= 12 && speedNum <= 90
        ? Math.round(speedNum)
        : DEFAULT_PROMO_MARQUEE.speed_seconds,
    visibility_mode: visibilityMode,
    duration_seconds: durationSeconds,
  };
}

export function extractProductPromoMarquee(
  product: Pick<Product, 'extra_specs'> | null | undefined
): ProductPromoMarqueeConfig {
  const rawSpecs = product?.extra_specs;
  let modeRaw = '';
  let textRaw = '';

  if (Array.isArray(rawSpecs)) {
    for (const item of rawSpecs) {
      if (!item || typeof item !== 'object') continue;
      if (item.key === PROMO_MARQUEE_MODE_SPEC_KEY) modeRaw = String(item.value ?? '').trim();
      if (item.key === PROMO_MARQUEE_TEXT_SPEC_KEY) textRaw = String(item.value ?? '').trim();
    }
  } else if (rawSpecs && typeof rawSpecs === 'object') {
    const rec = rawSpecs as Record<string, unknown>;
    modeRaw = String(rec[PROMO_MARQUEE_MODE_SPEC_KEY] ?? '').trim();
    textRaw = String(rec[PROMO_MARQUEE_TEXT_SPEC_KEY] ?? '').trim();
  }

  let mode: ProductPromoMarqueeMode = 'global';
  if (modeRaw === 'custom' || modeRaw === 'hidden' || modeRaw === 'global') {
    mode = modeRaw;
  } else if (textRaw) {
    mode = 'custom';
  }
  return { mode, text: textRaw };
}

export const STORE_CATEGORIES: Category[] = [
  {
    id: 'vacuums',
    slug: 'vacuums',
    name: 'المكانس الكهربائية',
    icon_name: 'wind',
    accent_color: '#4A1525',
    tagline: 'مكانس قوية وعملية لكل بيت',
    sort_order: 1,
    is_active: true,
  },
  {
    id: 'coffee-makers',
    slug: 'coffee-makers',
    name: 'مكن القهوة',
    icon_name: 'coffee',
    accent_color: '#D97706',
    tagline: 'ماكينات قهوة وإسبريسو أصلية',
    sort_order: 2,
    is_active: true,
  },
  {
    id: 'steamers',
    slug: 'steamers',
    name: 'أجهزة البخار',
    icon_name: 'sparkles',
    accent_color: '#6B1D34',
    tagline: 'مكاوي وأجهزة تنظيف بالبخار',
    sort_order: 3,
    is_active: true,
  },
  {
    id: 'air-fryers',
    slug: 'air-fryers',
    name: 'القلايات',
    icon_name: 'flame',
    accent_color: '#EA580C',
    tagline: 'قلايات هوائية صحية وموفرة',
    sort_order: 4,
    is_active: true,
  },
  {
    id: 'pressure-cookers',
    slug: 'pressure-cookers',
    name: 'حلل الضغط',
    icon_name: 'utensils',
    accent_color: '#B45309',
    tagline: 'حلل ضغط كهربائية وآمنة',
    sort_order: 5,
    is_active: true,
  },
  {
    id: 'food-processors',
    slug: 'food-processors',
    name: 'عجان خلاط كبة محضر طعام',
    icon_name: 'kitchen',
    accent_color: '#881337',
    tagline: 'عجانات وخلاطات وكبات ومحضرات طعام',
    sort_order: 6,
    is_active: true,
  },
];

export function resolveStoreCategories(dbCategories: Category[]): Category[] {
  return STORE_CATEGORIES.map((canonical) => {
    const targetName = normalizeArabicText(canonical.name);
    const targetSlug = canonical.slug.toLowerCase();
    const matched = dbCategories.find((c) => {
      if (c.is_active === false) return false;
      const slug = (c.slug || '').trim().toLowerCase();
      const name = normalizeArabicText(c.name || '');
      return slug === targetSlug || name === targetName;
    });
    if (matched) {
      return {
        ...canonical,
        ...matched,
        name: canonical.name,
        sort_order: canonical.sort_order,
        is_active: true,
      };
    }
    return canonical;
  });
}

export function isValidHttpsImageUrl(raw: string | null | undefined): boolean {
  const url = (raw || '').trim();
  if (!url) return false;
  if (url.startsWith('data:') || url.startsWith('blob:')) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function isImgbbHttpsUrl(raw: string | null | undefined): boolean {
  if (!isValidHttpsImageUrl(raw)) return false;
  try {
    const host = new URL((raw || '').trim()).hostname.toLowerCase();
    return host === 'i.ibb.co' || host.endsWith('.ibb.co');
  } catch {
    return false;
  }
}

export function getCategoryCardImageUrl(
  category: Category,
  overrides: Record<string, string>
): string {
  // Strict priority: Supabase categories.image_url first, then store_settings overrides.
  // Reject data:/blob:/http:// to avoid mixed-content or broken base64 images.
  const candidates = [
    category.image_url || '',
    overrides[category.id] || '',
    overrides[category.slug] || '',
  ];
  for (const raw of candidates) {
    const url = raw.trim();
    if (!url) continue;
    if (url.startsWith('data:') || url.startsWith('blob:')) continue;
    if (isValidHttpsImageUrl(url) || url.startsWith('/')) {
      return url;
    }
  }
  return '';
}

export function getPaymentMethodConfig(
  settings: StoreSettings | null | undefined,
  key: PaymentMethodKey
): PaymentMethodConfig {
  const defaults = getDefaultPaymentMethods();
  const pm = (settings?.payment_methods ?? {}) as Record<string, unknown>;
  const rawEntry = pm[key];
  const current =
    rawEntry && typeof rawEntry === 'object' && !Array.isArray(rawEntry)
      ? (rawEntry as Partial<PaymentMethodConfig>)
      : {};
  const rawEnabled = (current as Record<string, unknown>).enabled;
  return {
    ...defaults[key],
    ...current,
    enabled:
      rawEnabled === false || rawEnabled === 'false' || rawEnabled === 0
        ? false
        : rawEnabled === true || rawEnabled === 'true' || rawEnabled === 1
        ? true
        : defaults[key].enabled,
  };
}

export function normalizePaymentMethodKey(
  raw: unknown
): 'cod' | 'instapay' | 'vodafone_cash' | 'kashier' | null {
  if (typeof raw !== 'string') return null;
  const cleaned = normalizeArabicText(raw)
    .replace(/[\s\-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  if (
    cleaned === 'cod' ||
    cleaned === 'cash' ||
    cleaned === 'cash_on_delivery' ||
    cleaned === 'الدفع_عند_الاستلام' ||
    cleaned === 'عند_الاستلام'
  ) {
    return 'cod';
  }
  if (
    cleaned === 'instapay' ||
    cleaned === 'insta_pay' ||
    cleaned === 'انستا_باي' ||
    cleaned === 'انستاباي'
  ) {
    return 'instapay';
  }
  if (
    cleaned === 'vodafone_cash' ||
    cleaned === 'vodafone' ||
    cleaned === 'vf_cash' ||
    cleaned === 'فودافون_كاش' ||
    cleaned === 'فودافون'
  ) {
    return 'vodafone_cash';
  }
  if (cleaned === 'kashier' || cleaned === 'كاشير') {
    return 'kashier';
  }
  return null;
}
