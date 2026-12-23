import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import nodemailer from 'nodemailer';
import { Resend } from 'resend';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pushPublicKeyHandler from './api/push/public-key.ts';
import pushNotifyOrderHandler from './api/push/notify-order.ts';
import pushTestHandler from './api/push/test.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Disable framework signature header and enforce strict JSON payload limits
app.disable('x-powered-by');
app.set('trust proxy', 1);
const defaultJsonParser = express.json({ limit: '100kb' });
const imageUploadJsonParser = express.json({ limit: '12mb' });
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.path === '/api/admin/imagekit/upload') {
    return next();
  }
  return defaultJsonParser(req, res, next);
});

// Global HTTP security headers
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-XSS-Protection', '0');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// ================= SERVER CRYPTOGRAPHIC HELPERS =================
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const PASSCODE_STORE_PATH = path.join(__dirname, '.admin-passcode.json');

interface PasscodeRecord {
  salt: string;
  hash: string;
  updatedAt: string;
}

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHeaderControls(raw: string): string {
  return String(raw).replace(/[\r\n\0]+/g, ' ').trim();
}

function constantTimeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Perform equal-length dummy comparison to minimize timing leakage
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashPasscodeWithScrypt(passcode: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPasscodeWithScrypt(passcode: string, record: PasscodeRecord): boolean {
  if (!passcode || !record?.salt || !record?.hash) return false;
  const { hash } = hashPasscodeWithScrypt(passcode, record.salt);
  return constantTimeCompare(hash, record.hash);
}

let memoryPasscodeRecord: PasscodeRecord | null = (() => {
  if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length >= 4) {
    const hashed = hashPasscodeWithScrypt(process.env.ADMIN_PASSCODE.trim());
    return { ...hashed, updatedAt: new Date().toISOString() };
  }
  try {
    if (fs.existsSync(PASSCODE_STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(PASSCODE_STORE_PATH, 'utf8'));
      if (parsed && typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
        return parsed as PasscodeRecord;
      }
    }
  } catch {
    // ignore corrupt/missing file
  }
  return null;
})();

function persistPasscodeRecord(record: PasscodeRecord): void {
  memoryPasscodeRecord = record;
  try {
    fs.writeFileSync(PASSCODE_STORE_PATH, JSON.stringify(record), { mode: 0o600 });
  } catch {
    // Non-fatal in read-only runtimes; remains in memory
  }
}

interface AdminSessionPayload {
  sub: string;
  role: 'admin' | 'manager';
  iat: number;
  exp: number;
  jti: string;
}

