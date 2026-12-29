import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import { 
  getFirestore, 
  initializeFirestore,
  setLogLevel,
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  updateDoc, 
  onSnapshot, 
  getDocFromServer,
  getDocsFromServer,
  getDocs,
  query,
  where,
  limit,
  getDoc,
  writeBatch,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { Product, ProductList, Order, OrderAuditLog, ProfitSettlement, User, AdminStaffMember, FreeShippingConfig, sortProductLists } from '../types';
import { hashPin, hashPassword, verifyPassword, verifyPin, sanitizeInput } from '../utils/security';

export const STORE_OWNER_ADMIN_EMAIL = 'h1234h123433456789@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
  };
}

// Suppress noisy internal @firebase/firestore 10-second connection timeout warnings
// when operating on mobile networks or switching to offline cache mode.
try {
  setLogLevel('silent');
} catch {
  // ignore
}

// Initialize Firebase App
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

const isIOSDevice =
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

// CRITICAL: On iOS (Safari & iPhone Chrome WKWebView), WebChannel streams frequently hang on mobile/VPN networks.
// Force long-polling on iOS and auto-detect elsewhere, always binding the explicit firestoreDatabaseId.
// Also enable persistentLocalCache when available to eliminate redundant repeat reads across sessions.
export const db = (() => {
  const transportOpts = isIOSDevice
    ? { experimentalForceLongPolling: true }
    : { experimentalAutoDetectLongPolling: true };
  try {
    return initializeFirestore(
      app,
      {
        ...transportOpts,
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(app, transportOpts, firebaseConfig.firestoreDatabaseId);
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
})();
export const auth = getAuth(app);

export async function signInWithGooglePopup(): Promise<FirebaseUser> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function onFirebaseAuthChanged(callback: (user: FirebaseUser | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function checkIsFirebaseAdmin(firebaseUser: FirebaseUser | null): Promise<boolean> {
  if (!firebaseUser || !firebaseUser.emailVerified) return false;
  if (firebaseUser.email?.toLowerCase() === STORE_OWNER_ADMIN_EMAIL) return true;
  try {
    const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
    return adminSnap.exists() && adminSnap.data()?.role === 'admin';
  } catch {
    return false;
  }
}

// Universal helper to recursively strip out any 'undefined' values from objects before writing to Firestore.
// Firestore does not accept 'undefined' fields and throws a write validation exception.
export function sanitizeDocData(obj: any): any {
  if (obj === null || obj === undefined) return null;
  if (Array.isArray(obj)) {
    return obj.map(item => sanitizeDocData(item));
  }
  if (typeof obj === 'object') {
    const cleaned: any = {};
    for (const key in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        const val = obj[key];
        if (val !== undefined) {
          cleaned[key] = sanitizeDocData(val);
        }
      }
    }
    return cleaned;
  }
  return obj;
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: errMessage,
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
    },
    operationType,
    path
  };

  const lowerMsg = errMessage.toLowerCase();
  const isTransientOffline =
    lowerMsg.includes('client is offline') ||
    lowerMsg.includes('could not reach cloud firestore backend') ||
    lowerMsg.includes('unavailable') ||
    lowerMsg.includes('network-request-failed');

  if (isTransientOffline) {
    console.warn('Firestore operating in offline/cached mode:', errInfo.path);
    return errInfo;
  }

  console.error('Firestore Error: ', JSON.stringify(errInfo));

  // Check strictly for Firestore Daily Quota Limits (resource-exhausted / quota exceeded)
  // Avoid matching payload-size errors like "exceeds the maximum allowed size"
  const isQuota = 
    lowerMsg.includes('quota exceeded') ||
    lowerMsg.includes('quota metric') ||
    lowerMsg.includes('resource-exhausted') ||
    lowerMsg.includes('resource_exhausted');

  if (isQuota) {
    setQuotaExceededInSession();
    try {
      window.dispatchEvent(new CustomEvent('firestore-quota-exceeded', { detail: errInfo }));
    } catch {
      // Ignore in non-browser environments
    }
  }

  return errInfo;
}

let isQuotaExceeded = false;

export function isQuotaExceededInSession(): boolean {
  if (isQuotaExceeded) return true;
  try {
    return sessionStorage.getItem('lc_firestore_quota_exceeded') === 'true';
  } catch {
    return false;
  }
}

export function setQuotaExceededInSession() {
  isQuotaExceeded = true;
  try {
    sessionStorage.setItem('lc_firestore_quota_exceeded', 'true');
  } catch {
    // ignore
  }
}

export function clearQuotaExceededFlag() {
  isQuotaExceeded = false;
  try {
    sessionStorage.removeItem('lc_firestore_quota_exceeded');
  } catch {
    // ignore
  }
}

export interface PublicCatalogBundle {
  products: Product[];
  productLists: ProductList[];
  categories: string[] | null;
  freeShipping: FreeShippingConfig | null;
  catalogMeta: CatalogMeta | null;
  cachedAt: number;
  quotaExceeded?: boolean;
}

/**
 * Fetches the public storefront catalog via the CDN-cached backend endpoint (/api/catalog).
 * On cache hit this consumes 0 Firestore read units for visitors.
 */
export async function fetchPublicCatalogFromCdn(): Promise<PublicCatalogBundle | { quotaExceeded: true } | null> {
  if (typeof fetch === 'undefined') return null;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch('/api/catalog', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timeoutId);

    if (res.status === 429) {
      setQuotaExceededInSession();
      return { quotaExceeded: true };
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('application/json')) {
      return null;
    }
    const data = (await res.json()) as Partial<PublicCatalogBundle>;
    if (!Array.isArray(data?.products)) {
      return null;
    }
    return {
      products: data.products,
      productLists: Array.isArray(data.productLists) ? sortProductLists(data.productLists) : [],
      categories: Array.isArray(data.categories) ? data.categories : null,
      freeShipping:
        data.freeShipping && typeof data.freeShipping.enabled === 'boolean'
          ? {
              enabled: data.freeShipping.enabled,
              minOrderAmountIQD: Math.max(1000, Math.floor(Number(data.freeShipping.minOrderAmountIQD) || 50000)),
            }
          : null,
      catalogMeta:
        data.catalogMeta && typeof data.catalogMeta.version === 'number'
          ? data.catalogMeta
          : null,
      cachedAt: typeof data.cachedAt === 'number' ? data.cachedAt : Date.now(),
    };
  } catch {
    clearTimeout(timeoutId);
    return null;
  }
}

// Test connection on boot (non-blocking with fast timeout)
export async function testConnection(): Promise<boolean> {
  try {
    const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 1200));
    const check = getDocFromServer(doc(db, 'test', 'connection'))
      .then(() => true)
      .catch((error) => {
        if (error instanceof Error && error.message.includes('the client is offline')) {
          console.warn('Firebase client offline, caching enabled.');
        }
        return true;
      });
    return await Promise.race([check, timeout]);
  } catch {
    return true;
  }
}

// ================= DIRECT HTTPS REST FALLBACK (FOR iOS CHROME / RESTRICTED NETWORKS) =================

function decodeFirestoreRestValue(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    const arr = val.arrayValue?.values;
    return Array.isArray(arr) ? arr.map(decodeFirestoreRestValue) : [];
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const k of Object.keys(fields)) {
      out[k] = decodeFirestoreRestValue(fields[k]);
    }
    return out;
  }
  return null;
}

