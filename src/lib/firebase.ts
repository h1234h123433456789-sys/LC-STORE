import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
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
  persistentLocalCache,
  persistentMultipleTabManager
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { Product, ProductList, Order, User, AdminStaffMember, FreeShippingConfig } from '../types';
import { hashPassword, verifyPassword, sanitizeInput } from '../utils/security';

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
    const results: T[] = [];
    let pageToken: string | undefined = undefined;
    let safetyPages = 0;

    do {
      safetyPages += 1;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);
      const tokenParam: string = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const url: string = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbId}/documents/${collectionName}?pageSize=${pageSize}&key=${apiKey}${tokenParam}`;

      const res: Response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      clearTimeout(timeoutId);

      if (!res.ok) {
        if (res.status === 429) {
          setQuotaExceededInSession();
        }
        return null;
      }

      const json: {
        documents?: Array<{ name?: string; fields?: Record<string, any> }>;
        nextPageToken?: string;
      } = await res.json();
      if (Array.isArray(json.documents)) {
        for (const docItem of json.documents) {
          if (!docItem || typeof docItem.name !== 'string') continue;
          const docId = docItem.name.split('/').pop() || '';
          const decoded = decodeFirestoreRestValue({ mapValue: { fields: docItem.fields || {} } }) || {};
          results.push({ id: docId, ...decoded } as T);
        }
      }
      pageToken = typeof json.nextPageToken === 'string' ? json.nextPageToken : undefined;
    } while (pageToken && safetyPages < 4);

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

    const meta = await Promise.race([
      sdkFetch().catch(() => undefined),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3500)),
    ]);

    if (meta !== undefined) {
      return meta;
    }

    const restMeta = await fetchDocumentViaRest<CatalogMeta>('settings', 'catalog_meta');
    if (restMeta && typeof restMeta.version === 'number') {
      return restMeta;
    }
    return null;
  } catch {
    return await fetchDocumentViaRest<CatalogMeta>('settings', 'catalog_meta');
  }
}

export async function bumpCatalogMetaVersion(): Promise<void> {
  if (isQuotaExceededInSession()) return;
  try {
    const docRef = doc(db, 'settings', 'catalog_meta');
    await setDoc(
      docRef,
      {
        version: Date.now(),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch {
    // Non-blocking optimization metadata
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
      onSuccess(lists);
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
  userId: string,
  onSuccess: (
    orders: Order[],
    changes?: { type: 'added' | 'modified' | 'removed'; order: Order }[],
    isInitial?: boolean
  ) => void,
  onError?: (err: unknown) => void
) {
  if (!userId || isQuotaExceededInSession()) {
    return () => {};
  }
  const q = query(collection(db, 'orders'), where('userId', '==', userId), limit(50));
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

export async function fetchCustomerOrdersFromServer(userId: string): Promise<Order[] | null> {
  if (!userId || isQuotaExceededInSession()) return null;
  try {
    const q = query(collection(db, 'orders'), where('userId', '==', userId), limit(50));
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

    const items = await Promise.race([
      sdkFetch().catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4500)),
    ]);

    if (items && Array.isArray(items)) {
      return items;
    }

    // Fallback to direct HTTPS REST API (critical on iPhone Chrome WKWebView / VPN networks)
    const restItems = await fetchCollectionViaRest<Product>('products', 250);
    if (restItems && Array.isArray(restItems)) {
      return restItems;
    }

    // Last resort: cached SDK read
    const cachedSnap = await getDocs(q);
    if (!cachedSnap.empty) {
      const cachedItems: Product[] = [];
      cachedSnap.forEach((docSnap) => {
        cachedItems.push({ id: docSnap.id, ...(docSnap.data() as Omit<Product, 'id'>) });
      });
      return cachedItems;
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'products');
    return await fetchCollectionViaRest<Product>('products', 250);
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

    const lists = await Promise.race([
      sdkFetch().catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4500)),
    ]);

    if (lists && Array.isArray(lists)) {
      return lists;
    }

    const restLists = await fetchCollectionViaRest<ProductList>('productLists', 100);
    if (restLists && Array.isArray(restLists)) {
      return restLists;
    }

    const cachedSnap = await getDocs(q);
    if (!cachedSnap.empty) {
      const cachedLists: ProductList[] = [];
      cachedSnap.forEach((docSnap) => {
        cachedLists.push({ id: docSnap.id, ...(docSnap.data() as Omit<ProductList, 'id'>) });
      });
      return cachedLists;
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'productLists');
    return await fetchCollectionViaRest<ProductList>('productLists', 100);
  }
}

export async function fetchOrdersFromServer(): Promise<Order[] | null> {
  if (isQuotaExceededInSession()) return null;
  try {
    const q = query(collection(db, 'orders'), limit(250));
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

export async function saveProductToFirestore(product: Product) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping saveProductToFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const docRef = doc(db, 'products', product.id);
    await setDoc(docRef, sanitizeDocData(product));
    bumpCatalogMetaVersion();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `products/${product.id}`);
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

export async function updateOrderStatusInFirestore(orderId: string, status: Order['status']) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping updateOrderStatusInFirestore: Firestore quota exceeded.');
    return;
  }
  try {
    const docRef = doc(db, 'orders', orderId);
    await updateDoc(docRef, { status });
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

// ================= USER ACCOUNTS & AUTH =================

export interface UserAccountData {
  id: string;
  name: string;
  email: string;
  phone: string;
  password: string;
  createdAt: string;
  isBlocked?: boolean;
  blockedAt?: string;
  blockReason?: string;
}

// Register new user: ensures unique email, hashed password, sanitized inputs
export async function registerUserInFirestore({
  name,
  email,
  phone,
  password
}: {
  name: string;
  email: string;
  phone: string;
  password: string;
}): Promise<User> {
  const cleanEmail = sanitizeInput(email.trim().toLowerCase(), 100);
  const cleanPhone = sanitizeInput(phone.trim(), 30);
  const cleanName = sanitizeInput(name.trim(), 80);

  if (isQuotaExceededInSession()) {
    console.warn('Registering user locally (quota exceeded)');
    const userId = `usr-local-${Date.now()}`;
    return {
      id: userId,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      contactType: 'email',
      contactValue: cleanEmail,
      joinedAt: new Date().toISOString(),
      isBlocked: false
    };
  }

  try {
    // 1. Check if email already exists in Firestore
    const usersCol = collection(db, 'users');
    const qEmail = query(usersCol, where('email', '==', cleanEmail));
    const snapshot = await getDocs(qEmail);

    if (!snapshot.empty) {
      throw new Error('هذا البريد الإلكتروني مسجل مسبقاً في المتجر! يرجى تسجيل الدخول أو استخدام بريد آخر.');
    }

    // 2. Cryptographically hash password before saving to database
    const securePasswordHash = await hashPassword(password, cleanEmail);

    // 3. Generate secure User ID
    const userId = `usr-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const newUserData: UserAccountData = {
      id: userId,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      password: securePasswordHash,
      isBlocked: false,
      createdAt: new Date().toISOString()
    };

    const userDocRef = doc(db, 'users', userId);
    await setDoc(userDocRef, sanitizeDocData(newUserData));

    const user: User = {
      id: userId,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      contactType: 'email',
      contactValue: cleanEmail,
      joinedAt: newUserData.createdAt,
      isBlocked: false
    };

    return user;
  } catch (error: any) {
    if (error?.code) {
      handleFirestoreError(error, OperationType.CREATE, 'users');
    }
    throw error;
  }
}