function signAdminSessionToken(sub: string, role: 'admin' | 'manager' = 'admin'): { token: string; expiresAt: number } {
  const now = Date.now();
  const expiresAt = now + 12 * 60 * 60 * 1000; // 12 hours
  const payload: AdminSessionPayload = {
    sub,
    role,
    iat: now,
    exp: expiresAt,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return { token: `${encoded}.${signature}`, expiresAt };
}

function verifyAdminSessionToken(token: string): AdminSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  if (!constantTimeCompare(providedSig, expectedSig)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AdminSessionPayload;
    if (!decoded || typeof decoded.exp !== 'number' || Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function requireAdminSession(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const payload = token ? verifyAdminSessionToken(token) : null;
  if (!payload) {
    return res.status(401).json({ error: 'غير مصرح: جلسة الإدارة غير صالحة أو منتهية الصلاحية' });
  }
  (req as Request & { adminSession?: AdminSessionPayload }).adminSession = payload;
  next();
}

// ================= RATE LIMITERS (ANTI-BRUTE-FORCE & ANTI-ABUSE) =================
const rateLimiterMap = new Map<string, { count: number; resetAt: number }>();
const adminLoginFailures = new Map<string, { failures: number; lockedUntil: number }>();

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

function checkRateLimit(bucket: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = rateLimiterMap.get(bucket);
  if (!entry || now >= entry.resetAt) {
    rateLimiterMap.set(bucket, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxRequests) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

// Periodic cleanup for expired OTPs and rate limit buckets
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateLimiterMap.entries()) {
    if (now >= v.resetAt) rateLimiterMap.delete(k);
  }
  for (const [k, v] of adminLoginFailures.entries()) {
    if (v.lockedUntil > 0 && now >= v.lockedUntil) adminLoginFailures.delete(k);
  }
  for (const [k, v] of otpStore.entries()) {
    if (now >= v.expiresAt) otpStore.delete(k);
  }
}, 5 * 60 * 1000).unref();

// In-memory store for OTPs: email -> { otp, name, phone, expiresAt, attempts, lastSentAt }
const otpStore = new Map<string, {
  otp: string;
  name: string;
  phone: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}>();

// Custom runtime email configuration (can also be configured by store owner via authenticated Admin route)
let customResendKey = process.env.RESEND_API_KEY || '';
let customBrevoKey = process.env.BREVO_API_KEY || '';

// API: Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// API: Check email provider configuration status
app.get('/api/email-config-status', (_req, res) => {
  const hasResend = !!(customResendKey || process.env.RESEND_API_KEY);
  const hasBrevo = !!(customBrevoKey || process.env.BREVO_API_KEY);
  const hasSmtp = !!(process.env.SMTP_HOST || process.env.GMAIL_USER);

  res.json({
    configured: hasResend || hasBrevo || hasSmtp,
    provider: hasResend ? 'Resend' : hasBrevo ? 'Brevo' : hasSmtp ? 'SMTP/Gmail' : 'Direct Service',
  });
});

// ================= CACHED PUBLIC STOREFRONT CATALOG =================
interface ExpressCachedCatalog {
  payloadJson: string;
  fetchedAt: number;
}
const CATALOG_MEMORY_FRESH_MS = 10 * 60 * 1000;
let expressCatalogCache: ExpressCachedCatalog | null = null;
let expressCatalogInFlight: Promise<ExpressCachedCatalog | { quotaExceeded: true } | null> | null = null;

function decodeFirestoreRestValue(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    const arr = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return arr.map((item: any) => decodeFirestoreRestValue(item));
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return null;
}

async function fetchExpressCatalogFromFirestore(): Promise<ExpressCachedCatalog | { quotaExceeded: true } | null> {
  try {
    const rawCfg = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsedCfg = JSON.parse(rawCfg) as { projectId?: string; firestoreDatabaseId?: string; apiKey?: string };
    const projectId = encodeURIComponent(parsedCfg.projectId || '');
    const dbId = encodeURIComponent(parsedCfg.firestoreDatabaseId || '(default)');
    const apiKey = encodeURIComponent(process.env.FIREBASE_WEB_API_KEY || parsedCfg.apiKey || '');
    if (!projectId || !apiKey) return null;

    const getCol = async (col: string, maxDocs: number) => {
      const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery?key=${apiKey}`;
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: col }],
            limit: maxDocs,
          },
        }),
        cache: 'no-store',
      });
      if (!r.ok) return { items: [], status: r.status };
      const rows = (await r.json()) as Array<{ document?: { name?: string; fields?: Record<string, any> } }>;
      const items: any[] = [];
      if (Array.isArray(rows)) {
        for (const row of rows) {
          const d = row?.document;
          if (!d?.name) continue;
          const id = d.name.split('/').pop() || '';
          items.push({ id, ...(decodeFirestoreRestValue({ mapValue: { fields: d.fields || {} } }) || {}) });
        }
      }
      return { items, status: 200 };
    };

    const getDoc = async (col: string, docId: string) => {
      const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents/${encodeURIComponent(col)}/${encodeURIComponent(docId)}?key=${apiKey}`;
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) return { data: null, status: r.status };
      const d = (await r.json()) as { fields?: Record<string, any> };
      return { data: d?.fields ? decodeFirestoreRestValue({ mapValue: { fields: d.fields } }) : null, status: 200 };
    };

    const [pRes, lRes, mRes, cRes, sRes] = await Promise.all([
      getCol('products', 250),
      getCol('productLists', 100),
      getDoc('settings', 'catalog_meta'),
      getDoc('settings', 'store_categories'),
      getDoc('settings', 'free_shipping'),
    ]);

    if ([pRes.status, lRes.status, mRes.status, cRes.status, sRes.status].includes(429)) {
      return { quotaExceeded: true };
    }
    if (pRes.status !== 200) return null;

    const entry: ExpressCachedCatalog = {
      payloadJson: JSON.stringify({
        products: pRes.items,
        productLists: lRes.status === 200 ? lRes.items : [],
        categories: Array.isArray(cRes.data?.categories) ? cRes.data.categories : null,
        freeShipping:
          sRes.data && typeof sRes.data.enabled === 'boolean'
            ? { enabled: sRes.data.enabled, minOrderAmountIQD: Number(sRes.data.minOrderAmountIQD) || 0 }
            : null,
        catalogMeta:
          typeof mRes.data?.version === 'number'
            ? { version: mRes.data.version, updatedAt: typeof mRes.data.updatedAt === 'string' ? mRes.data.updatedAt : '' }
            : null,
        cachedAt: Date.now(),
      }),
      fetchedAt: Date.now(),
    };
    expressCatalogCache = entry;
    return entry;
  } catch {
    return null;
  }
}

app.get('/api/catalog', async (_req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (expressCatalogCache && Date.now() - expressCatalogCache.fetchedAt < CATALOG_MEMORY_FRESH_MS) {
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=86400');
    return res.status(200).send(expressCatalogCache.payloadJson);
  }
  if (!expressCatalogInFlight) {
    expressCatalogInFlight = fetchExpressCatalogFromFirestore().finally(() => {
      expressCatalogInFlight = null;
    });
  }
  const result = await expressCatalogInFlight;
  if (result && 'payloadJson' in result) {
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=86400');
    return res.status(200).send(result.payloadJson);
  }
  if (expressCatalogCache) {
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=86400');
    return res.status(200).send(expressCatalogCache.payloadJson);
  }
  if (result && 'quotaExceeded' in result) {
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    return res.status(429).json({ error: 'Quota limit exceeded', quotaExceeded: true });
  }
  return res.status(503).json({ error: 'Catalog temporarily unavailable' });
});

// ================= IMAGEKIT SERVER-SIDE UPLOAD PROXY =================
function getImageKitConfig(): { urlEndpoint: string; publicKey: string; privateKey: string } | null {
  const urlEndpoint = (process.env.IMAGEKIT_URL_ENDPOINT || '').trim().replace(/\/+$/, '');
  const publicKey = (process.env.IMAGEKIT_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.IMAGEKIT_PRIVATE_KEY || '').trim();
  if (!urlEndpoint || !publicKey || !privateKey) return null;
  if (!/^https:\/\/[a-zA-Z0-9.-]+/i.test(urlEndpoint)) return null;
  return { urlEndpoint, publicKey, privateKey };
}

async function verifyFirebaseOwnerIdToken(idToken: string): Promise<boolean> {
  if (!idToken || idToken.length < 20) return false;
  let fallbackApiKey = '';
  try {
    const rawCfg = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsedCfg = JSON.parse(rawCfg) as { apiKey?: string };
    fallbackApiKey = typeof parsedCfg?.apiKey === 'string' ? parsedCfg.apiKey : '';
  } catch {
    fallbackApiKey = '';
  }
  const apiKey = (process.env.FIREBASE_WEB_API_KEY || fallbackApiKey).trim();
  const ownerEmail = (process.env.ADMIN_OWNER_EMAIL || 'h1234h123433456789@gmail.com').trim().toLowerCase();
  if (!apiKey || !ownerEmail) return false;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);
    if (!lookupRes.ok) return false;
    const data = (await lookupRes.json()) as {
      users?: Array<{ email?: string; emailVerified?: boolean; disabled?: boolean }>;
    };
    const user = data?.users?.[0];
    if (!user || user.disabled) return false;
    return (
      user.emailVerified === true &&
      typeof user.email === 'string' &&
      user.email.trim().toLowerCase() === ownerEmail
    );
  } catch {
    clearTimeout(timeoutId);
    return false;
  }
}