async function fetchCollectionViaRest<T>(collectionName: string, pageSize = 250): Promise<T[] | null> {
  if (typeof fetch === 'undefined') return null;
  try {
    const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)');
    const projectId = encodeURIComponent(firebaseConfig.projectId);
    const apiKey = encodeURIComponent(firebaseConfig.apiKey || '');
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 14000);
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery?key=${apiKey}`;

    const res: Response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          limit: pageSize,
        },
      }),
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      if (res.status === 429) {
        setQuotaExceededInSession();
      }
      return null;
    }

    const rows: Array<{ document?: { name?: string; fields?: Record<string, any> } }> = await res.json();
    const results: T[] = [];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        const docItem = row?.document;
        if (!docItem || typeof docItem.name !== 'string') continue;
        const docId = docItem.name.split('/').pop() || '';
        const decoded = decodeFirestoreRestValue({ mapValue: { fields: docItem.fields || {} } }) || {};
        results.push({ id: docId, ...decoded } as T);
      }
    }

    return results;
  } catch {
    return null;
  }
}

async function fetchDocumentViaRest<T>(collectionName: string, docId: string): Promise<T | null> {
  if (typeof fetch === 'undefined') return null;
  try {
    const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)');
    const projectId = encodeURIComponent(firebaseConfig.projectId);
    const apiKey = encodeURIComponent(firebaseConfig.apiKey || '');
    const col = encodeURIComponent(collectionName);
    const id = encodeURIComponent(docId);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents/${col}/${id}?key=${apiKey}`;

    const res: Response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    clearTimeout(timeoutId);

    if (!res.ok) {
      if (res.status === 429) {
        setQuotaExceededInSession();
      }
      return null;
    }

    const docItem: { name?: string; fields?: Record<string, any> } = await res.json();
    if (!docItem || !docItem.fields) return null;
    const decoded = decodeFirestoreRestValue({ mapValue: { fields: docItem.fields } }) || {};
    return { id: docId, ...decoded } as T;
  } catch {
    return null;
  }
}

// ================= CATALOG VERSION GATE (QUOTA PROTECTION) =================

export interface CatalogMeta {
  version: number;
  updatedAt: string;
}

export async function fetchCatalogMetaFromServer(): Promise<CatalogMeta | null> {
  if (isQuotaExceededInSession()) return null;
  const docRef = doc(db, 'settings', 'catalog_meta');
  try {
    const sdkFetch = async (): Promise<CatalogMeta | null> => {
      const snap = await getDocFromServer(docRef);
      if (!snap.exists()) return null;
      const data = snap.data();
      if (data && typeof data.version === 'number') {
        return {
          version: data.version,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
        };
      }
      return null;
    };

    let sdkFailed = false;
    const meta = await Promise.race([
      sdkFetch().catch((err) => {
        sdkFailed = true;
        handleFirestoreError(err, OperationType.GET, 'settings/catalog_meta');
        return undefined;
      }),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3500)),
    ]);

    if (meta !== undefined) {
      return meta;
    }
    if (isQuotaExceededInSession() || sdkFailed) {
      return null;
    }

    const restMeta = await fetchDocumentViaRest<CatalogMeta>('settings', 'catalog_meta');
    if (restMeta && typeof restMeta.version === 'number') {
      return restMeta;
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/catalog_meta');
    return null;
  }
}

export async function bumpCatalogMetaVersion(): Promise<number | null> {
  const nextVersion = Date.now();
  const nextUpdatedAt = new Date().toISOString();
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('lc-catalog-meta-bumped', {
          detail: { version: nextVersion, updatedAt: nextUpdatedAt },
        })
      );
    }
  } catch {
    // ignore
  }
  if (isQuotaExceededInSession()) return null;
  try {
    const docRef = doc(db, 'settings', 'catalog_meta');
    await setDoc(
      docRef,
      {
        version: nextVersion,
        updatedAt: nextUpdatedAt,
      },
      { merge: true }
    );
    return nextVersion;
  } catch {
    return null;
  }
}

// ================= REAL-TIME SUBSCRIBERS =================

export function subscribeToProducts(
  onSuccess: (products: Product[]) => void,
  onError?: (err: unknown) => void
) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping subscribeToProducts: Firestore quota exceeded.');
    return () => {};
  }
  const q = query(collection(db, 'products'), limit(250));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: Product[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...(docSnap.data() as Omit<Product, 'id'>) });
      });
      onSuccess(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'products');
      if (onError) onError(error);
    }
  );
}

export function subscribeToProductLists(
  onSuccess: (lists: ProductList[]) => void,
  onError?: (err: unknown) => void
) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping subscribeToProductLists: Firestore quota exceeded.');
    return () => {};
  }
  const q = query(collection(db, 'productLists'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const lists: ProductList[] = [];
      snapshot.forEach((docSnap) => {
        lists.push({ id: docSnap.id, ...(docSnap.data() as Omit<ProductList, 'id'>) });
      });
      onSuccess(sortProductLists(lists));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'productLists');
      if (onError) onError(error);
    }
  );
}

export function subscribeToOrders(
  onSuccess: (
    orders: Order[], 
    changes?: { type: 'added' | 'modified' | 'removed'; order: Order }[], 
    isInitial?: boolean
  ) => void,
  onError?: (err: unknown) => void
) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping subscribeToOrders: Firestore quota exceeded.');
    return () => {};
  }
  const q = query(collection(db, 'orders'), limit(250));
  let isInitial = true;

  return onSnapshot(
    q,
    (snapshot) => {
      const orders: Order[] = [];
      const changes: { type: 'added' | 'modified' | 'removed'; order: Order }[] = [];

      snapshot.forEach((docSnap) => {
        orders.push({ id: docSnap.id, ...(docSnap.data() as Omit<Order, 'id'>) });
      });

      if (!isInitial) {
        snapshot.docChanges().forEach((change) => {
          const order = { id: change.doc.id, ...(change.doc.data() as Omit<Order, 'id'>) };
          changes.push({ type: change.type, order });
        });
      }

      // Sort orders descending by createdAt
      orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onSuccess(orders, changes, isInitial);
      isInitial = false;
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'orders');
      if (onError) onError(error);
    }
  );
}

// Scoped customer-only order listener (avoids reading all store orders for regular shoppers)
export function subscribeToCustomerOrders(
  ownerUid: string,
  onSuccess: (
    orders: Order[],
    changes?: { type: 'added' | 'modified' | 'removed'; order: Order }[],
    isInitial?: boolean
  ) => void,
  onError?: (err: unknown) => void
) {
  if (!ownerUid || isQuotaExceededInSession()) {
    return () => {};
  }
  const q = query(collection(db, 'orders'), where('ownerUid', '==', ownerUid), limit(50));
  let isInitial = true;

  return onSnapshot(
    q,
    (snapshot) => {
      const orders: Order[] = [];
      const changes: { type: 'added' | 'modified' | 'removed'; order: Order }[] = [];

      snapshot.forEach((docSnap) => {
        orders.push({ id: docSnap.id, ...(docSnap.data() as Omit<Order, 'id'>) });
      });

      if (!isInitial) {
        snapshot.docChanges().forEach((change) => {
          const order = { id: change.doc.id, ...(change.doc.data() as Omit<Order, 'id'>) };
          changes.push({ type: change.type, order });
        });
      }

      orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onSuccess(orders, changes, isInitial);
      isInitial = false;
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'orders');
      if (onError) onError(error);
    }
  );
}

