import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';

const BNPL_ALLOWLIST = [17, 21, 22, 23, 24, 25, 29, 32, 33, 34];
const EXCLUDED_OPTION_IDS = [8]; // Always exclude NBE 6-Month Installments
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const EXPORT_BUCKET = 'store-catalog-exports';
const EXPORT_OBJECT = 'products-master.xlsx';

export interface HandlerResult {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  rawBuffer?: Buffer;
}

function getSupabaseAdmin(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !serviceKey) {
    throw new Error('Server Supabase credentials are not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function parseIntList(raw: string | undefined, fallback: number[] = []): number[] {
  if (!raw || !raw.trim()) return fallback;
  const parsed = raw
    .split(/[,\s]+/)
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0 && !EXCLUDED_OPTION_IDS.includes(n));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : fallback;
}

export function resolveEasyKashPaymentOptions(channelRaw: string | undefined | null): {
  bucket: string;
  paymentOptions: number[];
  isInstallmentBucket: boolean;
} {
  const channel = String(channelRaw || 'unified').trim().toLowerCase();
  const nbe12m = parseIntList(process.env.EASYKASH_NBE_12M_OPTIONS, [9]);
  const nbe18m = parseIntList(process.env.EASYKASH_NBE_18M_OPTIONS, [10]);
  const bnplEnv = parseIntList(process.env.EASYKASH_BNPL_INSTALLMENT_OPTIONS, []);
  const bnplOptions = bnplEnv.filter((id) => BNPL_ALLOWLIST.includes(id));

  if (channel === 'card' || channel === 'pay_by_card' || channel === 'apple_pay') {
    return { bucket: channel, paymentOptions: [2], isInstallmentBucket: false };
  }
  if (channel === 'cards') {
    return { bucket: 'cards', paymentOptions: [2, 31, 6], isInstallmentBucket: false };
  }
  if (channel === 'bank' || channel === 'meeza') {
    return { bucket: 'meeza', paymentOptions: [6], isInstallmentBucket: false };
  }
  if (channel === 'wallet' || channel === 'mobile_wallets') {
    return { bucket: 'mobile_wallets', paymentOptions: [4, 5], isInstallmentBucket: false };
  }
  if (channel === 'fawry' || channel === 'cash') {
    return { bucket: 'fawry', paymentOptions: [5], isInstallmentBucket: false };
  }
  if (channel === 'aman_cash') {
    return { bucket: 'aman_cash', paymentOptions: [1], isInstallmentBucket: false };
  }
  if (channel === 'contact') {
    return { bucket: 'contact', paymentOptions: [], isInstallmentBucket: true };
  }
  if (channel === 'nbe_12m') {
    return { bucket: 'nbe_12m', paymentOptions: nbe12m, isInstallmentBucket: true };
  }
  if (channel === 'nbe_18m') {
    return { bucket: 'nbe_18m', paymentOptions: nbe18m, isInstallmentBucket: true };
  }
  if (
    ['installments', 'valu', 'valu_direct', 'aman_installments', 'souhoola', 'klivvr', 'tru'].includes(
      channel
    )
  ) {
    return {
      bucket: 'bnpl_installments',
      paymentOptions: bnplOptions,
      isInstallmentBucket: true,
    };
  }

  const unified = Array.from(new Set([1, 2, 4, 5, 6, ...nbe12m, ...nbe18m, ...bnplOptions])).filter(
    (id) => !EXCLUDED_OPTION_IDS.includes(id)
  );
  return { bucket: 'unified', paymentOptions: unified, isInstallmentBucket: false };
}

function isAllowedEasyKashRedirect(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'easykash.net' || host.endsWith('.easykash.net');
  } catch {
    return false;
  }
}

function isValidUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
}

function getSiteOrigin(fallbackOrigin?: string): string {
  const configured = (
    process.env.SITE_URL ||
    process.env.VITE_SITE_URL ||
    process.env.APP_URL ||
    fallbackOrigin ||
    ''
  ).trim();
  if (!configured) return 'http://localhost:3000';
  return configured.replace(/\/+$/, '');
}