async function requireAdminOrFirebaseOwner(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (token) {
    const payload = verifyAdminSessionToken(token);
    if (payload) {
      (req as Request & { adminSession?: AdminSessionPayload }).adminSession = payload;
      return next();
    }
    const isOwner = await verifyFirebaseOwnerIdToken(token);
    if (isOwner) {
      return next();
    }
  }
  return res.status(401).json({
    error: 'غير مصرح: يرجى تسجيل الدخول بحساب المدير العام أو بحساب جوجل الخاص بمالك المتجر.',
  });
}

app.get('/api/imagekit/status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    configured: Boolean(getImageKitConfig()),
  });
});

app.get('/api/push/public-key', (req, res) => {
  pushPublicKeyHandler(req, res);
});

app.post('/api/push/notify-order', async (req, res) => {
  await pushNotifyOrderHandler(req, res);
});

app.post('/api/push/test', async (req, res) => {
  await pushTestHandler(req, res);
});

app.post('/api/admin/imagekit/upload', imageUploadJsonParser, requireAdminOrFirebaseOwner, async (req, res) => {
  const ip = getClientIp(req);
  const limitCheck = checkRateLimit(`imagekit-upload:${ip}`, 120, 10 * 60 * 1000);
  if (!limitCheck.allowed) {
    return res.status(429).json({
      error: `تم تجاوز حد رفع الصور مؤقتاً، يرجى الانتظار ${limitCheck.retryAfterSec} ثانية`,
    });
  }

  const config = getImageKitConfig();
  if (!config) {
    return res.status(503).json({
      error: 'إعدادات ImageKit غير مكتملة في الخادم (تحقق من الأسرار الثلاثة).',
      notConfigured: true,
    });
  }

  try {
    const rawDataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
    const match = rawDataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      return res.status(400).json({
        error: 'صيغة الصورة غير مدعومة. يرجى رفع صورة JPG أو PNG أو WebP أو GIF.',
      });
    }

    const rawSubtype = match[1].toLowerCase();
    const ext = rawSubtype === 'jpeg' ? 'jpg' : rawSubtype;
    const base64Body = match[2].replace(/\s+/g, '');
    const binaryBuffer = Buffer.from(base64Body, 'base64');

    const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
    if (binaryBuffer.length === 0 || binaryBuffer.length > MAX_UPLOAD_BYTES) {
      return res.status(400).json({
        error: 'حجم الصورة غير صالح أو يتجاوز 8 ميغابايت.',
      });
    }

    const rawName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
    const baseSafeName = rawName
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 40) || `lc-item-${Date.now()}`;
    const safeFileName = `${baseSafeName}-${crypto.randomBytes(3).toString('hex')}.${ext}`;

    const rawFolder = typeof req.body?.folder === 'string' ? req.body.folder.trim() : '';
    const safeFolder = /^\/[a-zA-Z0-9_/-]{1,64}$/.test(rawFolder)
      ? rawFolder
      : '/lc-store/products';

    const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const form = new FormData();
    form.append('file', new Blob([binaryBuffer], { type: mimeType }), safeFileName);
    form.append('fileName', safeFileName);
    form.append('folder', safeFolder);
    form.append('useUniqueFileName', 'true');

    const basicAuth = Buffer.from(`${config.privateKey}:`).toString('base64');
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    const ikRes = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
      },
      body: form,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const ikData: any = await ikRes.json().catch(() => ({}));
    if (!ikRes.ok || typeof ikData?.url !== 'string' || !ikData.url.startsWith('https://')) {
      return res.status(502).json({
        error: typeof ikData?.message === 'string' && ikData.message
          ? `فشل الرفع إلى ImageKit: ${ikData.message}`
          : 'تعذر رفع الصورة إلى ImageKit، تحقق من صحة المفاتيح.',
      });
    }

    const optimizedUrl = ikData.url.includes('?')
      ? ikData.url
      : `${ikData.url}?tr=f-auto,q-85`;

    return res.json({
      success: true,
      url: optimizedUrl,
      rawUrl: ikData.url,
      fileId: typeof ikData.fileId === 'string' ? ikData.fileId : '',
      size: typeof ikData.size === 'number' ? ikData.size : binaryBuffer.length,
      width: typeof ikData.width === 'number' ? ikData.width : null,
      height: typeof ikData.height === 'number' ? ikData.height : null,
    });
  } catch {
    return res.status(500).json({
      error: 'حدث خطأ أثناء رفع الصورة إلى ImageKit، يرجى إعادة المحاولة.',
    });
  }
});

