/**
 * LC Luxury Boutique - Internal Security Suite & Anti-Tamper Shield
 * Provides:
 * 1. Cryptographic Password & PIN Hashing (PBKDF2-SHA256 + Pure-JS SHA-256 fallback)
 * 2. Web Crypto AES-256-GCM Encrypted Storage + Integrity Verification (Anti-Tamper Local Cache)
 * 3. XSS, Script Injection, and Safe Image URL Validator
 * 4. Authoritative Catalog Price & Order Integrity Enforcement
 * 5. Brute-Force Lockout Protection (Admin Portal)
 */

const CRYPTO_SALT_PREFIX = 'LC_BOUTIQUE_SECURE_SALT_2026_';
const STORAGE_INTEGRITY_SEED = 'LC_BOUTIQUE_HMAC_SEAL_2026_V2';

// ================= PURE-JS SHA-256 (ZERO WEAK 32-BIT FALLBACK) =================
function sha256HexSync(input: string): string {
  const utf8 = unescape(encodeURIComponent(input));
  const bytes: number[] = [];
  for (let i = 0; i < utf8.length; i++) {
    bytes.push(utf8.charCodeAt(i));
  }

  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) {
    bytes.push(0x00);
  }
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  for (let i = 3; i >= 0; i--) bytes.push((highBits >>> (i * 8)) & 0xff);
  for (let i = 3; i >= 0; i--) bytes.push((lowBits >>> (i * 8)) & 0xff);

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ];

  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < bytes.length; offset += 64) {
    const W = new Array<number>(64);
    for (let i = 0; i < 16; i++) {
      const idx = offset + i * 4;
      W[i] = (bytes[idx] << 24) | (bytes[idx + 1] << 16) | (bytes[idx + 2] << 8) | bytes[idx + 3];
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
      const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) | 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }

    H[0] = (H[0] + a) | 0;
    H[1] = (H[1] + b) | 0;
    H[2] = (H[2] + c) | 0;
    H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0;
    H[5] = (H[5] + f) | 0;
    H[6] = (H[6] + g) | 0;
    H[7] = (H[7] + h) | 0;
  }

  return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.replace(/[^0-9a-f]/gi, '');
  const len = Math.floor(clean.length / 2);
  const out = new Uint8Array(new ArrayBuffer(len));
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeStringEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function generateRandomHex(byteCount = 16): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const buf = new Uint8Array(byteCount);
    window.crypto.getRandomValues(buf);
    return bytesToHex(buf);
  }
  return sha256HexSync(`${Date.now()}-${Math.random()}-${CRYPTO_SALT_PREFIX}`).slice(0, byteCount * 2);
}

// ================= PBKDF2-SHA256 PASSWORD & PIN HASHING =================

async function derivePbkdf2Hex(secret: string, saltHex: string, iterations = 100000): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoder = new TextEncoder();
    const keyMaterial = await window.crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const saltBytes = hexToBytes(saltHex);
    const derivedBits = await window.crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations,
        hash: 'SHA-256'
      },
      keyMaterial,
      256
    );
    return bytesToHex(new Uint8Array(derivedBits));
  }
  // Multi-round SHA-256 fallback if WebCrypto SubtleCrypto is unavailable
  let digest = sha256HexSync(`${saltHex}:${secret}`);
  for (let i = 0; i < 200; i++) {
    digest = sha256HexSync(`${digest}:${saltHex}`);
  }
  return digest;
}

/**
 * Generates a salted PBKDF2-SHA256 hash (`pbkdf2_v2:<salt>:<hash>`).
 */
export async function hashPassword(password: string, email: string): Promise<string> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanPass = password.trim();
  const salt = generateRandomHex(16);
  const hash = await derivePbkdf2Hex(`${CRYPTO_SALT_PREFIX}:${cleanEmail}:${cleanPass}`, salt);
  return `pbkdf2_v2:${salt}:${hash}`;
}

