# Security Summary

**Reviewed Files**: 11  
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Public Database Access & Unauthenticated Writes | `firestore.rules` | 150-235 | Products, product lists, orders, user profiles, and admin settings allowed broad public reads/writes without verifying identity, ownership, or admin role. | High | Fixed | Enforced deny-by-default rules requiring verified Firebase Authentication and store-owner checks for admin operations, `ownerUid == request.auth.uid` isolation for customer orders and profiles, and schema validation on every document write. |
| Hardcoded Default Admin PIN & Client Bypass | `src/components/AdminPortal.tsx` | 120-260 | Admin access previously accepted a static default PIN (`1234`) and trusted `localStorage.getItem('lc_admin_active_session')`, allowing anyone to unlock the dashboard via browser DevTools. | High | Fixed | Replaced with Dual Verification: verified Store Owner Google Sign-In (`firebaseAdminReady`) plus server-validated passcode authentication (`/api/admin/claim` & `/api/admin/login` using `scrypt` hashes and HMAC-SHA256 Bearer tokens) with IP lockout. |
| Unauthenticated Server Key Configuration | `server.ts` | 390-405 | `POST /api/admin/set-email-key` allowed any caller without authentication to overwrite the runtime email provider API key (`customResendKey` / `customBrevoKey`). | High | Fixed | Protected `POST /api/admin/set-email-key` (and `GET /api/admin/verify-session`, `POST /api/admin/change-passcode`) behind `requireAdminSession` verifying an HMAC-signed Bearer token. |
| HTML/Header Injection in Email Templates | `server.ts` | 422-458 | User-supplied `name`, `phone`, and `email` were interpolated directly into the HTML OTP email body and mail headers. | High | Fixed | Added `escapeHtml()` and `stripHeaderControls()` before rendering `safeName`, `safePhone`, `safeOtp`, and `safeRecipient`, plus bounded input lengths. |
| Weak OTP Generation & Rate Limiting | `server.ts` | 562-661 | OTP verification lacked per-IP rate limiting and relied on non-timing-safe equality checks. | Medium | Fixed | Switched OTP generation to `crypto.randomInt(100000, 1000000)`, verification to `crypto.timingSafeEqual` (`constantTimeCompare`), and enforced per-IP sliding-window limits and brute-force lockouts. |
| Weak Hashing Fallback & Unsealed Local Storage | `src/utils/security.ts` | 15-398 | Client password/PIN hashing had a weak 32-bit fallback, and cart/session/order caches in `localStorage` were stored unencrypted without integrity checks. | Medium | Fixed | Implemented Pure-JS SHA-256 + Web Crypto PBKDF2-SHA256 for password/PIN hashing (`hashPin`, `verifyPin`), Web Crypto AES-256-GCM encryption (`encryptLocalJson`, `decryptLocalJson` with a non-extractable IndexedDB key), and synchronous tamper-evident HMAC sealing (`sealLocalStorageSync`, `unsealLocalStorageSync`). |
| Client-Side Price & Cart Tampering | `src/components/CheckoutModal.tsx`, `src/App.tsx` | 1442-1467 | Checkout totals could previously trust client-modified prices in `localStorage` if someone edited `lc_cart` in DevTools. | High | Fixed | Enforced `enforceCatalogPricesOnCart()` and `verifyOrderIntegrity()` against the live official product catalog inside both `CheckoutModal` and `App.tsx`, overwriting tampered item prices and rejecting nonexistent SKUs before saving to Firestore. |
| Unsafe Image URL Schemes | `src/utils/security.ts`, `src/components/AdminPortal.tsx` | 426-441 | Arbitrary image URLs could potentially accept unsafe schemes such as `javascript:` or inline `data:image/svg+xml`. | Medium | Fixed | Added `isSafeImageUrl()` permitting only HTTPS/HTTP URLs, local paths, and raster base64 data URIs (`png`, `jpeg`, `jpg`, `webp`, `gif`), and wired it into product image URL inputs in `AdminPortal.tsx`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Transport & HTTP Headers | `server.ts` | Disables `X-Powered-By`, limits JSON bodies to `100kb`, and sets `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Strict-Transport-Security`. |
| Customer Accounts & Passwords | `src/lib/firebase.ts`, `src/components/AuthModal.tsx` | Customers authenticate via Firebase Google Sign-In (`users/{uid}`) with verified tokens; no passwords are stored in Firestore or local storage. |
| PII Order Isolation | `firestore.rules`, `src/lib/firebase.ts` | Customer order queries require `ownerUid == request.auth.uid` on both rules and client queries, blocking access to other shoppers' phone numbers or addresses. |
| Plaintext Credential Elimination | `firestore.rules`, `src/lib/firebase.ts` | `settings/admin_security` and `settings/admin_staff` strictly permit salted `pinHash` values (`pin_v2:...`), completely disallowing plaintext `pin` fields. |
| Transitive Package Dependencies | `package.json`, `bun.lock` | Audited lockfile via `bun audit`; identified advisories are in transitive build/transport dependencies (`vite`, `vite-plugin-pwa`, `firebase`, `express`) not directly exposed through untrusted runtime user input, and should be periodically reviewed during future dependency upgrades. |