function extractPermissionsFromValue(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (raw && typeof raw === 'object') {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([, v]) => Boolean(v))
      .map(([k]) => k);
  }
  return [];
}

function isPermissionDeniedDbError(err: { code?: string | null; message?: string | null }): boolean {
  const code = String(err.code || '').trim();
  const msg = String(err.message || '').toLowerCase();
  if (
    msg.includes('permission denied for function') ||
    msg.includes('permission denied for table') ||
    msg.includes('permission denied for relation') ||
    msg.includes('permission denied for schema')
  ) {
    return false;
  }
  const hasSessionWords =
    msg.includes('جلسة') ||
    msg.includes('انتهت') ||
    msg.includes('session') ||
    msg.includes('token') ||
    msg.includes('expired');
  if (hasSessionWords) return false;
  return (
    code === '42501' ||
    (code === 'P0001' &&
      (msg.includes('ليس لديك') ||
        msg.includes('غير مصرح') ||
        msg.includes('غير مسموح') ||
        msg.includes('permission') ||
        msg.includes('forbidden') ||
        msg.includes('not allowed') ||
        msg.includes('access denied') ||
        msg.includes('unauthorized')))
  );
}

function isInvalidSessionDbError(err: { code?: string | null; message?: string | null }): boolean {
  const code = String(err.code || '').trim();
  const msg = String(err.message || '').toLowerCase();
  if (isPermissionDeniedDbError(err)) return false;
  return (
    code === '28000' ||
    (code === 'P0001' &&
      (msg.includes('جلسة') ||
        msg.includes('انتهت') ||
        msg.includes('session') ||
        msg.includes('token') ||
        msg.includes('expired') ||
        msg.includes('invalid')))
  );
}

function getSupabaseVerifyFallbackClient(): SupabaseClient | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const READONLY_VERIFY_RPC_MAP: Record<string, string> = {
  staff: 'admin_get_staff',
  products: 'admin_get_products',
  orders: 'admin_get_orders',
  expenses: 'admin_get_expenses',
  logs: 'admin_get_activity_logs',
};

const READONLY_VERIFY_RPCS = [
  'admin_get_staff',
  'admin_get_products',
  'admin_get_orders',
  'admin_get_expenses',
  'admin_get_activity_logs',
];

function extractRpcBodyError(data: unknown): { code?: string | null; message?: string | null } | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const obj = data as Record<string, unknown>;
  if (obj.ok === false || obj.valid === false || obj.success === false) {
    return {
      code: obj.code ? String(obj.code) : 'P0001',
      message: String(obj.error || obj.message || 'Invalid session'),
    };
  }
  if (typeof obj.error === 'string' && obj.error.trim()) {
    return {
      code: obj.code ? String(obj.code) : 'P0001',
      message: obj.error.trim(),
    };
  }
  return null;
}

async function verifySessionViaReadOnlyRpcs(
  sb: SupabaseClient,
  token: string,
  requiredPermission?: string
): Promise<{ ok: true; actorType: string; actorName: string; permissions: string[] } | HandlerResult | null> {
  const rpcsToTry = requiredPermission
    ? READONLY_VERIFY_RPC_MAP[requiredPermission]
      ? [READONLY_VERIFY_RPC_MAP[requiredPermission]]
      : []
    : READONLY_VERIFY_RPCS;

  if (rpcsToTry.length === 0) return null;

  let sawPermissionDenied = false;
  let lastError: { code?: string | null; message?: string | null } | null = null;

  for (const rpcName of rpcsToTry) {
    try {
      const { data, error } = await sb.rpc(rpcName, { p_token: token });
      const bodyErr = error ? null : extractRpcBodyError(data);
      const effectiveErr = error || bodyErr;

      if (effectiveErr) {
        if (isInvalidSessionDbError(effectiveErr)) {
          return { status: 401, body: { error: 'انتهت الجلسة، يرجى تسجيل الدخول مجدداً' } };
        }
        if (isPermissionDeniedDbError(effectiveErr)) {
          sawPermissionDenied = true;
          continue;
        }
        lastError = effectiveErr;
        console.warn(`[verifyAdminSession] ${rpcName} error:`, effectiveErr.code, effectiveErr.message);
        continue;
      }

      const granted = requiredPermission ? [requiredPermission] : ['verified'];
      return {
        ok: true,
        actorType: rpcName === 'admin_get_staff' ? 'admin' : 'staff',
        actorName: rpcName === 'admin_get_staff' ? 'Admin' : 'Staff',
        permissions: granted,
      };
    } catch (err) {
      lastError = { code: 'RPC_EXCEPTION', message: (err as Error).message };
      console.warn(`[verifyAdminSession] ${rpcName} exception:`, (err as Error).message);
    }
  }

  if (sawPermissionDenied) {
    return { status: 403, body: { error: 'ليس لديك صلاحية تنفيذ هذا الإجراء' } };
  }
  if (lastError) {
    return {
      status: 503,
      body: {
        error: `تعذر التحقق من الجلسة على الخادم (${lastError.code || 'DB_ERROR'}: ${lastError.message || 'خطأ في قاعدة البيانات'})`,
      },
    };
  }
  return null;
}

