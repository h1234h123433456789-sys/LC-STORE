import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { IncomingMessage, ServerResponse } from 'http';

const DEFAULT_OWNER_EMAIL = 'h1234h123433456789@gmail.com';
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_BODY_BYTES = 12 * 1024 * 1024;

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '12mb',
    },
  },
};

function sendJson(res: ServerResponse, statusCode: number, payload: Record<string, unknown>) {
  res.statusCode = statusCode;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function getImageKitConfig(): { urlEndpoint: string; publicKey: string; privateKey: string } | null {
  const urlEndpoint = (process.env.IMAGEKIT_URL_ENDPOINT || '').trim().replace(/\/+$/, '');
  const publicKey = (process.env.IMAGEKIT_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.IMAGEKIT_PRIVATE_KEY || '').trim();
  if (!urlEndpoint || !publicKey || !privateKey) return null;
  if (!/^https:\/\/[a-zA-Z0-9.-]+/i.test(urlEndpoint)) return null;
  return { urlEndpoint, publicKey, privateKey };
}

async function readJsonBody(req: IncomingMessage & { body?: unknown }): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body) as Record<string, unknown>;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function readFirebaseWebApiKey(): string {
  const fromEnv = (process.env.FIREBASE_WEB_API_KEY || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { apiKey?: string };
    return typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '';
  } catch {
    return '';
  }
}

async function verifyFirebaseOwnerToken(idToken: string): Promise<{ ok: boolean; reason?: string }> {
  if (!idToken || idToken.length < 20) return { ok: false, reason: 'missing_token' };
  const apiKey = readFirebaseWebApiKey();
  const ownerEmail = (process.env.ADMIN_OWNER_EMAIL || DEFAULT_OWNER_EMAIL).trim().toLowerCase();
  if (!apiKey || !ownerEmail) return { ok: false, reason: 'missing_api_key' };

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
    if (!lookupRes.ok) return { ok: false, reason: `lookup_${lookupRes.status}` };
    const data = (await lookupRes.json()) as {
      users?: Array<{ email?: string; emailVerified?: boolean; disabled?: boolean }>;
    };
    const user = data?.users?.[0];
    if (!user || user.disabled) return { ok: false, reason: 'user_disabled_or_missing' };
    if (user.emailVerified !== true) return { ok: false, reason: 'email_not_verified' };
    if (typeof user.email !== 'string' || user.email.trim().toLowerCase() !== ownerEmail) {
      return { ok: false, reason: 'wrong_email' };
    }
    return { ok: true };
  } catch {
    clearTimeout(timeoutId);
    return { ok: false, reason: 'lookup_network_error' };
  }
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const authHeader = req.headers.authorization;
  const bearerMatch = typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
  const bearerToken = bearerMatch ? bearerMatch[1].trim() : '';

  const verification = bearerToken
    ? await verifyFirebaseOwnerToken(bearerToken)
    : { ok: false, reason: 'missing_token' };

  if (!verification.ok) {
    const messageByReason: Record<string, string> = {
      missing_token: 'يرجى الضغط على زر ربط حساب جوجل للمالك أولاً لتفعيل الرفع.',
      missing_api_key: 'مفتاح Firebase غير متاح على الخادم (أضف FIREBASE_WEB_API_KEY في Vercel).',
      wrong_email: 'الحساب المتصل حالياً ليس حساب مالك المتجر — يرجى تبديل الحساب.',
      email_not_verified: 'يرجى استخدام حساب جوجل موثّق البريد الإلكتروني.',
    };
    sendJson(res, 401, {
      error: messageByReason[verification.reason || ''] || `تعذر التحقق من حساب المالك (${verification.reason || 'auth_failed'}).`,
      reason: verification.reason || 'auth_failed',
    });
    return;
  }

  const ikConfig = getImageKitConfig();
  if (!ikConfig) {
    sendJson(res, 503, {
      error: 'إعدادات ImageKit غير مكتملة في الخادم (تحقق من المتغيرات الثلاثة في Vercel).',
      notConfigured: true,
    });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch (err: unknown) {
    const message = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE'
      ? 'حجم الطلب يتجاوز الحد المسموح (12 ميغابايت).'
      : 'بيانات الطلب غير صالحة.';
    sendJson(res, 400, { error: message });
    return;
  }

  try {
    const rawDataUrl = typeof body?.dataUrl === 'string' ? body.dataUrl.trim() : '';
    const match = rawDataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      sendJson(res, 400, {
        error: 'صيغة الصورة غير مدعومة. يرجى رفع صورة JPG أو PNG أو WebP أو GIF.',
      });
      return;
    }

    const rawSubtype = match[1].toLowerCase();
    const ext = rawSubtype === 'jpeg' ? 'jpg' : rawSubtype;
    const base64Body = match[2].replace(/\s+/g, '');
    const binaryBuffer = Buffer.from(base64Body, 'base64');

    if (binaryBuffer.length === 0 || binaryBuffer.length > MAX_UPLOAD_BYTES) {
      sendJson(res, 400, {
        error: 'حجم الصورة غير صالح أو يتجاوز 8 ميغابايت.',
      });
      return;
    }

    const rawName = typeof body?.fileName === 'string' ? body.fileName.trim() : '';
    const baseSafeName =
      rawName
        .replace(/\.[^/.]+$/, '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 40) || `lc-item-${Date.now()}`;
    const safeFileName = `${baseSafeName}-${crypto.randomBytes(3).toString('hex')}.${ext}`;

    const rawFolder = typeof body?.folder === 'string' ? body.folder.trim() : '';
    const safeFolder = /^\/[a-zA-Z0-9_/-]{1,64}$/.test(rawFolder)
      ? rawFolder
      : '/lc-store/products';

    const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const form = new FormData();
    form.append('file', new Blob([binaryBuffer], { type: mimeType }), safeFileName);
    form.append('fileName', safeFileName);
    form.append('folder', safeFolder);
    form.append('useUniqueFileName', 'true');

    const basicAuth = Buffer.from(`${ikConfig.privateKey}:`).toString('base64');
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 25000);

    const ikRes = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
      method: 'POST',
      headers: { Authorization: `Basic ${basicAuth}` },
      body: form,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const ikData = (await ikRes.json().catch(() => ({}))) as {
      url?: string;
      fileId?: string;
      size?: number;
      width?: number;
      height?: number;
      message?: string;
    };

    if (!ikRes.ok || typeof ikData?.url !== 'string' || !ikData.url.startsWith('https://')) {
      sendJson(res, 502, {
        error: typeof ikData?.message === 'string' && ikData.message
          ? `فشل الرفع إلى ImageKit: ${ikData.message}`
          : 'تعذر رفع الصورة إلى ImageKit، تحقق من صحة المفاتيح.',
      });
      return;
    }

    const optimizedUrl = ikData.url.includes('?') ? ikData.url : `${ikData.url}?tr=f-auto,q-85`;
    sendJson(res, 200, {
      success: true,
      url: optimizedUrl,
      rawUrl: ikData.url,
      fileId: ikData.fileId || '',
      size: ikData.size || binaryBuffer.length,
      width: ikData.width || 0,
      height: ikData.height || 0,
    });
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    sendJson(res, isAbort ? 504 : 500, {
      error: isAbort
        ? 'انتهت مهلة الرفع إلى ImageKit، حاول مرة أخرى.'
        : 'حدث خطأ غير متوقع أثناء رفع الصورة إلى ImageKit.',
    });
  }
}