---

## PoC Verification

### 1. Client-Side Cart Price Tampering Blocked at Checkout
#### Summary
| Field | Value |
|---|---|
| Issue Type | Business Logic / Client Price Manipulation |
| Impact | High |
| Affected File | `src/utils/security.ts:504`, `src/App.tsx:1444` |
| Test Scenario | Attacker edits `lc_cart` in browser DevTools setting `product.priceUSD = 1` on a product whose catalog price is `45000` IQD and submits checkout. |

#### How It Was Fixed
Both `CheckoutModal` and `handleOrderPlaced` in `src/App.tsx` validate every item against the authoritative catalog loaded from Firestore via `enforceCatalogPricesOnCart()` and `verifyOrderIntegrity()`, plus `unsealLocalStorageSync()` immediately discards modified `localStorage` JSON.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Tampered `lc_cart` JSON is parsed during startup or submitted at `handleOrderPlaced` (`src/App.tsx:1442`) | Entered validation pipeline |
| 2 | `unsealLocalStorageSync` (`src/utils/security.ts:375`) verifies the envelope MAC and wipes tampered local storage | Unsigned/altered payload rejected |
| 3 | `enforceCatalogPricesOnCart` (`src/utils/security.ts:504`) replaces item `priceUSD` with the official catalog price and `verifyOrderIntegrity` (`src/App.tsx:1445`) recalculates `subtotalUSD` and `totalUSD` | **Handled Safely — Order always reflects real catalog prices** |

#### Conclusion
**Fix Verified** - Client-side price or quantity modifications cannot lower order totals or fabricate nonexistent products.

---

### 2. Unauthenticated Admin Access & `localStorage` Session Spoofing Prevented
#### Summary
| Field | Value |
|---|---|
| Issue Type | Authentication Bypass & Privilege Escalation |
| Impact | High |
| Affected File | `firestore.rules:26`, `server.ts:390`, `src/components/AdminPortal.tsx` |
| Test Scenario | External visitor sets `localStorage.setItem('lc_admin_active_session', 'true')`, submits default PIN `'1234'`, and sends `POST /api/admin/set-email-key` without a Bearer token. |

#### How It Was Fixed
Removed all trust in `lc_admin_active_session` and the `'1234'` bypass; separated admin unlocking into Firebase Store-Owner Google Sign-In plus server-issued HMAC-SHA256 Bearer tokens (`requireAdminSession` in `server.ts:170`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Visitor opens `#admin` with forged `lc_admin_active_session` | `App.tsx:338` and `AdminPortal.tsx:143` immediately remove the legacy key; `isAdminVerified` remains `false` |
| 2 | Visitor calls `POST /api/admin/set-email-key` without a valid Bearer token | `requireAdminSession` (`server.ts:170-175`) rejects with HTTP `401` |
| 3 | Visitor tries direct Firestore admin writes without verified owner Google token | `firestore.rules:26-31` (`isAdmin()`) evaluates `false` and denies every mutation/read | **Handled Safely — Admin API and database remain locked** |

#### Conclusion
**Fix Verified** - Forged browser storage keys and weak static PINs cannot unlock administrative operations on client, Express server, or Firestore.

---

### 3. XSS / HTML & Header Injection in Email Verification Handler
#### Summary
| Field | Value |
|---|---|
| Issue Type | Email HTML & Header Injection |
| Impact | High |
| Affected File | `server.ts:422-458` |
| Test Scenario | Attacker sends `POST /api/send-email-otp` with `name: "<img src=x onerror=alert(1)>\r\nBcc: victim@example.com"`. |

#### How It Was Fixed
Input fields pass through `stripHeaderControls()` to strip CR/LF/NUL control characters and `escapeHtml()` to encode HTML metacharacters before template interpolation.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request reaches `POST /api/send-email-otp` (`server.ts:562`) | IP rate limit checked (`checkRateLimit`) |
| 2 | `stripHeaderControls()` (`server.ts:56,579`) strips `\r`, `\n`, and `\0` and truncates length | Newline header injection eliminated |
| 3 | `escapeHtml()` (`server.ts:47,422`) converts `<`, `>`, `"`, `'` into HTML entities before building `htmlContent` | **Handled Safely — Rendered purely as harmless literal text** |

#### Conclusion
**Fix Verified** - Neither injected HTML markup nor mail header injection characters can execute or alter email headers.