export async function verifyAdminSession(
  authHeader: string | undefined,
  requiredPermission?: string
): Promise<{ ok: true; actorType: string; actorName: string; permissions: string[] } | HandlerResult> {
  if (!authHeader || !/^Bearer\s+/i.test(authHeader.trim())) {
    return { status: 401, body: { error: 'مطلوب تسجيل الدخول كمدير' } };
  }
  const token = authHeader.trim().replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length < 16) {
    return { status: 401, body: { error: 'جلسة غير صالحة' } };
  }

  let sb: SupabaseClient;
  try {
    sb = getSupabaseAdmin();
  } catch {
    const fallbackClient = getSupabaseVerifyFallbackClient();
    if (!fallbackClient) {
      return { status: 503, body: { error: 'إعدادات قاعدة البيانات على الخادم غير مكتملة' } };
    }
    const fallbackAuth = await verifySessionViaReadOnlyRpcs(
      fallbackClient,
      token,
      requiredPermission
    );
    if (fallbackAuth) return fallbackAuth;
    return { status: 503, body: { error: 'إعدادات قاعدة البيانات على الخادم غير مكتملة' } };
  }

  let session: Record<string, unknown> | null = null;
  let scalarVerified = false;
  let lastDbError: { code?: string | null; message?: string | null } | null = null;

  // 1. Primary lookup via Supabase SECURITY DEFINER verify_session RPC (matches DB hashing/expiry logic)
  try {
    const { data: rpcData, error: rpcErr } = await sb.rpc('verify_session', { p_token: token });
    if (rpcErr) {
      if (isInvalidSessionDbError(rpcErr)) {
        return { status: 401, body: { error: 'انتهت الجلسة، يرجى تسجيل الدخول مجدداً' } };
      }
      lastDbError = rpcErr;
      console.warn('[verifyAdminSession] verify_session RPC fallback:', rpcErr.code, rpcErr.message);
    } else if (rpcData !== null && rpcData !== undefined) {
      const candidate = Array.isArray(rpcData) ? rpcData[0] : rpcData;
      if (candidate === false) {
        return { status: 401, body: { error: 'انتهت الجلسة، يرجى تسجيل الدخول مجدداً' } };
      }
      if (candidate === true) {
        scalarVerified = true;
      } else if (typeof candidate === 'string' && candidate.trim().length > 0) {
        scalarVerified = true;
      } else if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
        scalarVerified = true;
      } else if (candidate && typeof candidate === 'object') {
        const obj = candidate as Record<string, unknown>;
        if (obj.ok === false || obj.valid === false) {
          return { status: 401, body: { error: 'انتهت الجلسة، يرجى تسجيل الدخول مجدداً' } };
        }
        session = obj;
      }
    }
  } catch (err) {
    lastDbError = { code: 'RPC_EXCEPTION', message: (err as Error).message };
    console.warn('[verifyAdminSession] verify_session call failed:', (err as Error).message);
  }

  // 2. Direct auth_sessions lookup supporting token, token_hash (sha256 hex), and session_token schemas
  if (!session) {
    const tokenHash = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
    const candidates: { column: string; value: string }[] = [
      { column: 'token', value: token },
      { column: 'token_hash', value: tokenHash },
      { column: 'session_token', value: token },
    ];

    let hadSuccessfulQuery = false;
    for (const c of candidates) {
      const { data: row, error } = await sb
        .from('auth_sessions')
        .select('*')
        .eq(c.column, c.value)
        .maybeSingle();

      if (error) {
        if (error.code === '42703') {
          // Column does not exist on this schema; try the next column name
          continue;
        }
        lastDbError = error;
        console.error('[verifyAdminSession] auth_sessions query error:', error.code, error.message);
        continue;
      }

      hadSuccessfulQuery = true;
      if (row && typeof row === 'object') {
        session = row as Record<string, unknown>;
        lastDbError = null;
        break;
      }
    }

    if (!session) {
      // Scalar true/id from verify_session is enough when no specific permission is requested
      if (scalarVerified && !requiredPermission) {
        return { ok: true, actorType: 'verified', actorName: 'Admin', permissions: ['verified'] };
      }

      // 3. Authoritative fallback via existing SECURITY DEFINER read-only RPCs
      // (uses Postgres's own exact session hash, expiry, revocation, and permission checks)
      const rpcFallback = await verifySessionViaReadOnlyRpcs(sb, token, requiredPermission);
      if (rpcFallback) return rpcFallback;

      if (!hadSuccessfulQuery && lastDbError) {
        return {
          status: 503,
          body: {
            error: `تعذر التحقق من الجلسة على الخادم (${lastDbError.code || 'DB_ERROR'}: ${lastDbError.message || 'خطأ في قاعدة البيانات'})`,
          },
        };
      }
      return { status: 401, body: { error: 'انتهت الجلسة، يرجى تسجيل الدخول مجدداً' } };
    }
  }

  if (session.revoked_at || session.is_revoked === true || session.is_active === false) {
    return { status: 401, body: { error: 'انتهت الجلسة، يرجى تسجيل الدخول مجدداً' } };
  }

  if (session.expires_at && Date.parse(String(session.expires_at)) < Date.now()) {
    return { status: 401, body: { error: 'انتهت صلاحية الجلسة' } };
  }

  const actorType = String(session.actor_type || session.role || 'admin').toLowerCase();
  const actorName = String(session.actor_name || session.full_name || 'Admin');
  let permissions: string[] = extractPermissionsFromValue(session.permissions);

  if (actorType === 'admin' || actorType === 'owner' || actorType === 'super_admin') {
    permissions = ['all'];
  } else if (session.staff_id) {
    const { data: staff, error: staffErr } = await sb
      .from('staff_accounts')
      .select('id, is_active, permissions, full_name')
      .eq('id', session.staff_id)
      .maybeSingle();

    if (staffErr) {
      console.error('[verifyAdminSession] staff_accounts lookup error:', staffErr.code, staffErr.message);
      return { status: 503, body: { error: 'تعذر التحقق من صلاحيات الموظف حالياً' } };
    }
    if (!staff || staff.is_active === false) {
      return { status: 403, body: { error: 'حساب الموظف غير نشط' } };
    }
    permissions = extractPermissionsFromValue(staff.permissions);
  }

  if (
    requiredPermission &&
    !permissions.includes('all') &&
    !permissions.includes(requiredPermission)
  ) {
    return { status: 403, body: { error: 'ليس لديك صلاحية تنفيذ هذا الإجراء' } };
  }

  return { ok: true, actorType, actorName, permissions };
}

