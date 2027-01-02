export type PaymentMethodKey =
  | 'cod'
  | 'instapay'
  | 'vodafone_cash'
  | 'kashier'
  | 'easycash'
  | 'easykash_cards'
  | 'easykash_wallets'
  | 'easykash_installments';

export type EasyKashGroupKey =
  | 'bank_cards'
  | 'apple_pay'
  | 'meeza'
  | 'wallets'
  | 'installments';

export type EasyKashOptionId =
  | 'card'
  | 'cards'
  | 'apple_pay'
  | 'meeza'
  | 'mobile_wallets'
  | 'fawry'
  | 'aman_cash'
  | 'valu_direct'
  | 'valu'
  | 'souhoola'
  | 'aman_installments'
  | 'klivvr'
  | 'tru'
  | 'contact'
  | 'nbe_12m'
  | 'nbe_18m'
  | 'unified';

export interface PaymentMethodConfig {
  enabled: boolean;
  label: string;
  instructions?: string;
  account_name?: string;
  account_number?: string;
  payment_link?: string;
  badge?: string;
  badge_enabled?: boolean;
  api_key?: string;
  merchant_code?: string;
  installment_min_amount?: number | string;
  installment_min_amounts?: Record<string, number | string>;
  group_badges?: Partial<Record<EasyKashGroupKey, string>>;
  enabled_options?: Partial<Record<string, boolean>>;
  option_labels?: Partial<Record<string, string>>;
  merchant_id?: string;
  mode?: 'test' | 'live';
  customer_instructions?: string;
  key_note?: string;
}

export interface HeaderBannersConfig {
  slot_1: string;
  slot_2: string;
  slot_3: string;
  __initialized_empty__?: boolean;
}

export interface PromoBannerConfig {
  enabled: boolean;
  title: string;
  subtitle: string;
  cta_label: string;
  ends_at: string;
}

export type PromoMarqueeVisibilityMode = 'permanent' | 'timed';

export interface PromoMarqueeConfig {
  enabled: boolean;
  phrases: string[];
  speed_seconds?: number;
  visibility_mode?: PromoMarqueeVisibilityMode;
  duration_seconds?: number;
}

export type ProductPromoMarqueeMode = 'global' | 'custom' | 'hidden';

export interface ProductPromoMarqueeConfig {
  mode: ProductPromoMarqueeMode;
  text: string;
}

export interface PromoCodeEntry {
  id: string;
  code: string;
  is_active: boolean;
  created_at?: string;
  expires_at?: string | null;
}

export interface PromoDiscountTier {
  id: string;
  percent: number;
  discount_type?: 'percent' | 'fixed';
  amount?: number;
  min_order?: number | null;
  expires_at?: string | null;
  is_active: boolean;
  codes: PromoCodeEntry[];
}

export interface PromoCodesConfig {
  tiers: PromoDiscountTier[];
}

export interface StaffCodeEntry {
  staff_id: string;
  full_name: string;
  employee_code: string;
  is_active: boolean;
}

export interface StoreSettings {
  id: number;
  store_name: string;
  brand_subtitle: string;
  hero_welcome_text: string;
  logo_url: string;
  header_banner_url: string;
  header_banners?: HeaderBannersConfig;
  address: string;
  whatsapp_number: string;
  whatsapp_intl: string;
  facebook_url: string;
  instagram_url: string;
  free_shipping_enabled: boolean;
  free_shipping_threshold: number;
  payment_methods: Record<string, PaymentMethodConfig | HeaderBannersConfig | unknown>;
  updated_at?: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  icon_name?: string | null;
  image_url?: string | null;
  tagline?: string | null;
  accent_color?: string | null;
  show_in_hero?: boolean;
  sort_order?: number;
  is_active?: boolean;
  created_at?: string;
}

export interface Branch {
  id: string;
  category_id: string | null;
  name: string;
  image_url?: string | null;
  sort_order?: number;
  is_active?: boolean;
  created_at?: string;
}

export interface ProductVariant {
  id: string;
  size_or_capacity?: string;
  dimensions?: string;
  color?: string;
  material?: string;
  label?: string;
  sale_price?: number;
  before_discount_price?: number;
}

export interface ProductSpecItem {
  key: string;
  value: string;
}