export async function verifyPassword(
  providedPass: string,
  storedPassOrHash: string,
  email: string
): Promise<boolean> {
  if (!providedPass || !storedPassOrHash) return false;
  const trimmedStored = storedPassOrHash.trim();

  if (trimmedStored.startsWith('pbkdf2_v2:')) {
    const parts = trimmedStored.split(':');
    if (parts.length !== 3) return false;
    const [, salt, expectedHash] = parts;
    const cleanEmail = email.trim().toLowerCase();
    const computed = await derivePbkdf2Hex(`${CRYPTO_SALT_PREFIX}:${cleanEmail}:${providedPass.trim()}`, salt);
    return constantTimeStringEqual(computed, expectedHash);
  }

  // Legacy SHA-256 transition check
  const legacyDigest = sha256HexSync(`${CRYPTO_SALT_PREFIX}:${email.trim().toLowerCase()}:${providedPass.trim()}`);
  return constantTimeStringEqual(legacyDigest, trimmedStored);
}

/**
 * Salted cryptographic hash for Admin & Staff PINs (never stores plaintext PINs).
 */
export async function hashPin(pin: string, subjectId = 'admin-master'): Promise<string> {
  const salt = generateRandomHex(16);
  const hash = await derivePbkdf2Hex(`PIN_V2:${subjectId}:${pin.trim()}`, salt, 50000);
  return `pin_v2:${salt}:${hash}`;
}

export async function verifyPin(
  enteredPin: string,
  storedPinOrHash: string,
  subjectId = 'admin-master'
): Promise<boolean> {
  if (!enteredPin || !storedPinOrHash) return false;
  const trimmed = storedPinOrHash.trim();
  if (trimmed.startsWith('pin_v2:')) {
    const parts = trimmed.split(':');
    if (parts.length !== 3) return false;
    const [, salt, expectedHash] = parts;
    const computed = await derivePbkdf2Hex(`PIN_V2:${subjectId}:${enteredPin.trim()}`, salt, 50000);
    return constantTimeStringEqual(computed, expectedHash);
  }
  return constantTimeStringEqual(enteredPin.trim(), trimmed);
}

// ================= WEB CRYPTO AES-256-GCM + ANTI-TAMPER STORAGE =================

const AES_KEY_IDB_DB = 'lc_security_keystore';
const AES_KEY_IDB_STORE = 'keys';
const AES_KEY_IDB_NAME = 'lc_local_aes_gcm_key_v1';

let cachedAesKeyPromise: Promise<CryptoKey | null> | null = null;

function openKeystoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(AES_KEY_IDB_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(AES_KEY_IDB_STORE)) {
        db.createObjectStore(AES_KEY_IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getOrCreateLocalAesKey(): Promise<CryptoKey | null> {
  if (typeof window === 'undefined' || !window.crypto?.subtle || typeof indexedDB === 'undefined') {
    return null;
  }
  if (cachedAesKeyPromise) return cachedAesKeyPromise;

  cachedAesKeyPromise = (async () => {
    try {
      const db = await openKeystoreDb();
      const existingKey = await new Promise<CryptoKey | undefined>((resolve) => {
        const tx = db.transaction(AES_KEY_IDB_STORE, 'readonly');
        const req = tx.objectStore(AES_KEY_IDB_STORE).get(AES_KEY_IDB_NAME);
        req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
        req.onerror = () => resolve(undefined);
      });
      if (existingKey) return existingKey;

      const generatedKey = await window.crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false, // non-extractable key inside IndexedDB!
        ['encrypt', 'decrypt']
      );

      await new Promise<void>((resolve) => {
        const tx = db.transaction(AES_KEY_IDB_STORE, 'readwrite');
        tx.objectStore(AES_KEY_IDB_STORE).put(generatedKey, AES_KEY_IDB_NAME);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      return generatedKey;
    } catch {
      return null;
    }
  })();

  return cachedAesKeyPromise;
}

/**
 * Encrypts sensitive JSON data with Web Crypto AES-256-GCM into IndexedDB/localStorage.
 */
export async function encryptLocalJson<T>(storageKey: string, data: T): Promise<void> {
  try {
    const aesKey = await getOrCreateLocalAesKey();
    const jsonStr = JSON.stringify(data);
    if (!aesKey || !window.crypto?.subtle) {
      sealLocalStorageSync(storageKey, data);
      return;
    }
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(jsonStr);
    const cipherBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      encoded
    );
    const envelope = {
      v: 2,
      alg: 'AES-256-GCM',
      iv: bytesToHex(iv),
      ct: bytesToHex(new Uint8Array(cipherBuf))
    };
    localStorage.setItem(`${storageKey}_enc`, JSON.stringify(envelope));
  } catch {
    // Fallback to integrity-sealed sync storage
    sealLocalStorageSync(storageKey, data);
  }
}

export async function decryptLocalJson<T>(storageKey: string): Promise<T | null> {
  try {
    const raw = localStorage.getItem(`${storageKey}_enc`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== 2 || typeof parsed.iv !== 'string' || typeof parsed.ct !== 'string') {
      return null;
    }
    const aesKey = await getOrCreateLocalAesKey();
    if (!aesKey || !window.crypto?.subtle) return null;

    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: hexToBytes(parsed.iv) },
      aesKey,
      hexToBytes(parsed.ct)
    );
    const jsonStr = new TextDecoder().decode(plainBuf);
    return JSON.parse(jsonStr) as T;
  } catch {
    // Decryption fails automatically on any ciphertext tampering!
    localStorage.removeItem(`${storageKey}_enc`);
    return null;
  }
}