export async function fetchCustomerOrdersFromServer(ownerUid: string): Promise<Order[] | null> {
  if (!ownerUid || isQuotaExceededInSession()) return null;
  try {
    const q = query(collection(db, 'orders'), where('ownerUid', '==', ownerUid), limit(50));
    let snapshot;
    try {
      snapshot = await getDocsFromServer(q);
    } catch {
      snapshot = await getDocs(q);
    }
    const orders: Order[] = [];
    snapshot.forEach((docSnap) => {
      orders.push({ id: docSnap.id, ...(docSnap.data() as Omit<Order, 'id'>) });
    });
    orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return orders;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'orders');
    return null;
  }
}

// ================= SERVER-FIRST SYNC HELPERS (iPhone / Android Cross-Device) =================

export async function fetchProductsFromServer(): Promise<Product[] | null> {
  if (isQuotaExceededInSession()) return null;
  const q = query(collection(db, 'products'), limit(250));
  try {
    const sdkFetch = async (): Promise<Product[]> => {
      const snapshot = await getDocsFromServer(q);
      const items: Product[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...(docSnap.data() as Omit<Product, 'id'>) });
      });
      return items;
    };

    let sdkFailed = false;
    const items = await Promise.race([
      sdkFetch().catch((err) => {
        sdkFailed = true;
        handleFirestoreError(err, OperationType.LIST, 'products');
        return null;
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 15000)),
    ]);

    if (items && Array.isArray(items)) {
      return items;
    }

    if (isQuotaExceededInSession()) return null;

    // Fallback to direct HTTPS REST API only if SDK stalled (not on quota/auth error)
    if (!sdkFailed) {
      const restItems = await fetchCollectionViaRest<Product>('products', 250);
      if (restItems && Array.isArray(restItems)) {
        return restItems;
      }
    }

    // Last resort: cached SDK read (0 server read units)
    const cachedSnap = await getDocs(q).catch(() => null);
    if (cachedSnap && !cachedSnap.empty) {
      const cachedItems: Product[] = [];
      cachedSnap.forEach((docSnap) => {
        cachedItems.push({ id: docSnap.id, ...(docSnap.data() as Omit<Product, 'id'>) });
      });
      return cachedItems;
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'products');
    return null;
  }
}

export async function fetchProductListsFromServer(): Promise<ProductList[] | null> {
  if (isQuotaExceededInSession()) return null;
  const q = query(collection(db, 'productLists'), limit(100));
  try {
    const sdkFetch = async (): Promise<ProductList[]> => {
      const snapshot = await getDocsFromServer(q);
      const lists: ProductList[] = [];
      snapshot.forEach((docSnap) => {
        lists.push({ id: docSnap.id, ...(docSnap.data() as Omit<ProductList, 'id'>) });
      });
      return lists;
    };

    let sdkFailed = false;
    const lists = await Promise.race([
      sdkFetch().catch((err) => {
        sdkFailed = true;
        handleFirestoreError(err, OperationType.LIST, 'productLists');
        return null;
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 12000)),
    ]);

    if (lists && Array.isArray(lists)) {
      return sortProductLists(lists);
    }

    if (isQuotaExceededInSession()) return null;

    if (!sdkFailed) {
      const restLists = await fetchCollectionViaRest<ProductList>('productLists', 100);
      if (restLists && Array.isArray(restLists)) {
        return sortProductLists(restLists);
      }
    }

    const cachedSnap = await getDocs(q).catch(() => null);
    if (cachedSnap && !cachedSnap.empty) {
      const cachedLists: ProductList[] = [];
      cachedSnap.forEach((docSnap) => {
        cachedLists.push({ id: docSnap.id, ...(docSnap.data() as Omit<ProductList, 'id'>) });
      });
      return sortProductLists(cachedLists);
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'productLists');
    return null;
  }
}

export async function fetchOrdersFromServer(): Promise<Order[] | null> {
  if (isQuotaExceededInSession()) return null;
  try {
    const q = query(collection(db, 'orders'), limit(120));
    let snapshot;
    try {
      snapshot = await getDocsFromServer(q);
    } catch {
      snapshot = await getDocs(q);
    }
    const orders: Order[] = [];
    snapshot.forEach((docSnap) => {
      orders.push({ id: docSnap.id, ...(docSnap.data() as Omit<Order, 'id'>) });
    });
    orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return orders;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'orders');
    return null;
  }
}

// ================= FIRESTORE MUTATIONS =================

export async function saveProductToFirestore(
  product: Product,
  options?: { skipBumpMeta?: boolean }
) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping saveProductToFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const docRef = doc(db, 'products', product.id);
    await setDoc(docRef, sanitizeDocData(product));
    if (!options?.skipBumpMeta) {
      bumpCatalogMetaVersion();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `products/${product.id}`);
    throw error;
  }
}

export async function updateProductStockInFirestore(product: Product) {
  if (isQuotaExceededInSession()) {
    throw new Error('FIRESTORE_QUOTA_EXCEEDED');
  }
  try {
    const docRef = doc(db, 'products', product.id);
    const safeStock = Math.max(0, Math.floor(Number(product.stockCount) || 0));
    const payload: Record<string, unknown> = {
      stockCount: safeStock,
      inStock: safeStock > 0
    };
    if (Array.isArray(product.variantOptions) && product.variantOptions.length > 0) {
      const cleanedVariants = product.variantOptions
        .filter((v) => v && typeof v.name === 'string' && v.name.trim().length > 0)
        .map((v) => ({
          name: v.name.trim(),
          stockCount: Math.max(0, Math.floor(Number(v.stockCount) || 0)),
          ...(v.image && typeof v.image === 'string' && v.image.trim() ? { image: v.image.trim() } : {})
        }));
      payload.variantOptions = cleanedVariants;
      payload.customOptions = cleanedVariants.map((v) => v.name);
    }
    await updateDoc(docRef, sanitizeDocData(payload));
    bumpCatalogMetaVersion();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `products/${product.id}`);
    throw error;
  }
}

export async function deleteProductFromFirestore(productId: string) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping deleteProductFromFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const docRef = doc(db, 'products', productId);
    await deleteDoc(docRef);
    bumpCatalogMetaVersion();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
    throw error;
  }
}

export async function saveProductListToFirestore(list: ProductList) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping saveProductListToFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const docRef = doc(db, 'productLists', list.id);
    await setDoc(docRef, sanitizeDocData(list), { merge: true });
    bumpCatalogMetaVersion();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `productLists/${list.id}`);
    throw error;
  }
}

export async function saveProductListsOrderToFirestore(orderedLists: ProductList[]) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping saveProductListsOrderToFirestore: Firestore quota exceeded.');
    return;
  }
  if (!orderedLists || orderedLists.length === 0) return;
  try {
    const batch = writeBatch(db);
    orderedLists.forEach((list, idx) => {
      const docRef = doc(db, 'productLists', list.id);
      batch.set(docRef, sanitizeDocData({ ...list, sortOrder: idx }), { merge: true });
    });
    await batch.commit();
    bumpCatalogMetaVersion();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'productLists/reorder');
    throw error;
  }
}

export async function deleteProductListFromFirestore(listId: string) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping deleteProductListFromFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const docRef = doc(db, 'productLists', listId);
    await deleteDoc(docRef);
    bumpCatalogMetaVersion();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `productLists/${listId}`);
    throw error;
  }
}

