import fs from 'fs';
import path from 'path';
import type { IncomingMessage, ServerResponse } from 'http';
import webPush from 'web-push';

const DEFAULT_VAPID_SUBJECT = 'mailto:h1234h123433456789@gmail.com';
const MAX_BODY_BYTES = 16 * 1024;
const ORDER_DEDUP_TTL_MS = 10 * 60 * 1000;
const recentNotifiedOrders = new Map<string, number>();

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

function formatIQD(amount: number): string {
  const safe = Math.max(0, Math.round(Number(amount) || 0));
  return `${safe.toLocaleString('en-US')} د.ع`;
}

async function fetchOrderDoc(cfg: FirebaseRestConfig, orderId: string): Promise<Record<string, any> | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/orders/${encodeURIComponent(orderId)}?key=${encodeURIComponent(cfg.apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, any> };
    if (!json?.fields) return null;
    return decodeFirestoreRestValue({ mapValue: { fields: json.fields } }) || null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function fetchPushSubscriptions(
  cfg: FirebaseRestConfig
): Promise<Array<{ id: string; endpoint: string; keys: { p256dh: string; auth: string } }>> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents:runQuery?key=${encodeURIComponent(cfg.apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'pushSubscriptions' }],
          limit: 20,
        },
      }),
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      document?: { name?: string; fields?: Record<string, any> };
    }>;
    const out: Array<{ id: string; endpoint: string; keys: { p256dh: string; auth: string } }> = [];
    for (const row of rows || []) {
      const docItem = row?.document;
      if (!docItem?.name || !docItem?.fields) continue;
      const id = docItem.name.split('/').pop() || '';
      const decoded = decodeFirestoreRestValue({ mapValue: { fields: docItem.fields } }) || {};
      const endpoint = typeof decoded.endpoint === 'string' ? decoded.endpoint.trim() : '';
      const p256dh = typeof decoded.keys?.p256dh === 'string' ? decoded.keys.p256dh.trim() : '';
      const auth = typeof decoded.keys?.auth === 'string' ? decoded.keys.auth.trim() : '';
      if (id && isTrustedPushEndpoint(endpoint) && p256dh && auth) {
        out.push({ id, endpoint, keys: { p256dh, auth } });
      }
    }
    return out;
  } catch {
    clearTimeout(timer);
    return [];
  }
}

async function deleteExpiredSubscription(cfg: FirebaseRestConfig, subId: string): Promise<void> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/pushSubscriptions/${encodeURIComponent(subId)}?key=${encodeURIComponent(cfg.apiKey)}`;
  try {
    await fetch(url, { method: 'DELETE' });
  } catch {
    // ignore cleanup failure
  }
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const vapid = getVapidConfig();
  if (!vapid) {
    sendJson(res, 200, { sent: 0, configured: false });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: 'بيانات غير صالحة' });
    return;
  }

  const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(orderId)) {
    sendJson(res, 400, { error: 'معرّف الطلب غير صالح' });
    return;
  }

  const now = Date.now();
  // Prune old dedup entries
  for (const [k, ts] of recentNotifiedOrders.entries()) {
    if (now - ts > ORDER_DEDUP_TTL_MS) recentNotifiedOrders.delete(k);
  }
  if (recentNotifiedOrders.has(orderId)) {
    sendJson(res, 200, { sent: 0, deduplicated: true });
    return;
  }

  const cfg = readFirebaseConfig();
  if (!cfg) {
    sendJson(res, 500, { error: 'إعدادات قاعدة البيانات غير متوفرة' });
    return;
  }

  const order = await fetchOrderDoc(cfg, orderId);
  if (!order || order.status !== 'pending') {
    sendJson(res, 404, { error: 'الطلب غير موجود أو تم التعامل معه مسبقاً' });
    return;
  }

  const subscriptions = await fetchPushSubscriptions(cfg);
  if (subscriptions.length === 0) {
    sendJson(res, 200, { sent: 0, configured: true, noSubscribers: true });
    return;
  }

  recentNotifiedOrders.set(orderId, now);

  const itemsCount = Array.isArray(order.items)
    ? order.items.reduce((sum: number, it: any) => sum + Math.max(1, Number(it?.quantity) || 1), 0)
    : 1;
  const customerName = String(order.customer?.name || 'زبون جديد').slice(0, 60);
  const customerCity = String(order.customer?.city || 'العراق').slice(0, 40);
  const orderNumber = String(order.orderNumber || '').slice(0, 30);
  const totalAmount = Number(order.totalUSD ?? order.subtotalUSD ?? 0) || 0;

  const payload = JSON.stringify({
    title: orderNumber ? `طلب جديد ${orderNumber}` : 'طلب جديد وارد للمتجر',
    body: `${customerName} · ${customerCity} · ${itemsCount} ${itemsCount === 1 ? 'قطعة' : 'قطع'} · ${formatIQD(totalAmount)}`,
    icon: '/pwa-192x192.png',
    tag: `lc-order-${orderId}`,
    data: {
      url: '/',
      orderId,
    },
  });

  webPush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  let sent = 0;
  let removed = 0;
  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webPush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          payload,
          { TTL: 86400, urgency: 'high' }
        );
        sent += 1;
      } catch (err: any) {
        const statusCode = err?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          removed += 1;
          await deleteExpiredSubscription(cfg, sub.id);
        }
      }
    })
  );

  sendJson(res, 200, { sent, removed, configured: true });
}