// Login user with email or phone + password
export async function loginUserFromFirestore({
  emailOrPhone,
  password
}: {
  emailOrPhone: string;
  password: string;
}): Promise<User> {
  const cleanIdentifier = sanitizeInput(emailOrPhone.trim().toLowerCase(), 100);
  const cleanPassword = password.trim();

  try {
    const usersCol = collection(db, 'users');
    
    // Check by email
    const qEmail = query(usersCol, where('email', '==', cleanIdentifier));
    let snapshot = await getDocs(qEmail);

    // If not found by email, try matching by phone
    if (snapshot.empty) {
      const qPhone = query(usersCol, where('phone', '==', emailOrPhone.trim()));
      snapshot = await getDocs(qPhone);
    }

    if (snapshot.empty) {
      throw new Error('الحساب غير مسجل! يرجى التأكد من البريد أو إنشاء حساب جديد.');
    }

    const docSnap = snapshot.docs[0];
    const userData = docSnap.data() as UserAccountData;

    if (userData.isBlocked) {
      throw new Error(
        userData.blockReason 
          ? `عذراً، تم حظر هذا الحساب من الطلب والاستخدام: (${userData.blockReason}). يرجى التواصل مع إدارة المتجر.`
          : 'عذراً، تم حظر هذا الحساب من الطلب والاستخدام من قبل إدارة المتجر.'
      );
    }

    // Verify password with cryptographic hash comparison
    const isPasswordValid = await verifyPassword(cleanPassword, userData.password, userData.email);

    if (!isPasswordValid) {
      throw new Error('كلمة المرور غير صحيحة! يرجى التأكد من الرمز والمحاولة ثانية.');
    }

    // If account was using old plain text password, silently upgrade to SHA-256 hash
    if (userData.password === cleanPassword && !userData.password.startsWith('LC_') && userData.password.length < 40) {
      try {
        const upgradedHash = await hashPassword(cleanPassword, userData.email);
        await updateDoc(docSnap.ref, { password: upgradedHash });
      } catch (e) {
        // non-blocking upgrade
      }
    }

    const user: User = {
      id: userData.id || docSnap.id,
      name: userData.name,
      email: userData.email,
      phone: userData.phone,
      contactType: 'email',
      contactValue: userData.email,
      joinedAt: userData.createdAt || new Date().toISOString(),
      isBlocked: userData.isBlocked || false,
      blockReason: userData.blockReason
    };

    return user;
  } catch (error: any) {
    if (error?.code) {
      handleFirestoreError(error, OperationType.GET, 'users');
    }
    throw error;
  }
}