export async function saveOrderToFirestore(order: Order) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping saveOrderToFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const docRef = doc(db, 'orders', order.id);
    await setDoc(docRef, sanitizeDocData(order));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orders/${order.id}`);
    throw error;
  }
}

export async function updateOrderStatusInFirestore(
  orderId: string,
  status: Order['status'],
  options?: { stockDeducted?: boolean; adminNotes?: string }
) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping updateOrderStatusInFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const docRef = doc(db, 'orders', orderId);
    const payload: Record<string, unknown> = {
      status,
      stockDeducted:
        typeof options?.stockDeducted === 'boolean'
          ? options.stockDeducted
          : status === 'approved' || status === 'delivered'
    };
    if (typeof options?.adminNotes === 'string') {
      payload.adminNotes = options.adminNotes.slice(0, 500);
    }
    await updateDoc(docRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
    throw error;
  }
}

export async function updateOrderPricingInFirestore(
  orderId: string,
  updates: {
    items: Order['items'];
    subtotalUSD: number;
    shippingUSD: number;
    totalUSD: number;
    isFreeShipping: boolean;
  }
) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping updateOrderPricingInFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const docRef = doc(db, 'orders', orderId);
    await updateDoc(docRef, sanitizeDocData(updates));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
    throw error;
  }
}

export async function updateOrderItemsInFirestore(orderId: string, items: Order['items']) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping updateOrderItemsInFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const docRef = doc(db, 'orders', orderId);
    await updateDoc(docRef, { items: sanitizeDocData(items) });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
    throw error;
  }
}

export async function deleteOrderFromFirestore(orderId: string) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping deleteOrderFromFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const docRef = doc(db, 'orders', orderId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `orders/${orderId}`);
    throw error;
  }
}

export async function deleteDeliveredOrdersBatchFromFirestore(orderIds: string[]): Promise<number> {
  const uniqueIds = Array.from(new Set(orderIds.filter((id) => typeof id === 'string' && id.trim().length > 0)));
  if (uniqueIds.length === 0) return 0;
  if (isQuotaExceededInSession()) {
    console.warn('Skipping deleteDeliveredOrdersBatchFromFirestore: Firestore quota exceeded.');
    return 0;
  }
  const CHUNK_SIZE = 450;
  let deletedCount = 0;
  try {
    for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
      const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const orderId of chunk) {
        batch.delete(doc(db, 'orders', orderId));
      }
      await batch.commit();
      deletedCount += chunk.length;
    }
    return deletedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'orders/batch-clear-delivered');
    throw error;
  }
}

// Atomically save an immutable ProfitSettlement archive record AND delete cleared delivered orders
export async function saveProfitSettlementAndClearDeliveredOrders(
  settlement: ProfitSettlement,
  orderIds: string[]
): Promise<number> {
  const uniqueIds = Array.from(new Set(orderIds.filter((id) => typeof id === 'string' && id.trim().length > 0)));
  if (isQuotaExceededInSession()) {
    console.warn('Skipping saveProfitSettlementAndClearDeliveredOrders: Firestore quota exceeded.');
    return 0;
  }

  const sanitizedSettlement: Record<string, any> = {
    id: sanitizeInput(settlement.id, 128).replace(/[^a-zA-Z0-9_\-]/g, '') || `stl-${Date.now()}`,
    settledAt: sanitizeInput(settlement.settledAt || new Date().toISOString(), 64),
    settledAtMs: Math.max(1, Math.floor(Number(settlement.settledAtMs) || Date.now())),
    periodStart: sanitizeInput(settlement.periodStart || '', 64),
    periodEnd: sanitizeInput(settlement.periodEnd || '', 64),
    ordersCount: Math.max(1, Math.min(100000, Math.floor(Number(settlement.ordersCount) || uniqueIds.length || 1))),
    itemsCount: Math.max(0, Math.min(1000000, Math.floor(Number(settlement.itemsCount) || 0))),
    revenueIQD: Math.max(0, Math.min(1000000000, Math.round(Number(settlement.revenueIQD) || 0))),
    costIQD: Math.max(0, Math.min(1000000000, Math.round(Number(settlement.costIQD) || 0))),
    netProfitIQD: Math.max(-1000000000, Math.min(1000000000, Math.round(Number(settlement.netProfitIQD) || 0))),
  };
  if (settlement.settledBy && settlement.settledBy.trim()) {
    sanitizedSettlement.settledBy = sanitizeInput(settlement.settledBy.trim(), 100);
  }
  if (settlement.note && settlement.note.trim()) {
    sanitizedSettlement.note = sanitizeInput(settlement.note.trim(), 300);
  }
  if (Array.isArray(settlement.ordersSnapshot) && settlement.ordersSnapshot.length > 0) {
    sanitizedSettlement.ordersSnapshot = settlement.ordersSnapshot.slice(0, 100).map((s) => {
      const entry: Record<string, any> = {
        orderNumber: sanitizeInput(s.orderNumber || '', 40),
        customerName: sanitizeInput(s.customerName || '', 120),
        city: sanitizeInput(s.city || '', 60),
        revenueIQD: Math.max(0, Math.round(Number(s.revenueIQD) || 0)),
        costIQD: Math.max(0, Math.round(Number(s.costIQD) || 0)),
        netProfitIQD: Math.round(Number(s.netProfitIQD) || 0),
        itemsCount: Math.max(0, Math.floor(Number(s.itemsCount) || 0)),
        createdAt: sanitizeInput(s.createdAt || '', 64),
      };
      if (s.itemsSummary && s.itemsSummary.trim()) {
        entry.itemsSummary = sanitizeInput(s.itemsSummary.trim(), 300);
      }
      return entry;
    });
  }
  if (Array.isArray(settlement.productsSnapshot) && settlement.productsSnapshot.length > 0) {
    sanitizedSettlement.productsSnapshot = settlement.productsSnapshot.slice(0, 100).map((p) => {
      const entry: Record<string, any> = {
        name: sanitizeInput(p.name || 'منتج غير معروف', 160),
        quantity: Math.max(1, Math.min(1000000, Math.floor(Number(p.quantity) || 1))),
        revenueIQD: Math.max(0, Math.min(1000000000, Math.round(Number(p.revenueIQD) || 0))),
        costIQD: Math.max(0, Math.min(1000000000, Math.round(Number(p.costIQD) || 0))),
        netProfitIQD: Math.max(-1000000000, Math.min(1000000000, Math.round(Number(p.netProfitIQD) || 0))),
      };
      if (p.optionLabel && p.optionLabel.trim()) {
        entry.optionLabel = sanitizeInput(p.optionLabel.trim(), 100);
      }
      return entry;
    });
  }

  try {
    // First atomic batch: write archive record + delete first up to 449 delivered orders together
    const firstChunk = uniqueIds.slice(0, 449);
    const firstBatch = writeBatch(db);
    firstBatch.set(doc(db, 'profitSettlements', sanitizedSettlement.id), sanitizedSettlement);
    for (const orderId of firstChunk) {
      firstBatch.delete(doc(db, 'orders', orderId));
    }
    await firstBatch.commit();

    let deletedCount = firstChunk.length;
    for (let i = 449; i < uniqueIds.length; i += 450) {
      const chunk = uniqueIds.slice(i, i + 450);
      const batch = writeBatch(db);
      for (const orderId of chunk) {
        batch.delete(doc(db, 'orders', orderId));
      }
      await batch.commit();
      deletedCount += chunk.length;
    }
    return deletedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `profitSettlements/${sanitizedSettlement.id}`);
    throw error;
  }
}

// Fetch archived monthly profit settlements on-demand (zero listeners, bounded to 100 records)
export async function fetchProfitSettlementsFromServer(): Promise<ProfitSettlement[]> {
  if (isQuotaExceededInSession()) {
    return [];
  }
  try {
    const q = query(collection(db, 'profitSettlements'), limit(100));
    const snap = await getDocs(q);
    const list: ProfitSettlement[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as ProfitSettlement;
      if (data && typeof data.id === 'string') {
        list.push({
          ...data,
          id: docSnap.id,
        });
      }
    });
    list.sort((a, b) => (Number(b.settledAtMs) || 0) - (Number(a.settledAtMs) || 0));
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'profitSettlements');
    throw error;
  }
}

// ================= IMMUTABLE STAFF & MANAGER ORDER AUDIT LOGS =================
// Strictly append-only and fetched on-demand via REST runQuery (cache: 'no-store')
// so it NEVER consumes storefront/IndexedDB cache or slows down normal browsing.

let lastAuditCreatedAtMs = 0;

export async function appendOrderAuditLog(entry: Omit<OrderAuditLog, 'id' | 'createdAt' | 'createdAtMs'>): Promise<void> {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping appendOrderAuditLog: Firestore quota exceeded.');
    return;
  }
  try {
    const nowMs = Date.now();
    const monotonicMs = nowMs > lastAuditCreatedAtMs ? nowMs : lastAuditCreatedAtMs + 1;
    lastAuditCreatedAtMs = monotonicMs;

    const randPart = Math.random().toString(36).slice(2, 7).replace(/[^a-zA-Z0-9]/g, 'x');
    const id = `aud-${monotonicMs}-${randPart}`;
    const safeOrderId = sanitizeInput(entry.orderId || '', 120).replace(/[^a-zA-Z0-9_\-]/g, '') || 'order-ref';

    const payload: OrderAuditLog = {
      id,
      orderId: safeOrderId,
      orderNumber: sanitizeInput(entry.orderNumber || 'LC', 40) || 'LC',
      action: entry.action,
      actorId: sanitizeInput(entry.actorId || 'admin-master', 120) || 'admin-master',
      actorName: sanitizeInput(entry.actorName || 'المدير العام', 100) || 'المدير العام',
      actorRole: entry.actorRole === 'admin' ? 'admin' : 'manager',
      customerName: sanitizeInput(entry.customerName || 'زبون', 120),
      customerPhone: sanitizeInput(entry.customerPhone || '', 30),
      totalIQD: Number.isFinite(entry.totalIQD) ? Math.max(0, Math.round(entry.totalIQD)) : 0,
      itemsSummary: sanitizeInput(entry.itemsSummary || 'طلب متجر', 290),
      ...(entry.note && entry.note.trim() ? { note: sanitizeInput(entry.note, 340) } : {}),
      createdAt: new Date(monotonicMs).toISOString(),
      createdAtMs: monotonicMs
    };

    const docRef = doc(db, 'orderAuditLogs', id);
    await setDoc(docRef, sanitizeDocData(payload));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'orderAuditLogs');
  }
}

export interface FetchAuditLogsPageResult {
  logs: OrderAuditLog[];
  hasMore: boolean;
  nextCursorMs: number | null;
  failed: boolean;
}

export async function fetchOrderAuditLogsPage(options?: {
  pageSize?: number;
  cursorMs?: number | null;
}): Promise<FetchAuditLogsPageResult> {
  if (isQuotaExceededInSession() || typeof fetch === 'undefined') {
    return { logs: [], hasMore: false, nextCursorMs: null, failed: isQuotaExceededInSession() };
  }

  const pageSize = Math.min(50, Math.max(5, options?.pageSize || 25));
  const cursorMs = typeof options?.cursorMs === 'number' && options.cursorMs > 0 ? Math.floor(options.cursorMs) : null;

  try {
    const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)');
    const projectId = encodeURIComponent(firebaseConfig.projectId);
    const apiKey = encodeURIComponent(firebaseConfig.apiKey || '');
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents:runQuery?key=${apiKey}`;

    const structuredQuery: Record<string, any> = {
      from: [{ collectionId: 'orderAuditLogs' }],
      orderBy: [{ field: { fieldPath: 'createdAtMs' }, direction: 'DESCENDING' }],
      limit: pageSize + 1
    };

    if (cursorMs !== null) {
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: 'createdAtMs' },
          op: 'LESS_THAN',
          value: { integerValue: String(cursorMs) }
        }
      };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery }),
      signal: controller.signal,
      cache: 'no-store'
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      if (res.status === 429) {
        setQuotaExceededInSession();
      }
      return { logs: [], hasMore: false, nextCursorMs: null, failed: true };
    }

    const rows: Array<{ document?: { name?: string; fields?: Record<string, any> } }> = await res.json();
    const parsed: OrderAuditLog[] = [];

    if (Array.isArray(rows)) {
      for (const row of rows) {
        const docItem = row?.document;
        if (!docItem || typeof docItem.name !== 'string' || !docItem.fields) continue;
        const docId = docItem.name.split('/').pop() || '';
        const decoded = decodeFirestoreRestValue({ mapValue: { fields: docItem.fields } }) || {};
        parsed.push({
          id: decoded.id || docId,
          orderId: decoded.orderId || '',
          orderNumber: decoded.orderNumber || '',
          action: decoded.action || 'approved',
          actorId: decoded.actorId || '',
          actorName: decoded.actorName || 'موظف',
          actorRole: decoded.actorRole === 'admin' ? 'admin' : 'manager',
          customerName: decoded.customerName || '',
          customerPhone: decoded.customerPhone || '',
          totalIQD: typeof decoded.totalIQD === 'number' ? decoded.totalIQD : Number(decoded.totalIQD || 0),
          itemsSummary: decoded.itemsSummary || '',
          note: typeof decoded.note === 'string' ? decoded.note : undefined,
          createdAt: decoded.createdAt || '',
          createdAtMs: typeof decoded.createdAtMs === 'number' ? decoded.createdAtMs : Number(decoded.createdAtMs || 0)
        });
      }
    }

    const hasMore = parsed.length > pageSize;
    const pageLogs = hasMore ? parsed.slice(0, pageSize) : parsed;
    const lastLog = pageLogs.length > 0 ? pageLogs[pageLogs.length - 1] : null;

    return {
      logs: pageLogs,
      hasMore,
      nextCursorMs: hasMore && lastLog ? lastLog.createdAtMs : null,
      failed: false
    };
  } catch (error) {
    console.warn('Error fetching order audit logs page:', error);
    return { logs: [], hasMore: false, nextCursorMs: null, failed: true };
  }
}