// ================= SERVER ADMIN PASSCODE AUTH =================
const WEAK_PASSCODES = new Set(['1234', '12345', '123456', '0000', '000000', 'admin', 'password']);

app.get('/api/admin/status', (_req, res) => {
  const envConfigured = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length >= 4);
  const configured = Boolean(memoryPasscodeRecord);
  res.json({
    configured,
    envConfigured,
    canClaim: !configured && !envConfigured,
  });
});

app.post('/api/admin/claim', (req, res) => {
  const ip = getClientIp(req);
  const limitCheck = checkRateLimit(`admin-claim:${ip}`, 5, 10 * 60 * 1000);
  if (!limitCheck.allowed) {
    return res.status(429).json({ error: `محاولات كثيرة، يرجى الانتظار ${limitCheck.retryAfterSec} ثانية` });
  }

  if (memoryPasscodeRecord) {
    return res.status(409).json({ error: 'تم إعداد رمز الحماية الأساسي للخادم مسبقاً' });
  }

  const rawPasscode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  const adminName = typeof req.body?.name === 'string' && req.body.name.trim()
    ? req.body.name.trim().slice(0, 80)
    : 'المدير العام';

  if (rawPasscode.length < 6) {
    return res.status(400).json({ error: 'يجب أن يتكون رمز الحماية الأساسي من 6 خانات على الأقل' });
  }
  if (WEAK_PASSCODES.has(rawPasscode.toLowerCase())) {
    return res.status(400).json({ error: 'يرجى اختيار رمز حماية قوي وليس رمزاً افتراضياً شائعاً' });
  }

  const hashed = hashPasscodeWithScrypt(rawPasscode);
  persistPasscodeRecord({
    salt: hashed.salt,
    hash: hashed.hash,
    updatedAt: new Date().toISOString(),
  });

  const session = signAdminSessionToken(adminName, 'admin');
  return res.json({
    success: true,
    token: session.token,
    expiresAt: session.expiresAt,
    adminName,
  });
});