export async function handleEasyKashInitiate(
  body: Record<string, unknown>,
  requestOrigin?: string
): Promise<HandlerResult> {
  const orderId = String(body.orderId || '').trim();
  const channel = String(body.channel || body.paymentChannel || 'unified').trim();

  if (!orderId || !isValidUuid(orderId)) {
    return { status: 400, body: { error: 'معرّف الطلب غير صالح' } };
  }

  const apiKey = (process.env.EASYKASH_API_KEY || '').trim();
  if (!apiKey) {
    return { status: 503, body: { error: 'بوابة إيزي كاش غير مفعّلة على الخادم حالياً' } };
  }

  let sb: SupabaseClient;
  try {
    sb = getSupabaseAdmin();
  } catch (err) {
    console.error('[easykash/initiate] supabase config missing:', (err as Error).message);
    return { status: 503, body: { error: 'إعدادات قاعدة البيانات غير مكتملة على الخادم' } };
  }

  const { data: order, error: orderErr } = await sb
    .from('orders')
    .select('*')
    .eq('id', orderId)
    .maybeSingle();

  if (orderErr || !order) {
    return { status: 404, body: { error: 'الطلب غير موجود' } };
  }

  if (String(order.payment_method || '').toLowerCase() !== 'easycash') {
    return { status: 400, body: { error: 'هذا الطلب غير مخصص للدفع عبر إيزي كاش' } };
  }

  if (String(order.payment_status || '').toLowerCase() === 'paid') {
    return { status: 409, body: { error: 'تم سداد هذا الطلب بالفعل' } };
  }

  const authoritativeAmount = Math.round(Number(order.total_amount || 0) * 100) / 100;
  if (!Number.isFinite(authoritativeAmount) || authoritativeAmount <= 0) {
    return { status: 400, body: { error: 'قيمة الطلب غير صالحة' } };
  }

  const { bucket, paymentOptions, isInstallmentBucket } = resolveEasyKashPaymentOptions(channel);
  const omitCashExpiryEnv = String(process.env.EASYKASH_TEST_OMIT_CASH_EXPIRY || '').toLowerCase();
  const omitCashExpiry =
    isInstallmentBucket && (omitCashExpiryEnv === '1' || omitCashExpiryEnv === 'true');

  const siteOrigin = getSiteOrigin(requestOrigin);
  const invoiceCode = encodeURIComponent(String(order.invoice_code || ''));
  const redirectUrl = `${siteOrigin}/?easykash_return=1&orderId=${encodeURIComponent(
    order.id
  )}&invoiceCode=${invoiceCode}`;

  const customerRef = String(order.order_number || order.id);
  const payload: Record<string, unknown> = {
    amount: authoritativeAmount,
    currency: 'EGP',
    paymentOptions,
    paymentOptionsExcluded: EXCLUDED_OPTION_IDS,
    name: String(order.customer_name || 'Customer').slice(0, 80),
    email: 'customer@ayasalahgallery.store',
    mobile: String(order.customer_phone || '01555089792').replace(/[^\d]/g, '').slice(0, 15),
    redirectUrl,
    customerReference: customerRef,
  };
  if (!omitCashExpiry) {
    payload.cashExpiry = 24;
  }

  console.info('[easykash/initiate] channel dispatch', {
    orderNumber: order.order_number ?? null,
    bucket,
    optionsCount: paymentOptions.length,
    excludedCount: EXCLUDED_OPTION_IDS.length,
    omittedCashExpiry: omitCashExpiry,
  });

  let gatewayRes: Response;
  let gatewayJson: Record<string, unknown> = {};
  try {
    gatewayRes = await fetch('https://back.easykash.net/api/directpayv1/pay', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        authorization: apiKey,
      },
      body: JSON.stringify(payload),
    });
    gatewayJson = (await gatewayRes.json().catch(() => ({}))) as Record<string, unknown>;
  } catch (err) {
    console.error('[easykash/initiate] gateway fetch error:', (err as Error).message);
    return { status: 502, body: { error: 'تعذر الاتصال ببوابة الدفع إيزي كاش' } };
  }

  const returnedUrl = String(gatewayJson.redirectUrl || gatewayJson.redirect_url || '').trim();
  if (!gatewayRes.ok || !returnedUrl || !isAllowedEasyKashRedirect(returnedUrl)) {
    return {
      status: 502,
      body: {
        error: String(gatewayJson.message || 'رفضت بوابة إيزي كاش إنشاء رابط الدفع'),
      },
    };
  }

  const paymentReference = String(
    gatewayJson.easykashRef || gatewayJson.reference || gatewayJson.voucher || ''
  ).trim();

  await sb
    .from('orders')
    .update({
      payment_provider: 'easykash',
      payment_channel: channel === 'valu_direct' ? 'valu' : channel,
      payment_status: 'pending',
      payment_reference: paymentReference || order.payment_reference || null,
      payment_customer_ref: customerRef,
      updated_at: new Date().toISOString(),
    })
    .eq('id', order.id);

  return {
    status: 200,
    body: {
      redirectUrl: returnedUrl,
      paymentReference: paymentReference || null,
      customerReference: customerRef,
    },
  };
}