// ================= USER ACCOUNTS & PHONE AUTH =================

export interface UserAccountData {
  id: string;
  uid: string;
  name: string;
  email?: string;
  phone: string;
  contactType?: 'phone' | 'email';
  createdAt: string;
  isBlocked?: boolean;
  blockedAt?: string | null;
  blockReason?: string | null;
}

export function normalizeCustomerPhone(rawPhone: string): {
  displayPhone: string;
  digits: string;
  canonicalPhone: string;
} {
  const western = String(rawPhone || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim();
  const rawDigits = western.replace(/\D/g, '');
  let canonical = rawDigits;
  if (canonical.startsWith('00964') && canonical.length >= 14) {
    canonical = canonical.slice(5);
  } else if (canonical.startsWith('964') && canonical.length >= 12) {
    canonical = canonical.slice(3);
  }
  if (canonical.length === 10 && canonical.startsWith('7')) {
    canonical = `0${canonical}`;
  }
  return {
    displayPhone: sanitizeInput(western, 30),
    digits: rawDigits,
    canonicalPhone: canonical || rawDigits,
  };
}

function buildPhoneUserId(canonicalPhone: string): string {
  const safeDigits = canonicalPhone.replace(/[^a-zA-Z0-9_\-]/g, '');
  return `usr_${safeDigits}`;
}

export async function getUserProfileByUid(uid: string): Promise<UserAccountData | null> {
  if (!uid || isQuotaExceededInSession()) return null;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) return null;
    const raw = userSnap.data() as UserAccountData & { password?: string; passwordHash?: string };
    const { password: _removedPwd, passwordHash: _removedHash, ...safeData } = raw;
    return {
      ...safeData,
      id: userSnap.id,
      uid: safeData.uid || userSnap.id
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    return null;
  }
}