app.post('/api/admin/login', (req, res) => {
  const ip = getClientIp(req);
  const failRecord = adminLoginFailures.get(ip);
  if (failRecord && failRecord.lockedUntil > Date.now()) {
    const remainingSec = Math.ceil((failRecord.lockedUntil - Date.now()) / 1000);
    return res.status(429).json({
      error: `تم حظر تسجيل الدخول مؤقتاً بسبب محاولات خاطئة متكررة. انتظر ${remainingSec} ثانية`,
      locked: true,
      remainingSeconds: remainingSec,
    });
  }

  const limitCheck = checkRateLimit(`admin-login:${ip}`, 15, 10 * 60 * 1000);
  if (!limitCheck.allowed) {
    return res.status(429).json({ error: `محاولات كثيرة، يرجى الانتظار ${limitCheck.retryAfterSec} ثانية` });
  }

  if (!memoryPasscodeRecord) {
    return res.status(412).json({
      error: 'لم يتم تعيين رمز الحماية الأساسي للخادم بعد',
      needsClaim: true,
    });
  }

  const rawPasscode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  const adminName = typeof req.body?.name === 'string' && req.body.name.trim()
    ? req.body.name.trim().slice(0, 80)
    : 'المدير العام';

  if (!rawPasscode || !verifyPasscodeWithScrypt(rawPasscode, memoryPasscodeRecord)) {
    const nextFailures = (failRecord?.failures || 0) + 1;
    if (nextFailures >= 5) {
      adminLoginFailures.set(ip, { failures: nextFailures, lockedUntil: Date.now() + 10 * 60 * 1000 });
    } else {
      adminLoginFailures.set(ip, { failures: nextFailures, lockedUntil: 0 });
    }
    return res.status(401).json({
      error: 'رمز الحماية الأساسي للخادم غير صحيح',
      attemptsLeft: Math.max(0, 5 - nextFailures),
    });
  }

  adminLoginFailures.delete(ip);
  const session = signAdminSessionToken(adminName, 'admin');
  return res.json({
    success: true,
    token: session.token,
    expiresAt: session.expiresAt,
    adminName,
  });
});

app.get('/api/admin/verify-session', requireAdminSession, (req, res) => {
  const adminSession = (req as Request & { adminSession?: AdminSessionPayload }).adminSession;
  res.json({
    valid: true,
    sub: adminSession?.sub,
    role: adminSession?.role,
    expiresAt: adminSession?.exp,
  });
});

