import fs from 'fs';
import path from 'path';
import type { IncomingMessage, ServerResponse } from 'http';

interface FirebaseRestConfig {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey: string;
}

interface CachedCatalog {
  payloadJson: string;
  fetchedAt: number;
  version: number | null;
}

const MEMORY_FRESH_MS = 10 * 60 * 1000; // 10 minutes in-process cache on top of Vercel Edge CDN cache
let memoryCache: CachedCatalog | null = null;
let inFlightFetch: Promise<CachedCatalog | { quotaExceeded: true } | null> | null = null;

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

async function fetchCollection(
  cfg: FirebaseRestConfig,
  collectionName: string,
  maxDocs: number
): Promise<{ items: any[]; status: number }> {
  const dbId = encodeURIComponent(cfg.firestoreDatabaseId);
  const projectId = encodeURIComponent(cfg.projectId);
  const apiKey = encodeURIComponent(cfg.apiKey);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery?key=${apiKey}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collectionName }],
        limit: maxDocs,
      },
    }),
    signal: controller.signal,
    cache: 'no-store',
  });
  clearTimeout(timer);

  if (!res.ok) {
    return { items: [], status: res.status };
  }

  const rows = (await res.json()) as Array<{
    document?: { name?: string; fields?: Record<string, any> };
  }>;
  const items: any[] = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const docItem = row?.document;
      if (!docItem || typeof docItem.name !== 'string') continue;
      const docId = docItem.name.split('/').pop() || '';
      const decoded = decodeFirestoreRestValue({ mapValue: { fields: docItem.fields || {} } }) || {};
      items.push({ id: docId, ...decoded });
    }
  }

  return { items, status: 200 };
}

async function fetchPublicDoc(
  cfg: FirebaseRestConfig,
  collectionName: string,
  docId: string
): Promise<{ data: Record<string, any> | null; status: number }> {
  const dbId = encodeURIComponent(cfg.firestoreDatabaseId);
  const projectId = encodeURIComponent(cfg.projectId);
  const apiKey = encodeURIComponent(cfg.apiKey);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}?key=${apiKey}`;

  const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
  clearTimeout(timer);
  if (!res.ok) {
    return { data: null, status: res.status };
  }
  const docItem = (await res.json()) as { fields?: Record<string, any> };
  if (!docItem?.fields) return { data: null, status: 200 };
  return {
    data: decodeFirestoreRestValue({ mapValue: { fields: docItem.fields } }) || {},
    status: 200,
  };
}

async function loadFreshCatalog(cfg: FirebaseRestConfig): Promise<CachedCatalog | { quotaExceeded: true } | null> {
  try {
    const [productsRes, listsRes, metaRes, categoriesRes, shippingRes] = await Promise.all([
      fetchCollection(cfg, 'products', 250),
      fetchCollection(cfg, 'productLists', 100),
      fetchPublicDoc(cfg, 'settings', 'catalog_meta'),
      fetchPublicDoc(cfg, 'settings', 'store_categories'),
      fetchPublicDoc(cfg, 'settings', 'free_shipping'),
    ]);

    if (
      productsRes.status === 429 ||
      listsRes.status === 429 ||
      metaRes.status === 429 ||
      categoriesRes.status === 429 ||
      shippingRes.status === 429
    ) {
      return { quotaExceeded: true };
    }

    if (productsRes.status !== 200) {
      return null;
    }

    const version =
      typeof metaRes.data?.version === 'number' && Number.isFinite(metaRes.data.version)
        ? metaRes.data.version
        : null;
    const updatedAt = typeof metaRes.data?.updatedAt === 'string' ? metaRes.data.updatedAt : '';
    const categories = Array.isArray(categoriesRes.data?.categories)
      ? categoriesRes.data.categories.filter((c: any) => typeof c === 'string' && c.trim().length > 0)
      : null;
    const freeShipping =
      shippingRes.data && typeof shippingRes.data.enabled === 'boolean'
        ? {
            enabled: shippingRes.data.enabled,
            minOrderAmountIQD: Number(shippingRes.data.minOrderAmountIQD) || 0,
          }
        : null;

    const payload = {
      products: productsRes.items,
      productLists: listsRes.status === 200 ? listsRes.items : [],
      categories,
      freeShipping,
      catalogMeta: version ? { version, updatedAt } : null,
      cachedAt: Date.now(),
    };

    const entry: CachedCatalog = {
      payloadJson: JSON.stringify(payload),
      fetchedAt: Date.now(),
      version,
    };
    memoryCache = entry;
    return entry;
  } catch {
    return null;
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  const now = Date.now();
  // Serve fresh in-process cache without hitting Firestore
  if (memoryCache && now - memoryCache.fetchedAt < MEMORY_FRESH_MS) {
    if (Buffer.byteLength(memoryCache.payloadJson, 'utf8') > 4_200_000) {
      res.statusCode = 200;
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
      res.setHeader('X-LC-Catalog-Cache', 'OVER-SIZE-SKIP');
      res.end(JSON.stringify({ skipCdn: true, reason: 'payload_over_limit_migrate_images' }));
      return;
    }
    res.statusCode = 200;
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=86400');
    res.setHeader('X-LC-Catalog-Cache', 'MEMORY-HIT');
    res.end(memoryCache.payloadJson);
    return;
  }

  const cfg = readFirebaseConfig();
  if (!cfg) {
    res.statusCode = 500;
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'Catalog configuration unavailable' }));
    return;
  }

  if (!inFlightFetch) {
    inFlightFetch = loadFreshCatalog(cfg).finally(() => {
      inFlightFetch = null;
    });
  }
  const result = await inFlightFetch;

  if (result && 'payloadJson' in result) {
    if (Buffer.byteLength(result.payloadJson, 'utf8') > 4_200_000) {
      res.statusCode = 200;
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
      res.setHeader('X-LC-Catalog-Cache', 'OVER-SIZE-SKIP');
      res.end(JSON.stringify({ skipCdn: true, reason: 'payload_over_limit_migrate_images' }));
      return;
    }
    res.statusCode = 200;
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=86400');
    res.setHeader('X-LC-Catalog-Cache', 'MISS');
    res.end(result.payloadJson);
    return;
  }

  // If Firestore temporarily hit quota or errored, still serve stale catalog so shoppers aren't blocked!
  if (memoryCache) {
    res.statusCode = 200;
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=86400');
    res.setHeader('X-LC-Catalog-Cache', 'STALE-FALLBACK');
    res.end(memoryCache.payloadJson);
    return;
  }

  if (result && 'quotaExceeded' in result) {
    res.statusCode = 429;
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    res.end(JSON.stringify({ error: 'Quota limit exceeded', quotaExceeded: true }));
    return;
  }

  res.statusCode = 503;
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ error: 'Catalog temporarily unavailable' }));
}