async function findRawUserDocByPhone(
  phoneInput: string
): Promise<(UserAccountData & { password?: string; passwordHash?: string }) | null> {
  const { canonicalPhone, digits, displayPhone } = normalizeCustomerPhone(phoneInput);
  if (!canonicalPhone || canonicalPhone.length < 7) return null;

  const deterministicId = buildPhoneUserId(canonicalPhone);
  try {
    const directSnap = await getDoc(doc(db, 'users', deterministicId));
    if (directSnap.exists()) {
      const data = directSnap.data() as UserAccountData & { password?: string; passwordHash?: string };
      return {
        ...data,
        id: directSnap.id,
        uid: data.uid || directSnap.id
      };
    }
  } catch {
    // fallback to query below
  }

  try {
    const candidates = Array.from(
      new Set([canonicalPhone, digits, displayPhone].filter((v) => v && v.length >= 7))
    ).slice(0, 5);
    if (candidates.length === 0) return null;

    const q = query(collection(db, 'users'), where('phone', 'in', candidates), limit(5));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const firstDoc = snap.docs[0];
      const data = firstDoc.data() as UserAccountData & { password?: string; passwordHash?: string };
      return {
        ...data,
        id: firstDoc.id,
        uid: data.uid || firstDoc.id
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
  return null;
}

export async function registerCustomerWithPhone({
  name,
  phone,
  password,
}: {
  name: string;
  phone: string;
  password: string;
}): Promise<User> {
  const cleanName = sanitizeInput(name.trim(), 100);
  const { canonicalPhone } = normalizeCustomerPhone(phone);
  const cleanPassword = password.trim();

  if (!cleanName || cleanName.length < 2) {
    throw new Error('يرجى كتابة الاسم الكامل بشكل واضح');
  }
  if (!canonicalPhone || canonicalPhone.length < 8) {
    throw new Error('يرجى إدخال رقم هاتف صحيح يتكون من 8 أرقام على الأقل');
  }
  if (!cleanPassword || cleanPassword.length < 4) {
    throw new Error('يرجى اختيار كلمة مرور من 4 أحرف أو أرقام على الأقل');
  }
  if (isQuotaExceededInSession()) {
    throw new Error('الخادم مشغول حالياً، يرجى المحاولة بعد قليل');
  }

  const existing = await findRawUserDocByPhone(canonicalPhone);
  if (existing?.isBlocked) {
    throw new Error(
      existing.blockReason
        ? `عذراً، تم حظر هذا الحساب من الطلب والاستخدام: (${existing.blockReason}).`
        : 'عذراً، تم حظر هذا الحساب من الطلب والاستخدام من قبل إدارة المتجر.'
    );
  }

  if (existing && existing.passwordHash) {
    throw new Error('رقم الهاتف هذا مسجل مسبقاً! يرجى الانتقال إلى تبويب "تسجيل الدخول".');
  }

  const passwordHash = await hashPassword(cleanPassword, canonicalPhone);
  const nowIso = new Date().toISOString();
  const targetUserId = existing?.id || buildPhoneUserId(canonicalPhone);
  const userDocRef = doc(db, 'users', targetUserId);

  if (existing) {
    await updateDoc(userDocRef, {
      name: cleanName,
      phone: canonicalPhone,
      contactType: 'phone',
      passwordHash,
    });
  } else {
    const payload = {
      id: targetUserId,
      uid: targetUserId,
      name: cleanName,
      phone: canonicalPhone,
      contactType: 'phone' as const,
      passwordHash,
      isBlocked: false,
      createdAt: nowIso,
    };
    await setDoc(userDocRef, sanitizeDocData(payload));
  }

  return {
    id: targetUserId,
    uid: targetUserId,
    name: cleanName,
    email: existing?.email || '',
    phone: canonicalPhone,
    contactType: 'phone',
    contactValue: canonicalPhone,
    joinedAt: existing?.createdAt || nowIso,
    isBlocked: false,
  };
}

export async function loginCustomerWithPhone({
  phone,
  password,
}: {
  phone: string;
  password: string;
}): Promise<User> {
  const { canonicalPhone } = normalizeCustomerPhone(phone);
  const cleanPassword = password.trim();

  if (!canonicalPhone || canonicalPhone.length < 8) {
    throw new Error('يرجى إدخال رقم هاتف صحيح');
  }
  if (!cleanPassword) {
    throw new Error('يرجى إدخال كلمة المرور');
  }
  if (isQuotaExceededInSession()) {
    throw new Error('الخادم مشغول حالياً، يرجى المحاولة بعد قليل');
  }

  const existing = await findRawUserDocByPhone(canonicalPhone);
  if (!existing) {
    throw new Error('لم يتم العثور على حساب مسجل بهذا الرقم. يمكنك إنشاء حساب جديد بسهولة.');
  }

  if (existing.isBlocked) {
    throw new Error(
      existing.blockReason
        ? `عذراً، تم حظر هذا الحساب من الطلب والاستخدام: (${existing.blockReason}).`
        : 'عذراً، تم حظر هذا الحساب من الطلب والاستخدام من قبل إدارة المتجر.'
    );
  }

  if (!existing.passwordHash) {
    throw new Error('هذا الرقم لا يحتوي على كلمة مرور بعد، افتح تبويب "حساب جديد" بنفس رقمك لتعيين كلمة مرور.');
  }

  const matchesCanonical = await verifyPassword(cleanPassword, existing.passwordHash, canonicalPhone);
  const matchesStoredPhone =
    !matchesCanonical && existing.phone
      ? await verifyPassword(cleanPassword, existing.passwordHash, existing.phone)
      : false;
  const matchesPinFormat =
    !matchesCanonical && !matchesStoredPhone && existing.passwordHash.startsWith('pin_v2:')
      ? await verifyPin(cleanPassword, existing.passwordHash, canonicalPhone)
      : false;

  if (!matchesCanonical && !matchesStoredPhone && !matchesPinFormat) {
    throw new Error('كلمة المرور غير صحيحة، يرجى التأكد والمحاولة مجدداً');
  }

  return {
    id: existing.id,
    uid: existing.uid || existing.id,
    name: existing.name || 'عميل LC',
    email: existing.email || '',
    phone: existing.phone || canonicalPhone,
    contactType: 'phone',
    contactValue: existing.phone || canonicalPhone,
    joinedAt: existing.createdAt || new Date().toISOString(),
    isBlocked: false,
  };
}

export async function saveVerifiedUserProfile({
  uid,
  name,
  email,
  phone
}: {
  uid: string;
  name: string;
  email: string;
  phone: string;
}): Promise<User> {
  const cleanEmail = sanitizeInput(email.trim().toLowerCase(), 150);
  const cleanPhone = sanitizeInput(phone.trim(), 30);
  const cleanName = sanitizeInput(name.trim(), 100);

  if (!uid) {
    throw new Error('يرجى تسجيل الدخول برقم الهاتف أولاً.');
  }

  const existing = await getUserProfileByUid(uid);
  if (existing?.isBlocked) {
    throw new Error(
      existing.blockReason
        ? `عذراً، تم حظر هذا الحساب من الطلب والاستخدام: (${existing.blockReason}).`
        : 'عذراً، تم حظر هذا الحساب من الطلب والاستخدام من قبل إدارة المتجر.'
    );
  }

  const nowIso = new Date().toISOString();
  if (!isQuotaExceededInSession()) {
    const userDocRef = doc(db, 'users', uid);
    if (existing) {
      await updateDoc(userDocRef, {
        name: cleanName,
        phone: cleanPhone
      });
    } else {
      const payload: UserAccountData = {
        id: uid,
        uid,
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        contactType: 'phone',
        isBlocked: false,
        createdAt: nowIso
      };
      await setDoc(userDocRef, sanitizeDocData(payload));
    }
  }

  return {
    id: uid,
    uid,
    name: cleanName,
    email: cleanEmail,
    phone: cleanPhone,
    contactType: cleanEmail ? 'email' : 'phone',
    contactValue: cleanPhone || cleanEmail,
    joinedAt: existing?.createdAt || nowIso,
    isBlocked: false
  };
}

// Check if the customer is blocked before placing orders (with fast timeout so checkout never stalls on slow mobile networks)
export async function checkCustomerBlocked(uidOrFallback?: string): Promise<{ isBlocked: boolean; reason?: string }> {
  const targetUid = uidOrFallback || auth.currentUser?.uid;
  if (!targetUid || isQuotaExceededInSession()) return { isBlocked: false };
  try {
    const fetchPromise = getDoc(doc(db, 'users', targetUid));
    const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500));
    const snap = await Promise.race([fetchPromise, timeoutPromise]);
    if (snap && snap.exists()) {
      const data = snap.data() as UserAccountData;
      if (data.isBlocked) {
        return { isBlocked: true, reason: data.blockReason || undefined };
      }
    }
    return { isBlocked: false };
  } catch {
    return { isBlocked: false };
  }
}