app.post('/api/admin/change-passcode', requireAdminSession, (req, res) => {
  if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length >= 4) {
    return res.status(400).json({ error: 'رمز الخادم مُدار عبر متغيرات البيئة (ADMIN_PASSCODE)' });
  }
  const currentPasscode = typeof req.body?.currentPasscode === 'string' ? req.body.currentPasscode.trim() : '';
  const newPasscode = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';

  if (memoryPasscodeRecord && !verifyPasscodeWithScrypt(currentPasscode, memoryPasscodeRecord)) {
    return res.status(401).json({ error: 'رمز الخادم الحالي غير صحيح' });
  }
  if (newPasscode.length < 6 || WEAK_PASSCODES.has(newPasscode.toLowerCase())) {
    return res.status(400).json({ error: 'رمز الحماية الجديد يجب أن لا يقل عن 6 خانات وألا يكون رمزاً شائعاً' });
  }

  const hashed = hashPasscodeWithScrypt(newPasscode);
  persistPasscodeRecord({
    salt: hashed.salt,
    hash: hashed.hash,
    updatedAt: new Date().toISOString(),
  });

  return res.json({ success: true, message: 'تم تحديث رمز الحماية الأساسي للخادم بنجاح' });
});

// API: Set runtime email key from authenticated Admin Portal only
app.post('/api/admin/set-email-key', requireAdminSession, (req, res) => {
  const { provider, apiKey } = req.body || {};
  if (typeof apiKey !== 'string' || !apiKey.trim() || apiKey.trim().length > 256) {
    return res.status(400).json({ error: 'مفتاح API غير صالح' });
  }
  const cleanKey = apiKey.trim();

  if (provider === 'resend') {
    customResendKey = cleanKey;
    return res.json({ success: true, message: 'تم تحديث مفتاح Resend بنجاح' });
  } else if (provider === 'brevo') {
    customBrevoKey = cleanKey;
    return res.json({ success: true, message: 'تم تحديث مفتاح Brevo بنجاح' });
  }
  return res.status(400).json({ error: 'نوع المزود غير معروف' });
});