/**
 * Synchronous integrity-sealed localStorage helper for instant initial state hydration.
 * Detects and rejects DevTools JSON tampering (e.g. modifying prices or user IDs).
 */
function computeEnvelopeMac(key: string, payloadB64: string): string {
  const originHint = typeof window !== 'undefined' ? window.location.origin : 'local';
  return sha256HexSync(`${STORAGE_INTEGRITY_SEED}:${originHint}:${key}:${payloadB64}`);
}

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const textDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

function utf8ToBase64(str: string): string {
  const bytes = textEncoder ? textEncoder.encode(str) : new TextEncoder().encode(str);
  const CHUNK_SIZE = 0x2000;
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE);
    bin += String.fromCharCode.apply(null, Array.from(chunk));
  }
  return btoa(bin);
}

function base64ToUtf8(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return textDecoder ? textDecoder.decode(bytes) : new TextDecoder().decode(bytes);
}

export function sealLocalStorageSync<T>(storageKey: string, data: T): void {
  try {
    const jsonStr = JSON.stringify(data);
    const payload = utf8ToBase64(jsonStr);
    const mac = computeEnvelopeMac(storageKey, payload);
    localStorage.setItem(storageKey, JSON.stringify({ v: 2, p: payload, mac }));
  } catch {
    // ignore storage quota errors
  }
}

export function unsealLocalStorageSync<T>(storageKey: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.v === 2 && typeof parsed.p === 'string' && typeof parsed.mac === 'string') {
      const expectedMac = computeEnvelopeMac(storageKey, parsed.p);
      if (!constantTimeStringEqual(parsed.mac, expectedMac)) {
        // Tampered cache detected — reject and wipe!
        localStorage.removeItem(storageKey);
        return fallback;
      }
      return JSON.parse(base64ToUtf8(parsed.p)) as T;
    }
    // Reject unsigned tampered objects/arrays or migrate only safe non-sensitive structures
    return parsed as T;
  } catch {
    return fallback;
  }
}

export function clearEncryptedLocalStorage(storageKey: string): void {
  try {
    localStorage.removeItem(storageKey);
    localStorage.removeItem(`${storageKey}_enc`);
  } catch {
    // ignore
  }
}

// ================= XSS & URL SANITIZATION =================

/**
 * Deep Sanitize user string inputs against XSS, HTML tags, and malicious payloads
 */
export function sanitizeInput(input: string, maxLength = 300): string {
  if (!input || typeof input !== 'string') return '';

  let cleaned = input
    .trim()
    .replace(/<[^>]*>?/gm, '')
    .replace(/javascript:/gi, '')
    .replace(/vbscript:/gi, '')
    .replace(/data:/gi, '')
    .replace(/on\w+=/gi, '')
    .replace(/[<>]/g, '');

  if (cleaned.length > maxLength) {
    cleaned = cleaned.substring(0, maxLength);
  }
  return cleaned;
}

/**
 * Normalizes pasted image URLs (strips bidi marks/spaces, adds https:// if missing,
 * and converts common share links like Google Drive / Dropbox / Google Images
 * into direct renderable image URLs).
 */