export async function handleEasyKashCallback(
  body: Record<string, unknown>
): Promise<HandlerResult> {
  const hmacSecret = (process.env.EASYKASH_HMAC_SECRET || '').trim();
  if (!hmacSecret) {
    return { status: 503, body: { error: 'EASYKASH_HMAC_SECRET is not configured' } };
  }

  const productCode = String(body.ProductCode ?? '');
  const amount = String(body.Amount ?? '');
  const productType = String(body.ProductType ?? '');
  const paymentMethod = String(body.PaymentMethod ?? '');
  const statusRaw = String(body.status ?? '');
  const easykashRef = String(body.easykashRef ?? '');
  const customerReference = String(body.customerReference ?? '');
  const receivedSignature = String(body.signatureHash ?? body.signature ?? '').trim().toLowerCase();

  if (!receivedSignature) {
    return { status: 401, body: { error: 'Missing webhook signature' } };
  }

  const canonical = `${productCode}${amount}${productType}${paymentMethod}${statusRaw}${easykashRef}${customerReference}`;
  const expectedHex = crypto
    .createHmac('sha512', hmacSecret)
    .update(canonical, 'utf8')
    .digest('hex')
    .toLowerCase();

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const receivedBuf = Buffer.from(receivedSignature, 'utf8');
  if (expectedBuf.length !== receivedBuf.length || !crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
    return { status: 401, body: { error: 'Invalid HMAC signature' } };
  }

  const sb = getSupabaseAdmin();

  // Order matching priority: order_number -> payment_customer_ref -> UUID id -> payment_reference
  let order: Record<string, unknown> | null = null;
  if (customerReference && /^\d+$/.test(customerReference)) {
    const { data } = await sb
      .from('orders')
      .select('*')
      .eq('order_number', Number(customerReference))
      .maybeSingle();
    order = data;
  }
  if (!order && customerReference) {
    const { data } = await sb
      .from('orders')
      .select('*')
      .eq('payment_customer_ref', customerReference)
      .maybeSingle();
    order = data;
  }
  if (!order && customerReference && isValidUuid(customerReference)) {
    const { data } = await sb.from('orders').select('*').eq('id', customerReference).maybeSingle();
    order = data;
  }
  if (!order && easykashRef) {
    const { data } = await sb
      .from('orders')
      .select('*')
      .eq('payment_reference', easykashRef)
      .maybeSingle();
    order = data;
  }

  if (!order) {
    return { status: 404, body: { error: 'Order not found for webhook' } };
  }

  const upperStatus = statusRaw.trim().toUpperCase();
  let mappedStatus: 'paid' | 'failed' | 'pending' = 'pending';
  if (['PAID', 'DELIVERED', 'SUCCESS'].includes(upperStatus)) {
    mappedStatus = 'paid';
  } else if (
    ['FAILED', 'CANCELED', 'CANCELLED', 'EXPIRED', 'DECLINED', 'REFUNDED', 'REJECTED'].includes(
      upperStatus
    )
  ) {
    mappedStatus = 'failed';
  }

  // Never downgrade paid back to pending
  const existingStatus = String(order.payment_status || '').toLowerCase();
  const finalStatus =
    existingStatus === 'paid' && mappedStatus === 'pending' ? 'paid' : mappedStatus;

  const updates: Record<string, unknown> = {
    payment_status: finalStatus,
    payment_provider: 'easykash',
    payment_reference: easykashRef || order.payment_reference || null,
    updated_at: new Date().toISOString(),
  };
  if (finalStatus === 'paid' && !order.payment_paid_at) {
    updates.payment_paid_at = new Date().toISOString();
  }

  await sb.from('orders').update(updates).eq('id', order.id);

  // Log webhook event (intentionally does NOT bump store_pulse)
  await sb.from('activity_logs').insert({
    actor_type: 'system',
    actor_name: 'EasyKash Webhook',
    action: `easykash_payment_${finalStatus}`,
    entity_type: 'order',
    entity_id: String(order.id),
    details: {
      order_number: order.order_number ?? null,
      invoice_code: order.invoice_code ?? null,
      payment_method: paymentMethod,
      gateway_status: upperStatus,
      mapped_status: finalStatus,
      easykash_ref: easykashRef || null,
    },
    is_read: false,
  });

  return { status: 200, body: { ok: true, status: finalStatus } };
}