// Helper function to send email via available services
async function sendEmailOtpMessage({
  to,
  name,
  phone,
  otp
}: {
  to: string;
  name: string;
  phone: string;
  otp: string;
}): Promise<{ success: boolean; provider: string; error?: string }> {
  const resendKey = customResendKey || process.env.RESEND_API_KEY;
  const brevoKey = customBrevoKey || process.env.BREVO_API_KEY;

  const safeName = escapeHtml(stripHeaderControls(name).slice(0, 100));
  const safePhone = escapeHtml(stripHeaderControls(phone).slice(0, 30));
  const safeOtp = escapeHtml(otp);
  const safeRecipient = stripHeaderControls(to);
  const safeSubject = `${safeOtp} هو رمز التحقق الخاص بك - متجر LC الفاخر`;

  const htmlContent = `
    <div dir="rtl" style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 580px; margin: 0 auto; background-color: #0b0b0e; color: #ffffff; border-radius: 16px; border: 1px solid rgba(212, 175, 55, 0.35); padding: 32px; text-align: right;">
      <div style="text-align: center; margin-bottom: 24px;">
        <h1 style="color: #D4AF37; font-size: 38px; margin: 0; letter-spacing: 6px; font-weight: 900;">LC</h1>
        <p style="color: #D4AF37; font-size: 13px; font-weight: bold; margin-top: 4px; letter-spacing: 2px;">LUXURY BOUTIQUE</p>
      </div>
      
      <div style="background-color: #14141a; border-radius: 14px; padding: 26px; border: 1px solid rgba(212, 175, 55, 0.2); margin-bottom: 24px;">
        <p style="font-size: 16px; color: #ededed; margin: 0 0 14px 0;">مرحباً بك يا <strong>${safeName}</strong> في متجر LC،</p>
        <p style="font-size: 14px; color: #b5b5b5; margin: 0 0 20px 0; line-height: 1.7;">
          لقد طلبت رمز التحقق لتأكيد حسابك وتوثيق رقم هاتفك <strong>(${safePhone})</strong> لتسليم الطلبات مباشرة مع ميزة الدفع كاش عند الاستلام.
        </p>
        
        <div style="text-align: center; margin: 28px 0;">
          <div style="display: inline-block; background: linear-gradient(135deg, #1f1d16, #2d281a); border: 2px solid #D4AF37; border-radius: 14px; padding: 16px 36px; box-shadow: 0 0 25px rgba(212, 175, 55, 0.25);">
            <span style="font-size: 38px; font-weight: bold; letter-spacing: 12px; color: #F3E5AB; font-family: monospace;">${safeOtp}</span>
          </div>
          <p style="font-size: 12px; color: #999999; margin-top: 10px;">رمز التحقق الخاص بك (OTP)</p>
        </div>

        <p style="font-size: 12px; color: #888888; text-align: center; margin: 0; line-height: 1.5;">
          ⏱️ هذا الرمز صالح للاستخدام لمدة 10 دقائق فقط. لا تشارك هذا الرمز مع أي شخص آخر للحفاظ على خصوصيتك.
        </p>
      </div>

      <div style="text-align: center; font-size: 11px; color: #777777; border-top: 1px solid #222228; padding-top: 18px; line-height: 1.6;">
        <p style="margin: 0 0 4px 0; color: #a0a0a0;">متجر LC الفاخر · توصيل سريع لكافة المحافظات · معاينة الطلب والدفع كاش عند الاستلام</p>
        <p style="margin: 0;">إذا لم تقم بطلب هذا الرمز، يمكنك تجاهل هذا البريد بأمان.</p>
      </div>
    </div>
  `;

  // Try Resend API if key is present
  if (resendKey) {
    try {
      const resend = new Resend(resendKey);
      const data = await resend.emails.send({
        from: 'LC Luxury Boutique <onboarding@resend.dev>',
        to: [safeRecipient],
        subject: safeSubject,
        html: htmlContent,
      });

      if (data.error) {
        console.warn('Resend delivery warning');
      } else {
        return { success: true, provider: 'Resend' };
      }
    } catch {
      console.warn('Resend provider attempt failed');
    }
  }

  // Fallback 1: Brevo API
  if (brevoKey) {
    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'accept': 'application/json',
          'api-key': brevoKey,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          sender: { name: 'LC Luxury Boutique', email: 'no-reply@lcboutique.iq' },
          to: [{ email: safeRecipient, name: stripHeaderControls(name).slice(0, 100) }],
          subject: safeSubject,
          htmlContent: htmlContent
        })
      });

      if (response.ok) {
        return { success: true, provider: 'Brevo' };
      }
    } catch {
      console.warn('Brevo provider attempt failed');
    }
  }

  // Fallback 2: Direct Nodemailer SMTP (Gmail / Custom SMTP)
  if (process.env.GMAIL_USER && process.env.GMAIL_PASS) {
    try {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: process.env.GMAIL_USER,
          pass: process.env.GMAIL_PASS,
        },
      });

      await transporter.sendMail({
        from: `"متجر LC الفاخر" <${process.env.GMAIL_USER}>`,
        to: safeRecipient,
        subject: safeSubject,
        html: htmlContent,
      });

      return { success: true, provider: 'Gmail SMTP' };
    } catch {
      console.warn('Gmail SMTP provider attempt failed');
    }
  }

  // Fallback 3: Ethereal test SMTP account (For local dev testing only)
  if (process.env.NODE_ENV !== 'production') {
    try {
      const testAccount = await nodemailer.createTestAccount();
      const transporter = nodemailer.createTransport({
        host: 'smtp.ethereal.email',
        port: 587,
        secure: false,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      });

      await transporter.sendMail({
        from: '"LC Luxury Boutique" <no-reply@lcboutique.iq>',
        to: safeRecipient,
        subject: safeSubject,
        html: htmlContent,
      });

      return { success: true, provider: 'Ethereal Test SMTP (Simulated)' };
    } catch {
      return { success: false, provider: 'None', error: 'Delivery failed' };
    }
  }

  return { success: false, provider: 'None', error: 'No email provider configured' };
}