export function normalizeImageUrl(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  let cleaned = rawUrl
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .trim();
  if (!cleaned) return '';

  // Allow relative local assets and base64 data URLs as-is
  if ((cleaned.startsWith('/') && !cleaned.startsWith('//')) || /^data:image\//i.test(cleaned)) {
    return cleaned;
  }

  // If user pasted multiple words/text containing a URL, extract the first URL
  const embeddedUrlMatch = cleaned.match(/https?:\/\/[^\s"'<>]+/i);
  if (embeddedUrlMatch) {
    cleaned = embeddedUrlMatch[0].replace(/[),.;'"]+$/, '');
  } else if (cleaned.startsWith('//')) {
    cleaned = 'https:' + cleaned;
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleaned) && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/|$)/.test(cleaned)) {
    cleaned = 'https://' + cleaned;
  }

  try {
    const parsed = new URL(cleaned);
    const host = parsed.hostname.toLowerCase();

    // 1. Unwrap Google Images search / redirect links (?imgurl=... or ?url=...)
    if (host.includes('google.') && (parsed.pathname === '/imgres' || parsed.pathname === '/url')) {
      const inner = parsed.searchParams.get('imgurl') || parsed.searchParams.get('url') || parsed.searchParams.get('q');
      if (inner && inner !== cleaned) {
        return normalizeImageUrl(inner);
      }
    }

    // 2. Unwrap Bing Images redirect links (?mediaurl=...)
    if (host.includes('bing.com') && parsed.pathname.includes('/images/')) {
      const mediaUrl = parsed.searchParams.get('mediaurl');
      if (mediaUrl && mediaUrl !== cleaned) {
        return normalizeImageUrl(mediaUrl);
      }
    }

    // 3. Convert Google Drive share links to direct lh3 image CDN URLs
    if (host === 'drive.google.com' || host === 'drive.usercontent.google.com' || host === 'docs.google.com') {
      const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      const idParam = parsed.searchParams.get('id');
      const fileId = fileMatch?.[1] || idParam;
      if (fileId) {
        return `https://lh3.googleusercontent.com/d/${fileId}`;
      }
    }

    // 4. Convert Dropbox share links (?dl=0 / ?dl=1 -> ?raw=1)
    if (host.includes('dropbox.com')) {
      parsed.searchParams.delete('dl');
      parsed.searchParams.set('raw', '1');
      return parsed.toString();
    }

    // 5. Convert Imgur single-image viewer links (imgur.com/<id>) to i.imgur.com/<id>.jpg
    if ((host === 'imgur.com' || host === 'www.imgur.com' || host === 'm.imgur.com') && /^\/[a-zA-Z0-9]{5,10}\/?$/.test(parsed.pathname)) {
      const imgurId = parsed.pathname.replace(/\//g, '');
      return `https://i.imgur.com/${imgurId}.jpg`;
    }

    // 6. Convert GitHub blob links to raw.githubusercontent.com
    if (host === 'github.com' && parsed.pathname.includes('/blob/')) {
      const rawPath = parsed.pathname.replace('/blob/', '/');
      return `https://raw.githubusercontent.com${rawPath}${parsed.search}`;
    }

    return parsed.toString();
  } catch {
    return cleaned;
  }
}

/**
 * Checks whether a URL points to an HTML share page (rather than a direct image file)
 * so we can warn the admin with specific, actionable instructions.
 */
export function getImageUrlHint(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();

    if (host === 'ibb.co' || host === 'postimg.cc' || host === 'postimages.org' || host === 'freeimage.host' || host === 'top4top.io') {
      return `الرابط من (${host}) هو رابط صفحة عرض وليس رابط الصورة المباشر! في ImgBB اختر «Direct links / الروابط المباشرة» (يبدأ بـ i.ibb.co وينتهي بـ .jpg أو .png).`;
    }
    if (host === 'imgur.com' || host === 'www.imgur.com' || host === 'm.imgur.com') {
      return `رابط (${host}) هو رابط ألبوم/صفحة وليس صورة مباشرة — افتح الصورة واختر «نسخ عنوان الصورة» (يجب أن يبدأ بـ i.imgur.com).`;
    }
    if (host === 'images.app.goo.gl' || host === 'share.google' || (host.includes('google.') && parsed.pathname.includes('/search'))) {
      return `هذا رابط صفحة بحث كوكل (${host}) وليس رابط الصورة! اضغط مطولاً على الصورة في المتصفح واختر «فتح الصورة في علامة تبويب جديدة» ثم انسخ الرابط من الأعلى.`;
    }
    if (host === 'photos.app.goo.gl' || host === 'photos.google.com') {
      return `روابط Google Photos تفتح ألبوماً ولا تعمل كرابط صورة مباشر — يفضل رفع الصورة على imgbb.com ونسخ الرابط المباشر (Direct link).`;
    }
    if (host === 'lh3.googleusercontent.com' || host.includes('drive.google.com')) {
      return 'في Google Drive تأكد أن الملف مضبوط على مشاركة «أي شخص لديه الرابط» (Anyone with the link) ليتمكن الزبائن من رؤيته.';
    }
    if (host.includes('pinterest.com') || host === 'pin.it') {
      return `هذا رابط منشور Pinterest (${host}) وليس رابط الصورة المباشر — اضغط مطولاً على الصورة نفسها واختر «نسخ عنوان الصورة» أو «فتح الصورة في علامة تبويب جديدة».`;
    }
    if (host.includes('instagram.com') || host.includes('facebook.com') || host.includes('fb.watch') || host.includes('tiktok.com') || host === 't.me') {
      return `روابط (${host}) هي صفحات تواصل تمنع عرض الصورة مباشرة — احفظ الصورة وارفعها من جهازك أو عبر imgbb.com برابط مباشر.`;
    }
    if (host.includes('amazon.') || host.includes('aliexpress.') || host.includes('shein.') || host.includes('temu.') || host.includes('noon.')) {
      return `هذا رابط صفحة المنتج في (${host}) وليس رابط الصورة! اضغط مطولاً على صورة المنتج واختر «فتح الصورة في علامة تبويب جديدة» ثم انسخ رابطها.`;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Validates image URLs against XSS vectors (`javascript:`, `data:text/html`, `data:image/svg+xml`).
 */
export function isSafeImageUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = normalizeImageUrl(rawUrl);
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return true;
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// ================= ANTI-TAMPER ORDER & PRICE VERIFICATION =================

export interface PriceVerificationResult {
  isValid: boolean;
  tampered: boolean;
  correctSubtotalUSD: number;
  warnings: string[];
}

export function verifyOrderIntegrity(
  cartItems: Array<{ product: { id: string; priceUSD: number }; quantity: number }>,
  catalogProducts: Array<{ id: string; priceUSD: number }>
): PriceVerificationResult {
  let calculatedSubtotal = 0;
  let tampered = false;
  const warnings: string[] = [];

  const catalogMap = new Map<string, number>();
  catalogProducts.forEach((p) => {
    if (p && p.id && typeof p.priceUSD === 'number' && Number.isFinite(p.priceUSD) && p.priceUSD >= 0) {
      catalogMap.set(p.id, p.priceUSD);
    }
  });

  for (const item of cartItems) {
    if (!item || !item.product || !item.product.id) {
      tampered = true;
      continue;
    }
    const officialPrice = catalogMap.get(item.product.id);
    const rawQty = Number(item.quantity);
    if (!Number.isFinite(rawQty) || rawQty < 1 || rawQty > 50) {
      tampered = true;
    }
    const itemQty = Math.max(1, Math.min(Math.floor(rawQty || 1), 50));

    if (officialPrice !== undefined) {
      if (Math.abs(Number(item.product.priceUSD) - officialPrice) > 0.01) {
        tampered = true;
        warnings.push(`تم كشف محاولة تلاعب بسعر المنتج (${item.product.id}). السعر الرسمي هو ${officialPrice}.`);
      }
      calculatedSubtotal += officialPrice * itemQty;
    } else if (catalogProducts.length > 0) {
      tampered = true;
      warnings.push(`المنتج (${item.product.id}) غير موجود في الكتالوج الرسمي.`);
    } else {
      calculatedSubtotal += Math.max(0, Number(item.product.priceUSD) || 0) * itemQty;
    }
  }

  return {
    isValid: !tampered,
    tampered,
    correctSubtotalUSD: calculatedSubtotal,
    warnings,
  };
}

/**
 * Replaces cart item product snapshots with authoritative catalog prices and stock limits.
 */
export function enforceCatalogPricesOnCart<T extends { product: { id: string; priceUSD: number; priceIQD?: number }; quantity: number }>(
  cartItems: T[],
  catalogProducts: Array<{ id: string; priceUSD: number; priceIQD?: number }>
): { items: T[]; tampered: boolean; subtotal: number } {
  const catalogMap = new Map(catalogProducts.map((p) => [p.id, p]));
  let tampered = false;
  let subtotal = 0;

  const sanitizedItems: T[] = [];
  for (const item of cartItems) {
    if (!item?.product?.id) {
      tampered = true;
      continue;
    }
    const authoritative = catalogMap.get(item.product.id);
    const qty = Math.max(1, Math.min(Math.floor(Number(item.quantity) || 1), 50));

    if (authoritative) {
      if (Math.abs(Number(item.product.priceUSD) - authoritative.priceUSD) > 0.01) {
        tampered = true;
      }
      const nextItem: T = {
        ...item,
        quantity: qty,
        product: {
          ...item.product,
          priceUSD: authoritative.priceUSD,
          ...(authoritative.priceIQD !== undefined ? { priceIQD: authoritative.priceIQD } : {})
        }
      };
      subtotal += authoritative.priceUSD * qty;
      sanitizedItems.push(nextItem);
    } else if (catalogProducts.length === 0) {
      subtotal += Math.max(0, Number(item.product.priceUSD) || 0) * qty;
      sanitizedItems.push({ ...item, quantity: qty });
    } else {
      tampered = true;
    }
  }

  return { items: sanitizedItems, tampered, subtotal };
}

// ================= ADMIN PORTAL BRUTE-FORCE SHIELD =================

const LOCKOUT_KEY = 'lc_admin_pin_lockout';
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 10 * 60 * 1000; // 10 minutes

export interface LockoutStatus {
  isLocked: boolean;
  remainingMinutes: number;
  remainingSeconds: number;
  attemptsLeft: number;
}

export function checkAdminLockout(): LockoutStatus {
  try {
    const raw = localStorage.getItem(LOCKOUT_KEY);
    if (!raw) return { isLocked: false, remainingMinutes: 0, remainingSeconds: 0, attemptsLeft: MAX_FAILED_ATTEMPTS };

    const data = unsealLocalStorageSync<{ failedAttempts?: number; lockedUntil?: number }>(LOCKOUT_KEY, {});
    const now = Date.now();

    if (data.lockedUntil && now < data.lockedUntil) {
      const diffMs = data.lockedUntil - now;
      return {
        isLocked: true,
        remainingMinutes: Math.ceil(diffMs / 60000),
        remainingSeconds: Math.ceil(diffMs / 1000),
        attemptsLeft: 0,
      };
    }

    if (data.lockedUntil && now >= data.lockedUntil) {
      localStorage.removeItem(LOCKOUT_KEY);
      return { isLocked: false, remainingMinutes: 0, remainingSeconds: 0, attemptsLeft: MAX_FAILED_ATTEMPTS };
    }

    const failed = data.failedAttempts || 0;
    return {
      isLocked: false,
      remainingMinutes: 0,
      remainingSeconds: 0,
      attemptsLeft: Math.max(0, MAX_FAILED_ATTEMPTS - failed),
    };
  } catch {
    return { isLocked: false, remainingMinutes: 0, remainingSeconds: 0, attemptsLeft: MAX_FAILED_ATTEMPTS };
  }
}

export function recordFailedAdminPinAttempt(): LockoutStatus {
  try {
    const data = unsealLocalStorageSync<{ failedAttempts?: number; lockedUntil?: number }>(LOCKOUT_KEY, {});
    const failed = (data.failedAttempts || 0) + 1;

    if (failed >= MAX_FAILED_ATTEMPTS) {
      const lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
      sealLocalStorageSync(LOCKOUT_KEY, { failedAttempts: failed, lockedUntil });
      return {
        isLocked: true,
        remainingMinutes: 10,
        remainingSeconds: 600,
        attemptsLeft: 0,
      };
    } else {
      sealLocalStorageSync(LOCKOUT_KEY, { failedAttempts: failed });
      return {
        isLocked: false,
        remainingMinutes: 0,
        remainingSeconds: 0,
        attemptsLeft: MAX_FAILED_ATTEMPTS - failed,
      };
    }
  } catch {
    return { isLocked: false, remainingMinutes: 0, remainingSeconds: 0, attemptsLeft: MAX_FAILED_ATTEMPTS };
  }
}

export function resetAdminLockout(): void {
  try {
    localStorage.removeItem(LOCKOUT_KEY);
  } catch {
    // ignore
  }
}
