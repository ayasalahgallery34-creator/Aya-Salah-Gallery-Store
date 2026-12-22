import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as XLSX from 'xlsx';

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
        if (obj.ok === false || obj.valid === false || obj.success === false) {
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
  } else if (session.staff_id && permissions.length === 0) {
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

const UPLOAD_ALLOWED_PERMISSIONS = [
  'all',
  'products',
  'categories',
  'offers',
  'settings',
] as const;

export async function handleUploadImage(
  authHeader: string | undefined,
  body: Record<string, unknown>
): Promise<HandlerResult> {
  const auth = await verifyAdminSession(authHeader);
  if (!('ok' in auth)) return auth;

  const isAdminActor =
    auth.actorType === 'admin' ||
    auth.actorType === 'owner' ||
    auth.actorType === 'super_admin';
  const hasUploadPermission =
    isAdminActor ||
    UPLOAD_ALLOWED_PERMISSIONS.some((perm) => auth.permissions.includes(perm));

  if (!hasUploadPermission) {
    let confirmedByRpc = false;
    if (auth.permissions.length === 1 && auth.permissions[0] === 'verified') {
      // Scalar-only verify_session response did not include role/permissions;
      // check available read-only RPCs before falling back to 403.
      const fallbackPerms = ['products', 'staff', 'orders', 'expenses', 'logs'] as const;
      let sawOnlyDenied = true;
      for (const fallbackPerm of fallbackPerms) {
        const check = await verifyAdminSession(authHeader, fallbackPerm);
        if ('ok' in check) {
          if (fallbackPerm === 'products' || fallbackPerm === 'staff') {
            confirmedByRpc = true;
            break;
          }
          sawOnlyDenied = false;
        } else if (check.status === 401 || check.status === 503) {
          return check;
        }
      }
      if (!confirmedByRpc && !sawOnlyDenied) {
        return { status: 403, body: { error: 'ليس لديك صلاحية رفع الصور' } };
      }
    }
    if (!confirmedByRpc) {
      return { status: 403, body: { error: 'ليس لديك صلاحية رفع الصور' } };
    }
  }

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
  const auth = await verifyAdminSession(authHeader);
  if (!('ok' in auth)) return auth;

  const isAdminActor =
    auth.actorType === 'admin' ||
    auth.actorType === 'owner' ||
    auth.actorType === 'super_admin' ||
    auth.permissions.includes('all');

  let effectivePermissions = new Set(auth.permissions);
  if (!isAdminActor && auth.permissions.length === 1 && auth.permissions[0] === 'verified') {
    const prodCheck = await verifyAdminSession(authHeader, 'products');
    if ('ok' in prodCheck) {
      effectivePermissions = new Set(['products']);
      const staffCheck = await verifyAdminSession(authHeader, 'staff');
      if ('ok' in staffCheck) {
        effectivePermissions = new Set(['all']);
      } else {
        const ordersCheck = await verifyAdminSession(authHeader, 'orders');
        if ('ok' in ordersCheck) effectivePermissions.add('orders');
        const expCheck = await verifyAdminSession(authHeader, 'expenses');
        if ('ok' in expCheck) effectivePermissions.add('expenses');
      }
    } else if (prodCheck.status === 401 || prodCheck.status === 503) {
      return prodCheck;
    } else {
      return { status: 403, body: { error: 'ليس لديك صلاحية تصدير الكتالوج' } };
    }
  }

  const hasAll = isAdminActor || effectivePermissions.has('all');
  const canProducts = hasAll || effectivePermissions.has('products') || effectivePermissions.has('reports');
  if (!canProducts) {
    return { status: 403, body: { error: 'ليس لديك صلاحية تصدير الكتالوج' } };
  }
  const canOrders = hasAll || effectivePermissions.has('orders') || effectivePermissions.has('reports');
  const canExpenses = hasAll || effectivePermissions.has('expenses') || effectivePermissions.has('reports');

  const sb = getSupabaseAdmin();
  const [productsRes, catsRes, branchesRes, offersRes, ordersRes, expensesRes, govsRes] =
    await Promise.all([
      sb.from('products').select('*').order('sort_order', { ascending: true }),
      sb.from('categories').select('*').order('sort_order', { ascending: true }),
      sb.from('branches').select('*').order('sort_order', { ascending: true }),
      sb.from('offers').select('*').order('created_at', { ascending: false }),
      canOrders
        ? sb.from('orders').select('*').order('created_at', { ascending: false }).limit(500)
        : Promise.resolve({ data: null, error: null }),
      canExpenses
        ? sb.from('expenses').select('*').order('expense_date', { ascending: false }).limit(500)
        : Promise.resolve({ data: null, error: null }),
      sb.from('governorates').select('*').order('sort_order', { ascending: true }),
    ]);

  const queryErrors: string[] = [];
  if (productsRes.error) queryErrors.push(`products: ${productsRes.error.message}`);
  if (catsRes.error) queryErrors.push(`categories: ${catsRes.error.message}`);
  if (branchesRes.error) queryErrors.push(`branches: ${branchesRes.error.message}`);
  if (offersRes.error) queryErrors.push(`offers: ${offersRes.error.message}`);
  if (canOrders && ordersRes.error) queryErrors.push(`orders: ${ordersRes.error.message}`);
  if (canExpenses && expensesRes.error) queryErrors.push(`expenses: ${expensesRes.error.message}`);
  if (govsRes.error) queryErrors.push(`governorates: ${govsRes.error.message}`);

  if (queryErrors.length > 0) {
    console.error('[catalog-excel] DB query errors:', queryErrors.join(' | '));
    return {
      status: 502,
      body: { error: `تعذر تصدير البيانات من قاعدة البيانات (${queryErrors.join(' | ')})` },
    };
  }

  const wb = XLSX.utils.book_new();
  const appendSheet = (name: string, rows: unknown[]) => {
    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ note: 'لا توجد بيانات' }]);
    XLSX.utils.book_append_sheet(wb, ws, name);
  };

  appendSheet('Products', productsRes.data || []);
  appendSheet('Categories', catsRes.data || []);
  appendSheet('Branches', branchesRes.data || []);
  appendSheet('Offers', offersRes.data || []);
  if (canOrders) appendSheet('Orders', ordersRes.data || []);
  if (canExpenses) appendSheet('Expenses', expensesRes.data || []);
  appendSheet('Governorates', govsRes.data || []);

  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

  // Ensure private bucket exists and overwrite single products-master.xlsx
  // Only overwrite master backup when the caller can export the full workbook.
  if (canOrders && canExpenses) {
    try {
      const { data: buckets, error: listBucketsErr } = await sb.storage.listBuckets();
      if (listBucketsErr) {
        console.warn('[catalog-excel] listBuckets warning:', listBucketsErr.message);
      } else {
        const exists = (buckets || []).some((b) => b.name === EXPORT_BUCKET);
        if (!exists) {
          const { error: createBucketErr } = await sb.storage.createBucket(EXPORT_BUCKET, {
            public: false,
          });
          if (createBucketErr) {
            console.warn('[catalog-excel] createBucket warning:', createBucketErr.message);
          }
        }
      }

      const { error: uploadErr } = await sb.storage.from(EXPORT_BUCKET).upload(EXPORT_OBJECT, buffer, {
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        upsert: true,
      });
      if (uploadErr) {
        console.warn('[catalog-excel] upload warning:', uploadErr.message);
      }

      // Remove duplicate legacy export files if any exist
      const { data: files, error: listFilesErr } = await sb.storage.from(EXPORT_BUCKET).list();
      if (listFilesErr) {
        console.warn('[catalog-excel] list files warning:', listFilesErr.message);
      } else {
        const stale = (files || [])
          .map((f) => f.name)
          .filter((n) => n && n !== EXPORT_OBJECT);
        if (stale.length > 0) {
          const { error: removeErr } = await sb.storage.from(EXPORT_BUCKET).remove(stale);
          if (removeErr) {
            console.warn('[catalog-excel] stale remove warning:', removeErr.message);
          }
        }
      }

      // Prune activity_logs to latest 300 entries for free-tier optimization
      const { data: logsToKeep, error: logsSelectErr } = await sb
        .from('activity_logs')
        .select('created_at')
        .order('created_at', { ascending: false })
        .range(299, 299);
      if (logsSelectErr) {
        console.warn('[catalog-excel] activity_logs select warning:', logsSelectErr.message);
      } else if (logsToKeep && logsToKeep[0]?.created_at) {
        const { error: logsDeleteErr } = await sb
          .from('activity_logs')
          .delete()
          .lt('created_at', logsToKeep[0].created_at);
        if (logsDeleteErr) {
          console.warn('[catalog-excel] activity_logs prune warning:', logsDeleteErr.message);
        }
      }
    } catch (err) {
      console.warn('[catalog-excel] storage sync warning:', (err as Error).message);
    }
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