// Check if a customer email or phone is blocked before placing orders
export async function checkCustomerBlocked(emailOrPhone: string): Promise<{ isBlocked: boolean; reason?: string }> {
  if (!emailOrPhone) return { isBlocked: false };
  try {
    const clean = emailOrPhone.trim().toLowerCase();
    const usersCol = collection(db, 'users');
    let q = query(usersCol, where('email', '==', clean));
    let snapshot = await getDocs(q);

    if (snapshot.empty) {
      q = query(usersCol, where('phone', '==', emailOrPhone.trim()));
      snapshot = await getDocs(q);
    }

    if (!snapshot.empty) {
      const data = snapshot.docs[0].data() as UserAccountData;
      if (data.isBlocked) {
        return { isBlocked: true, reason: data.blockReason };
      }
    }
    return { isBlocked: false };
  } catch (e) {
    return { isBlocked: false };
  }
}

// Subscribe to all registered user accounts (for Admin Portal)
export function subscribeToUsers(callback: (users: UserAccountData[]) => void): () => void {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping subscribeToUsers: Firestore quota exceeded.');
    return () => {};
  }
  const usersCol = collection(db, 'users');
  return onSnapshot(usersCol, (snapshot) => {
    const usersList: UserAccountData[] = [];
    snapshot.forEach((doc) => {
      const data = doc.data() as UserAccountData;
      usersList.push({
        ...data,
        id: doc.id
      });
    });
    // Sort latest first
    usersList.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    callback(usersList);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, 'users');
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


// ================= ADMIN PIN CLOUD SYNC =================

// Real-time synchronization of the store owner's Admin PIN across all devices
export function subscribeToAdminPin(
  onSuccess: (pin: string) => void,
  onError?: (err: unknown) => void
) {
  if (isQuotaExceededInSession()) {
    console.warn('Skipping subscribeToAdminPin: Firestore quota exceeded.');
    return () => {};
  }
  const docRef = doc(db, 'settings', 'admin_security');
  return onSnapshot(
    docRef,
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data && typeof data.pin === 'string' && data.pin.trim()) {
          onSuccess(data.pin.trim());
        }
      }
    },
    (error) => {
      console.warn('Could not sync admin PIN from Firestore:', error);
      if (onError) onError(error);
    }
  );
}

// Save or change the store owner's Admin PIN in Firestore Cloud
export async function saveAdminPinToFirestore(pin: string): Promise<void> {
  try {
    const docRef = doc(db, 'settings', 'admin_security');
    await setDoc(docRef, { 
      pin: pin.trim(), 
      updatedAt: new Date().toISOString() 
    }, { merge: true });
  } catch (error) {
    console.error('Error saving admin PIN to Firestore:', error);
    handleFirestoreError(error, OperationType.WRITE, 'settings/admin_security');
    throw error;
  }
}