export interface Product {
  id: string;
  product_code?: string | null;
  name: string;
  description?: string | null;
  category_id?: string | null;
  branch_id?: string | null;
  sale_price: number;
  compare_at_price?: number | null;
  stock_quantity: number;
  warranty?: string | null;
  images?: string[] | string | null;
  extra_specs?: Record<string, string | number | boolean | null> | ProductSpecItem[] | null;
  is_featured?: boolean;
  is_active?: boolean;
  sort_order?: number;
  created_at?: string;
  updated_at?: string;
}

export interface Offer {
  id: string;
  title: string;
  description?: string | null;
  discount_type: 'percentage' | 'fixed_price';
  discount_value: number;
  target_type: 'products' | 'category' | 'branch' | 'all';
  target_ids: string[] | string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface Governorate {
  id: string;
  name: string;
  shipping_fee: number;
  is_active: boolean;
  sort_order?: number;
}

export interface StorePulse {
  key: string;
  seq: number;
  updated_at: string;
}

export interface EffectivePriceResult {
  basePrice: number;
  compareAtPrice: number | null;
  finalPrice: number;
  discountAmount: number;
  discountPercent: number;
  appliedOffer: Offer | null;
  variantLabel: string | null;
  hasDiscount: boolean;
}

export interface CartItem {
  key: string; // productId + variantId
  product: Product;
  variant: ProductVariant | null;
  quantity: number;
}

export type OrderStatus = 'new' | 'preparing' | 'shipped' | 'delivered' | 'cancelled';

export interface OrderItem {
  id?: string;
  order_id?: string;
  product_id?: string;
  product_code?: string;
  product_name: string;
  variant_label?: string | null;
  quantity: number;
  unit_price: number;
  original_price?: number | null;
  cost_unit_price?: number | null;
  line_total: number;
}

export interface Order {
  id: string;
  order_number?: number;
  invoice_code?: string;
  customer_name: string;
  customer_phone: string;
  customer_phone_2?: string | null;
  governorate_id?: string | null;
  governorate_name?: string | null;
  address?: string | null;
  notes?: string | null;
  payment_method: PaymentMethodKey | string;
  payment_channel?: string | null;
  payment_provider?: string | null;
  payment_status?: 'pending' | 'paid' | 'failed' | string | null;
  payment_reference?: string | null;
  payment_customer_ref?: string | null;
  payment_voucher?: string | null;
  payment_paid_at?: string | null;
  subtotal: number;
  discount_total?: number;
  shipping_fee: number;
  total_amount: number;
  status: OrderStatus;
  stock_deducted?: boolean;
  promo_code?: string | null;
  promo_percent?: number | null;
  promo_discount_amount?: number | null;
  employee_code?: string | null;
  staff_id?: string | null;
  staff_name?: string | null;
  created_at: string;
  updated_at?: string;
  items?: OrderItem[];
}

export interface Expense {
  id: string;
  title: string;
  category?: string | null;
  amount: number;
  expense_date: string;
  notes?: string | null;
  created_at?: string;
}

export interface ActivityLog {
  id: string;
  actor_type?: string | null;
  actor_name?: string | null;
  action: string;
  entity_type?: string | null;
  entity_id?: string | null;
  details?: Record<string, unknown> | string | null;
  is_read?: boolean;
  created_at: string;
}

export type PermissionKey =
  | 'all'
  | 'categories'
  | 'branches'
  | 'products'
  | 'offers'
  | 'orders'
  | 'shipping'
  | 'expenses'
  | 'reports'
  | 'staff'
  | 'logs'
  | 'settings';

export type StaffPermissions = Partial<Record<PermissionKey, boolean>> | PermissionKey[];

export interface StaffMember {
  id: string;
  full_name: string;
  phone: string;
  employee_code?: string | null;
  role?: string | null;
  permissions: StaffPermissions;
  is_active: boolean;
  created_at?: string;
  last_login_at?: string | null;
}

export interface AuthSession {
  token: string;
  actor_type: 'admin' | 'staff';
  actor_name: string;
  staff_id?: string | null;
  permissions: PermissionKey[];
  expires_at?: string | null;
}

export interface CatalogSnapshot {
  pulse: number;
  updatedAt: string;
  settings: StoreSettings;
  categories: Category[];
  branches: Branch[];
  products: Product[];
  offers: Offer[];
  governorates: Governorate[];
}
