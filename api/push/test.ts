import fs from 'fs';
import path from 'path';
import type { IncomingMessage, ServerResponse } from 'http';
import webPush from 'web-push';

const DEFAULT_VAPID_SUBJECT = 'mailto:h1234h123433456789@gmail.com';
const MAX_BODY_BYTES = 16 * 1024;

interface FirebaseRestConfig {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey: string;
}

function sendJson(res: ServerResponse, statusCode: number, payload: Record<string, unknown>) {
  res.statusCode = statusCode;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function getVapidConfig() {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || DEFAULT_VAPID_SUBJECT).trim();
  if (publicKey.length < 20 || privateKey.length < 20) return null;
  return { publicKey, privateKey, subject };
}

function isTrustedPushEndpoint(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'fcm.googleapis.com' ||
      host.endsWith('.push.services.mozilla.com') ||
      host === 'push.services.mozilla.com' ||
      host.endsWith('.push.apple.com') ||
      host === 'push.apple.com' ||
      host.endsWith('.notify.windows.com') ||
      host === 'notify.windows.com'
    );
  } catch {
    return false;
  }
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
    if (total > MAX_BODY_BYTES) throw new Error('PAYLOAD_TOO_LARGE');
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function readFirebaseConfig(): FirebaseRestConfig | null {
  try {
    const raw = fs.readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as Partial<FirebaseRestConfig>;
    if (!parsed.projectId || !parsed.apiKey) return null;
    return {
      projectId: parsed.projectId,
      firestoreDatabaseId: parsed.firestoreDatabaseId || '(default)',
      apiKey: process.env.FIREBASE_WEB_API_KEY || parsed.apiKey,
    };
  } catch {
    return null;
  }
}

function decodeFirestoreRestValue(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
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

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const vapid = getVapidConfig();
  if (!vapid) {
    sendJson(res, 503, {
      error: 'مفاتيح إشعارات الخلفية غير مضافة بعد في إعدادات السيرفر.',
      configured: false,
    });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'بيانات غير صالحة' });
    return;
  }

  const targets: Array<{ endpoint: string; keys: { p256dh: string; auth: string } }> = [];
  const rawSub = body?.subscription as
    | { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }
    | undefined;

  if (
    rawSub &&
    typeof rawSub.endpoint === 'string' &&
    isTrustedPushEndpoint(rawSub.endpoint.trim()) &&
    typeof rawSub.keys?.p256dh === 'string' &&
    rawSub.keys.p256dh.trim() &&
    typeof rawSub.keys?.auth === 'string' &&
    rawSub.keys.auth.trim()
  ) {
    targets.push({
      endpoint: rawSub.endpoint.trim(),
      keys: {
        p256dh: rawSub.keys.p256dh.trim(),
        auth: rawSub.keys.auth.trim(),
      },
    });
  } else {
    const cfg = readFirebaseConfig();
    if (cfg) {
      try {
        const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents:runQuery?key=${encodeURIComponent(cfg.apiKey)}`;
        const queryRes = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'pushSubscriptions' }],
              limit: 20,
            },
          }),
          cache: 'no-store',
        });
        if (queryRes.ok) {
          const rows = (await queryRes.json()) as Array<{ document?: { fields?: Record<string, any> } }>;
          for (const row of rows || []) {
            if (!row?.document?.fields) continue;
            const decoded = decodeFirestoreRestValue({ mapValue: { fields: row.document.fields } }) || {};
            const endpoint = typeof decoded.endpoint === 'string' ? decoded.endpoint.trim() : '';
            const p256dh = typeof decoded.keys?.p256dh === 'string' ? decoded.keys.p256dh.trim() : '';
            const auth = typeof decoded.keys?.auth === 'string' ? decoded.keys.auth.trim() : '';
            if (isTrustedPushEndpoint(endpoint) && p256dh && auth) {
              targets.push({ endpoint, keys: { p256dh, auth } });
            }
          }
        }
      } catch {
        // ignore
      }
    }
  }

  if (targets.length === 0) {
    sendJson(res, 404, { error: 'لا توجد أجهزة مفعّلة لإشعارات الخلفية حالياً.' });
    return;
  }

  webPush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  const payload = JSON.stringify({
    title: 'تجربة إشعارات الخلفية',
    body: 'إشعارات الطلبات الجديدة شغّالة بنجاح حتى والموقع مسدود!',
    icon: '/pwa-192x192.png',
    tag: `lc-test-${Date.now()}`,
    data: { url: '/' },
  });

  let sent = 0;
  let lastError = '';
  await Promise.all(
    targets.map(async (sub) => {
      try {
        await webPush.sendNotification(sub, payload, { TTL: 300, urgency: 'high' });
        sent += 1;
      } catch (err: any) {
        lastError = String(err?.body || err?.message || 'push_failed').slice(0, 120);
      }
    })
  );

  if (sent === 0) {
    sendJson(res, 502, { error: `تعذر إرسال الإشعار التجريبي: ${lastError || 'خطأ غير معروف'}` });
    return;
  }

  sendJson(res, 200, { sent, configured: true });
}