// ================= MULTI-ADMIN & STAFF MANAGEMENT =================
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
    await setDoc(docRef, {
      members: members.map((m) => ({
        id: m.id,
        name: m.name.trim(),
        pin: m.pin.trim(),
        role: m.role || 'manager',
        createdAt: m.createdAt,
        lastLoginAt: m.lastLoginAt || null
      })),
      updatedAt: new Date().toISOString()
    }, { merge: true });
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
    const sdkFetch = async (): Promise<AdminStaffMember[] | null> => {
      const docSnap = await getDocFromServer(docRef);
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data && Array.isArray(data.members)) {
          return data.members;
        }
      }
      return null;
    };

    const res = await Promise.race([
      sdkFetch().catch((err) => {
        handleFirestoreError(err, OperationType.GET, 'settings/admin_staff');
        return undefined;
      }),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3500)),
    ]);

    if (res !== undefined) return res;

    const rest = await fetchDocumentViaRest<{ members?: AdminStaffMember[] }>('settings', 'admin_staff');
    return rest && Array.isArray(rest.members) ? rest.members : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/admin_staff');
    const rest = await fetchDocumentViaRest<{ members?: AdminStaffMember[] }>('settings', 'admin_staff');
    return rest && Array.isArray(rest.members) ? rest.members : null;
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
    const res = await Promise.race([
      sdkFetch().catch(() => undefined),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3500)),
    ]);
    if (res !== undefined) return res;

    const rest = await fetchDocumentViaRest<{ categories?: string[] }>('settings', 'store_categories');
    return rest && Array.isArray(rest.categories) ? rest.categories : null;
  } catch {
    const rest = await fetchDocumentViaRest<{ categories?: string[] }>('settings', 'store_categories');
    return rest && Array.isArray(rest.categories) ? rest.categories : null;
  }
}

// Direct fetch of the current Admin PIN from Firestore
export async function getAdminPinFromFirestore(): Promise<string | null> {
  if (isQuotaExceededInSession()) return null;
  const docRef = doc(db, 'settings', 'admin_security');
  try {
    const sdkFetch = async (): Promise<string | null> => {
      const docSnap = await getDocFromServer(docRef);
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data && typeof data.pin === 'string' && data.pin.trim()) {
          return data.pin.trim();
        }
      }
      return null;
    };

    const res = await Promise.race([
      sdkFetch().catch((err) => {
        handleFirestoreError(err, OperationType.GET, 'settings/admin_security');
        return undefined;
      }),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3500)),
    ]);

    if (res !== undefined) return res;

    const rest = await fetchDocumentViaRest<{ pin?: string }>('settings', 'admin_security');
    return rest && typeof rest.pin === 'string' && rest.pin.trim() ? rest.pin.trim() : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'settings/admin_security');
    const rest = await fetchDocumentViaRest<{ pin?: string }>('settings', 'admin_security');
    return rest && typeof rest.pin === 'string' && rest.pin.trim() ? rest.pin.trim() : null;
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
  try {
    const docRef = doc(db, 'settings', 'free_shipping');
    await setDoc(docRef, {
      enabled: Boolean(config.enabled),
      minOrderAmountIQD: Math.max(1000, Math.floor(Number(config.minOrderAmountIQD) || 50000)),
      updatedAt: new Date().toISOString()
    }, { merge: true });
    bumpCatalogMetaVersion();
  } catch (error) {
    console.warn('Error saving free shipping config to Firestore:', error);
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
    const res = await Promise.race([
      sdkFetch().catch(() => undefined),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3500)),
    ]);
    if (res !== undefined) return res;

    const rest = await fetchDocumentViaRest<{ enabled?: boolean; minOrderAmountIQD?: number }>('settings', 'free_shipping');
    if (rest && typeof rest.enabled === 'boolean') {
      const rawAmount = typeof rest.minOrderAmountIQD === 'number' ? rest.minOrderAmountIQD : 50000;
      return {
        enabled: rest.enabled,
        minOrderAmountIQD: Math.max(1000, Math.floor(rawAmount)),
      };
    }
    return null;
  } catch {
    const rest = await fetchDocumentViaRest<{ enabled?: boolean; minOrderAmountIQD?: number }>('settings', 'free_shipping');
    if (rest && typeof rest.enabled === 'boolean') {
      const rawAmount = typeof rest.minOrderAmountIQD === 'number' ? rest.minOrderAmountIQD : 50000;
      return {
        enabled: rest.enabled,
        minOrderAmountIQD: Math.max(1000, Math.floor(rawAmount)),
      };
    }
    return null;
  }
}