export async function handleEasyKashStatus(query: {
  orderId?: string;
  invoiceCode?: string;
}): Promise<HandlerResult> {
  const orderId = String(query.orderId || '').trim();
  const invoiceCode = String(query.invoiceCode || '').trim();

  if (!orderId && !invoiceCode) {
    return { status: 400, body: { error: 'Missing orderId or invoiceCode' } };
  }

  let sb: SupabaseClient;
  try {
    sb = getSupabaseAdmin();
  } catch {
    return { status: 503, body: { error: 'إعدادات قاعدة البيانات غير مكتملة على الخادم' } };
  }

  let req = sb
    .from('orders')
    .select(
      'id, order_number, invoice_code, payment_status, payment_channel, payment_reference, payment_paid_at, total_amount'
    );

  if (orderId && isValidUuid(orderId)) {
    req = req.eq('id', orderId);
  } else if (invoiceCode) {
    req = req.eq('invoice_code', invoiceCode);
  } else {
    return { status: 400, body: { error: 'Invalid orderId format' } };
  }

  const { data: order, error } = await req.maybeSingle();
  if (error || !order) {
    return { status: 404, body: { error: 'الطلب غير موجود' } };
  }

  return {
    status: 200,
    body: {
      orderId: order.id,
      orderNumber: order.order_number,
      invoiceCode: order.invoice_code,
      paymentStatus: order.payment_status || 'pending',
      paymentChannel: order.payment_channel || null,
      paymentReference: order.payment_reference || null,
      paymentPaidAt: order.payment_paid_at || null,
      totalAmount: order.total_amount,
    },
  };
}