// API: Send Email OTP (Rate-limited per IP and per email, CSPRNG OTP)
app.post('/api/send-email-otp', async (req, res) => {
  try {
    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`otp-send:${ip}`, 10, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return res.status(429).json({
        error: `تم تجاوز حد الطلبات، يرجى الانتظار ${ipLimit.retryAfterSec} ثانية`
      });
    }

    const { email, name, phone } = req.body || {};

    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(email.trim())) {
      return res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح' });
    }

    const cleanEmail = stripHeaderControls(email).toLowerCase().slice(0, 150);
    const cleanName = typeof name === 'string' && name.trim() ? stripHeaderControls(name).slice(0, 100) : 'عميلنا العزيز';
    const cleanPhone = typeof phone === 'string' && phone.trim() ? stripHeaderControls(phone).slice(0, 30) : 'غير محدد';

    const existing = otpStore.get(cleanEmail);
    if (existing && Date.now() - existing.lastSentAt < 45 * 1000) {
      const waitSeconds = Math.ceil((45 * 1000 - (Date.now() - existing.lastSentAt)) / 1000);
      return res.status(429).json({
        error: `يرجى الانتظار ${waitSeconds} ثانية قبل طلب رمز جديد`
      });
    }

    // Cryptographically secure 6-digit OTP code
    const otp = crypto.randomInt(100000, 1000000).toString();

    otpStore.set(cleanEmail, {
      otp,
      name: cleanName,
      phone: cleanPhone,
      expiresAt: Date.now() + 10 * 60 * 1000,
      attempts: 0,
      lastSentAt: Date.now()
    });

    const sendResult = await sendEmailOtpMessage({
      to: cleanEmail,
      name: cleanName,
      phone: cleanPhone,
      otp
    });

    return res.json({
      success: true,
      message: `تم إرسال رمز التحقق إلى بريدك الإلكتروني (${cleanEmail})`,
      emailDelivered: sendResult.success,
      provider: sendResult.provider,
    });
  } catch {
    return res.status(500).json({ error: 'حدث خطأ أثناء معالجة الطلب، يرجى المحاولة ثانية' });
  }
});

// API: Verify Email OTP (Timing-safe verification + rate-limited)
app.post('/api/verify-email-otp', (req, res) => {
  try {
    const ip = getClientIp(req);
    const ipLimit = checkRateLimit(`otp-verify:${ip}`, 20, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return res.status(429).json({ error: `محاولات كثيرة، يرجى الانتظار ${ipLimit.retryAfterSec} ثانية` });
    }

    const { email, otp } = req.body || {};

    if (!email || !otp || typeof email !== 'string' || typeof otp !== 'string') {
      return res.status(400).json({ error: 'البريد الإلكتروني ورمز التحقق مطلوبان' });
    }

    const cleanEmail = stripHeaderControls(email).toLowerCase().slice(0, 150);
    const cleanOtp = otp.trim();

    const record = otpStore.get(cleanEmail);

    if (!record) {
      return res.status(400).json({
        error: 'لم يتم العثور على طلب تحقق لهذا البريد أو انتهت صلاحيته. يرجى طلب رمز جديد.'
      });
    }

    if (Date.now() > record.expiresAt) {
      otpStore.delete(cleanEmail);
      return res.status(400).json({ error: 'انتهت صلاحية الرمز (10 دقائق). يرجى طلب رمز جديد.' });
    }

    if (record.attempts >= 5) {
      otpStore.delete(cleanEmail);
      return res.status(400).json({ error: 'تم تجاوز الحد الأقصى للمحاولات الخاطئة. يرجى طلب رمز جديد.' });
    }

    if (!constantTimeCompare(record.otp, cleanOtp)) {
      record.attempts += 1;
      return res.status(400).json({
        error: `رمز التحقق غير صحيح (المحاولة ${record.attempts} من 5)`
      });
    }

    otpStore.delete(cleanEmail);

    const user = {
      id: `usr-${Date.now()}`,
      name: record.name,
      email: cleanEmail,
      phone: record.phone,
      contactType: 'email',
      contactValue: cleanEmail,
      joinedAt: new Date().toISOString()
    };

    return res.json({
      success: true,
      message: 'تم التحقق من الحساب بنجاح',
      user
    });
  } catch {
    return res.status(500).json({ error: 'حدث خطأ أثناء التحقق من الرمز' });
  }
});

// Start server with Vite middleware in development
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`LC Boutique Fullstack server is running on http://localhost:${PORT}`);
  });
}

startServer();