// Subscribe to all registered user accounts (for Admin Portal only; strips password hashes)
export function subscribeToUsers(callback: (users: UserAccountData[]) => void): () => void {
  if (isQuotaExceededInSession()) {
    return () => {};
  }
  const usersCol = collection(db, 'users');
  return onSnapshot(usersCol, (snapshot) => {
    const usersList: UserAccountData[] = [];
    snapshot.forEach((docSnap) => {
      const raw = docSnap.data() as UserAccountData & { password?: string; passwordHash?: string };
      const { password: _removedPwd, passwordHash: _removedHash, ...safeData } = raw;
      usersList.push({
        ...safeData,
        id: docSnap.id,
        uid: safeData.uid || docSnap.id
      });
    });
    usersList.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    callback(usersList);
  }, (error) => {
    handleFirestoreError(error, OperationType.LIST, 'users');
  });
}

// Update customer profile (e.g. edit name, phone)
export async function updateUserProfileInFirestore(
  userId: string,
  updates: { name?: string; phone?: string }
): Promise<void> {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping updateUserProfileInFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const userDocRef = doc(db, 'users', userId);
    const cleanUpdates: Partial<UserAccountData> = {};
    if (updates.name) {
      cleanUpdates.name = sanitizeInput(updates.name.trim(), 80);
    }
    if (updates.phone) {
      cleanUpdates.phone = sanitizeInput(updates.phone.trim(), 30);
    }
    await updateDoc(userDocRef, cleanUpdates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
    throw error;
  }
}