function hasValidImageMagicBytes(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return true;
  }
  // GIF: GIF8
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return true;
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return true;
  }
  return false;
}

export async function handleUploadImage(
  authHeader: string | undefined,
  body: Record<string, unknown>
): Promise<HandlerResult> {
  const auth = await verifyAdminSession(authHeader);
  if (!('ok' in auth)) return auth;

  const imgbbKey = (process.env.IMGBB_API_KEY || '').trim();
  if (!imgbbKey) {
    return { status: 503, body: { error: 'خدمة رفع الصور غير مهيأة على الخادم حالياً' } };
  }

  const rawBase64 = String(body.imageBase64 || '').replace(/^data:image\/[a-z+]+;base64,/i, '').trim();
  if (!rawBase64) {
    return { status: 400, body: { error: 'لم يتم إرسال بيانات الصورة' } };
  }

  const buf = Buffer.from(rawBase64, 'base64');
  if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
    return { status: 400, body: { error: 'حجم الصورة يتجاوز الحد المسموح (8 ميجابايت)' } };
  }
  if (!hasValidImageMagicBytes(buf)) {
    return { status: 400, body: { error: 'صيغة الملف غير مدعومة (مسموح JPG/PNG/WebP/GIF فقط)' } };
  }

  const form = new URLSearchParams();
  form.set('image', rawBase64);

  try {
    const res = await fetch(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(imgbbKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      data?: { url?: string; display_url?: string };
      error?: { message?: string };
    };
    const rawUrl = String(json.data?.display_url || json.data?.url || '').trim();
    if (!res.ok || !json.success || !rawUrl) {
      const upstreamMsg = String(json.error?.message || '').trim();
      const safeMsg =
        upstreamMsg && !/imgbb|ibb\.co/i.test(upstreamMsg)
          ? upstreamMsg
          : 'فشل رفع الصورة، يرجى المحاولة مجدداً';
      return {
        status: 502,
        body: { error: safeMsg },
      };
    }
    const normalizedUrl = rawUrl.replace(/^http:\/\//i, 'https://');
    let validHost = false;
    try {
      const parsed = new URL(normalizedUrl);
      const host = parsed.hostname.toLowerCase();
      validHost = parsed.protocol === 'https:' && (host === 'i.ibb.co' || host.endsWith('.ibb.co'));
    } catch {
      validHost = false;
    }
    if (!validHost) {
      return {
        status: 502,
        body: { error: 'الرابط العائد من خدمة رفع الصور غير صالح' },
      };
    }
    return { status: 200, body: { url: normalizedUrl } };
  } catch (err) {
    console.error('[upload-image] error:', (err as Error).message);
    return { status: 502, body: { error: 'تعذر الاتصال بخدمة رفع الصور' } };
  }
}

export async function handleCatalogExcel(
  method: string,
  authHeader: string | undefined
): Promise<HandlerResult> {
  const auth = await verifyAdminSession(authHeader, 'products');
  if (!('ok' in auth)) return auth;

  const sb = getSupabaseAdmin();
  const [productsRes, catsRes, branchesRes, offersRes, ordersRes, expensesRes, govsRes] =
    await Promise.all([
      sb.from('products').select('*').order('sort_order', { ascending: true }),
      sb.from('categories').select('*').order('sort_order', { ascending: true }),
      sb.from('branches').select('*').order('sort_order', { ascending: true }),
      sb.from('offers').select('*').order('created_at', { ascending: false }),
      sb.from('orders').select('*').order('created_at', { ascending: false }).limit(500),
      sb.from('expenses').select('*').order('expense_date', { ascending: false }).limit(500),
      sb.from('governorates').select('*').order('sort_order', { ascending: true }),
    ]);

  const wb = XLSX.utils.book_new();
  const appendSheet = (name: string, rows: unknown[]) => {
    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ note: 'لا توجد بيانات' }]);
    XLSX.utils.book_append_sheet(wb, ws, name);
  };

  appendSheet('Products', productsRes.data || []);
  appendSheet('Categories', catsRes.data || []);
  appendSheet('Branches', branchesRes.data || []);
  appendSheet('Offers', offersRes.data || []);
  appendSheet('Orders', ordersRes.data || []);
  appendSheet('Expenses', expensesRes.data || []);
  appendSheet('Governorates', govsRes.data || []);

  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  // Ensure private bucket exists and overwrite single products-master.xlsx
  try {
    const { data: buckets } = await sb.storage.listBuckets();
    const exists = (buckets || []).some((b) => b.name === EXPORT_BUCKET);
    if (!exists) {
      await sb.storage.createBucket(EXPORT_BUCKET, { public: false });
    }
    await sb.storage.from(EXPORT_BUCKET).upload(EXPORT_OBJECT, buffer, {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      upsert: true,
    });
    // Remove duplicate legacy export files if any exist
    const { data: files } = await sb.storage.from(EXPORT_BUCKET).list();
    const stale = (files || [])
      .map((f) => f.name)
      .filter((n) => n && n !== EXPORT_OBJECT);
    if (stale.length > 0) {
      await sb.storage.from(EXPORT_BUCKET).remove(stale);
    }
    // Prune activity_logs to latest 300 entries for free-tier optimization
    const { data: logsToKeep } = await sb
      .from('activity_logs')
      .select('created_at')
      .order('created_at', { ascending: false })
      .range(299, 299);
    if (logsToKeep && logsToKeep[0]?.created_at) {
      await sb
        .from('activity_logs')
        .delete()
        .lt('created_at', logsToKeep[0].created_at);
    }
  } catch (err) {
    console.warn('[catalog-excel] storage sync warning:', (err as Error).message);
  }

  if (method === 'GET') {
    return {
      status: 200,
      rawBuffer: buffer,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="products-master.xlsx"',
        'Cache-Control': 'no-store',
      },
    };
  }

  return {
    status: 200,
    body: {
      ok: true,
      bucket: EXPORT_BUCKET,
      object: EXPORT_OBJECT,
      productsCount: (productsRes.data || []).length,
      syncedAt: new Date().toISOString(),
    },
  };
}