// Block / Unblock customer account
export async function setUserBlockedStatus(
  userId: string,
  isBlocked: boolean,
  blockReason?: string
): Promise<void> {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping setUserBlockedStatus: Firestore quota exceeded.');
    return;
  }
  try {
    const userDocRef = doc(db, 'users', userId);
    await updateDoc(userDocRef, {
      isBlocked,
      blockedAt: isBlocked ? new Date().toISOString() : null,
      blockReason: isBlocked ? (blockReason || 'تم الحظر بواسطة إدارة المتجر') : null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
    throw error;
  }
}

// Delete customer account
export async function deleteUserAccountFromFirestore(userId: string): Promise<void> {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping deleteUserAccountFromFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const userDocRef = doc(db, 'users', userId);
    await deleteDoc(userDocRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${userId}`);
    throw error;
  }
}


// ================= ADMIN PIN CLOUD SYNC (HASHED, ADMIN-ONLY) =================

export function subscribeToAdminPin(
  onSuccess: (pinHash: string) => void,
  onError?: (err: unknown) => void
) {
  if (isQuotaExceededInSession()) {
    return () => {};
  }
  const docRef = doc(db, 'settings', 'admin_security');
  return onSnapshot(
    docRef,
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        const resolved = typeof data?.pinHash === 'string' && data.pinHash.trim()
          ? data.pinHash.trim()
          : (typeof data?.pin === 'string' && data.pin.trim() ? data.pin.trim() : '');
        if (resolved) {
          onSuccess(resolved);
        }
      }
    },
    (error) => {
      console.warn('Could not sync admin PIN from Firestore:', error);
      if (onError) onError(error);
    }
  );
}

export async function saveAdminPinToFirestore(pinOrHash: string): Promise<void> {
  try {
    const trimmed = pinOrHash.trim();
    const pinHash = trimmed.startsWith('pin_v2:') ? trimmed : await hashPin(trimmed, 'admin-master');
    const docRef = doc(db, 'settings', 'admin_security');
    await setDoc(docRef, {
      pinHash,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error saving admin PIN to Firestore:', error);
    handleFirestoreError(error, OperationType.WRITE, 'settings/admin_security');
    throw error;
  }
}

// ================= MULTI-ADMIN & STAFF MANAGEMENT (HASHED, ADMIN-ONLY) =================
export function subscribeToAdminStaff(
  onSuccess: (staff: AdminStaffMember[]) => void,
  onError?: (err: unknown) => void
) {
  if (isQuotaExceededInSession()) {
    return () => {};
  }
  const docRef = doc(db, 'settings', 'admin_staff');
  return onSnapshot(
    docRef,
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data && Array.isArray(data.members)) {
          onSuccess(data.members);
          return;
        }
      }
      onSuccess([]);
    },
    (error) => {
      console.warn('Could not sync admin staff from Firestore:', error);
      if (onError) onError(error);
    }
  );
}

export async function saveAdminStaffToFirestore(members: AdminStaffMember[]): Promise<void> {
  try {
    const docRef = doc(db, 'settings', 'admin_staff');
    const sanitizedMembers = await Promise.all(
      members.map(async (m) => {
        const rawSecret = (m.pinHash || m.pin || '').trim();
        const pinHash = rawSecret
          ? (rawSecret.startsWith('pin_v2:') ? rawSecret : await hashPin(rawSecret, m.id))
          : '';
        return {
          id: m.id,
          name: sanitizeInput(m.name.trim(), 80),
          pinHash,
          role: m.role || 'manager',
          createdAt: m.createdAt,
          lastLoginAt: m.lastLoginAt || null
        };
      })
    );
    await setDoc(docRef, {
      members: sanitizedMembers,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error saving admin staff to Firestore:', error);
    handleFirestoreError(error, OperationType.WRITE, 'settings/admin_staff');
    throw error;
  }
}

export async function getAdminStaffFromFirestore(): Promise<AdminStaffMember[] | null> {
  if (isQuotaExceededInSession()) return null;
  const docRef = doc(db, 'settings', 'admin_staff');
  try {
    const docSnap = await getDocFromServer(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      if (data && Array.isArray(data.members)) {
        return data.members;
      }
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/admin_staff');
    return null;
  }
}


// ================= MASTER CATEGORIES CLOUD SYNC =================
export function subscribeToStoreCategories(
  onSuccess: (categories: string[]) => void,
  onError?: (err: unknown) => void
) {
  if (isQuotaExceededInSession()) {
    return () => {};
  }
  const docRef = doc(db, 'settings', 'store_categories');
  return onSnapshot(
    docRef,
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data && Array.isArray(data.categories)) {
          onSuccess(data.categories);
        }
      }
    },
    (error) => {
      console.warn('Could not sync store categories from Firestore:', error);
      if (onError) onError(error);
    }
  );
}

export async function saveStoreCategoriesToFirestore(categories: string[]): Promise<void> {
  try {
    const docRef = doc(db, 'settings', 'store_categories');
    await setDoc(docRef, { 
      categories, 
      updatedAt: new Date().toISOString() 
    }, { merge: true });
    bumpCatalogMetaVersion();
  } catch (error) {
    console.warn('Error saving categories to Firestore:', error);
  }
}

export async function fetchStoreCategoriesFromServer(): Promise<string[] | null> {
  if (isQuotaExceededInSession()) return null;
  const docRef = doc(db, 'settings', 'store_categories');
  try {
    const sdkFetch = async (): Promise<string[] | null> => {
      const snap = await getDocFromServer(docRef);
      if (snap.exists()) {
        const data = snap.data();
        if (data && Array.isArray(data.categories)) return data.categories;
      }
      return null;
    };
    let sdkFailed = false;
    const res = await Promise.race([
      sdkFetch().catch((err) => {
        sdkFailed = true;
        handleFirestoreError(err, OperationType.GET, 'settings/store_categories');
        return undefined;
      }),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3500)),
    ]);
    if (res !== undefined) return res;
    if (isQuotaExceededInSession() || sdkFailed) return null;

    const rest = await fetchDocumentViaRest<{ categories?: string[] }>('settings', 'store_categories');
    return rest && Array.isArray(rest.categories) ? rest.categories : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/store_categories');
    return null;
  }
}

// Direct fetch of the current hashed Admin PIN from Firestore (Admin-only)
export async function getAdminPinFromFirestore(): Promise<string | null> {
  if (isQuotaExceededInSession()) return null;
  const docRef = doc(db, 'settings', 'admin_security');
  try {
    const docSnap = await getDocFromServer(docRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      const resolved = typeof data?.pinHash === 'string' && data.pinHash.trim()
        ? data.pinHash.trim()
        : (typeof data?.pin === 'string' && data.pin.trim() ? data.pin.trim() : '');
      if (resolved) return resolved;
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/admin_security');
    return null;
  }
}

// ================= FREE SHIPPING OFFER CLOUD SYNC =================
export function subscribeToFreeShippingConfig(
  onSuccess: (config: FreeShippingConfig) => void,
  onError?: (err: unknown) => void
) {
  if (isQuotaExceededInSession()) {
    return () => {};
  }
  const docRef = doc(db, 'settings', 'free_shipping');
  return onSnapshot(
    docRef,
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data && typeof data.enabled === 'boolean') {
          const rawAmount = typeof data.minOrderAmountIQD === 'number' ? data.minOrderAmountIQD : 50000;
          onSuccess({
            enabled: data.enabled,
            minOrderAmountIQD: Math.max(1000, Math.floor(rawAmount))
          });
        }
      }
    },
    (error) => {
      console.warn('Could not sync free shipping config from Firestore:', error);
      if (onError) onError(error);
    }
  );
}

export async function saveFreeShippingConfigToFirestore(config: FreeShippingConfig): Promise<void> {
  if (isQuotaExceededInSession()) {
    throw new Error('Quota exceeded');
  }
  try {
    const docRef = doc(db, 'settings', 'free_shipping');
    await setDoc(docRef, {
      enabled: Boolean(config.enabled),
      minOrderAmountIQD: Math.max(1000, Math.floor(Number(config.minOrderAmountIQD) || 50000)),
      updatedAt: new Date().toISOString()
    });
    bumpCatalogMetaVersion();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/free_shipping');
    throw error;
  }
}

export async function fetchFreeShippingConfigFromServer(): Promise<FreeShippingConfig | null> {
  if (isQuotaExceededInSession()) return null;
  const docRef = doc(db, 'settings', 'free_shipping');
  try {
    const sdkFetch = async (): Promise<FreeShippingConfig | null> => {
      const snap = await getDocFromServer(docRef);
      if (snap.exists()) {
        const data = snap.data();
        if (data && typeof data.enabled === 'boolean') {
          const rawAmount = typeof data.minOrderAmountIQD === 'number' ? data.minOrderAmountIQD : 50000;
          return {
            enabled: data.enabled,
            minOrderAmountIQD: Math.max(1000, Math.floor(rawAmount)),
          };
        }
      }
      return null;
    };
    let sdkFailed = false;
    const res = await Promise.race([
      sdkFetch().catch((err) => {
        sdkFailed = true;
        handleFirestoreError(err, OperationType.GET, 'settings/free_shipping');
        return undefined;
      }),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3500)),
    ]);
    if (res !== undefined) return res;
    if (isQuotaExceededInSession() || sdkFailed) return null;

    const rest = await fetchDocumentViaRest<{ enabled?: boolean; minOrderAmountIQD?: number }>('settings', 'free_shipping');
    if (rest && typeof rest.enabled === 'boolean') {
      const rawAmount = typeof rest.minOrderAmountIQD === 'number' ? rest.minOrderAmountIQD : 50000;
      return {
        enabled: rest.enabled,
        minOrderAmountIQD: Math.max(1000, Math.floor(rawAmount)),
      };
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/free_shipping');
    return null;
  }
}

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  deviceLabel?: string;
  staffName?: string;
  createdAt: string;
  updatedAt: string;
}

export async function savePushSubscriptionToFirestore(sub: StoredPushSubscription): Promise<void> {
  if (isQuotaExceededInSession()) {
    throw new Error('QUOTA_EXCEEDED');
  }
  const cleanId = sub.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const payload = sanitizeDocData({
    id: cleanId,
    endpoint: sub.endpoint.slice(0, 1000),
    keys: {
      p256dh: sub.keys.p256dh.slice(0, 256),
      auth: sub.keys.auth.slice(0, 256),
    },
    ...(sub.deviceLabel ? { deviceLabel: sub.deviceLabel.slice(0, 120) } : {}),
    ...(sub.staffName ? { staffName: sub.staffName.slice(0, 100) } : {}),
    createdAt: sub.createdAt,
    updatedAt: sub.updatedAt,
  });
  try {
    await setDoc(doc(db, 'pushSubscriptions', cleanId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `pushSubscriptions/${cleanId}`);
    throw error;
  }
}

export async function deletePushSubscriptionFromFirestore(subId: string): Promise<void> {
  if (isQuotaExceededInSession()) return;
  const cleanId = subId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!cleanId) return;
  try {
    await deleteDoc(doc(db, 'pushSubscriptions', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pushSubscriptions/${cleanId}`);
  }
}
