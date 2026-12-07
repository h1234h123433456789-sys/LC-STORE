# LC Luxury Boutique — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Public Catalog Integrity (`products`, `productLists`, public `settings`)**:
   - Storefront visitors may read `products`, `productLists`, and the public metadata documents `settings/catalog_meta`, `settings/store_categories`, `settings/free_shipping`.
   - Only a verified Administrator (`isAdmin()`) may create, update, or delete catalog items, lists, or settings.
2. **Admin Secrets Isolation (`settings/admin_security`, `settings/admin_staff`, `admins`)**:
   - No unauthenticated user or regular customer may read, list, create, update, or delete admin security settings, staff PIN hashes, or admin role records.
3. **Customer PII Isolation (`users/{userId}`)**:
   - Customer profiles (`name`, `email`, `phone`, `isBlocked`) are readable and creatable strictly by the owning authenticated verified user (`request.auth.uid == userId`) or by `isAdmin()`.
   - Only `isAdmin()` may list all users or modify RBAC/moderation fields (`isBlocked`, `blockedAt`, `blockReason`). Customers may only update `name` and `phone` on their own unblocked profile.
4. **Order Integrity & PII Isolation (`orders/{orderId}`)**:
   - Orders contain sensitive PII (`customer.name`, `customer.phone`, `customer.address`, `customer.notes`).
   - Only the owning customer (`resource.data.ownerUid == request.auth.uid`) or `isAdmin()` may `get` or `list` an order.
   - Blocked users (`users/{uid}.isBlocked == true`) cannot create orders.
   - Newly created orders must set `ownerUid == request.auth.uid`, `status == 'pending'`, `paymentMethod == 'cod'`, `items.size() >= 1 && items.size() <= 50`, and strictly pass key/type/size validation.
   - Only `isAdmin()` may transition order `status` (`approved`, `delivered`, `rejected`) or delete orders.
5. **Path ID Poisoning Guard**:
   - All document IDs (`productId`, `listId`, `orderId`, `userId`, `docId`, `adminId`) must match `^[a-zA-Z0-9_\-]+$` and be between 1 and 128 characters.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Settings Dump**: Anonymous `get /settings/admin_security` to steal Admin PIN -> MUST return `PERMISSION_DENIED`.
2. **Unauthenticated Product Tampering**: Anonymous `update /products/p1` setting `priceUSD: 0` -> MUST return `PERMISSION_DENIED`.
3. **Unauthenticated Product Deletion**: Anonymous `delete /products/p1` -> MUST return `PERMISSION_DENIED`.
4. **Blanket Orders Scraping**: Verified customer running `list /orders` without scoping to `ownerUid == request.auth.uid` -> MUST return `PERMISSION_DENIED`.
5. **Cross-User Order Read**: Customer A running `get /orders/order_owned_by_B` -> MUST return `PERMISSION_DENIED`.
6. **Pre-Approved Order Creation Spoof**: Customer creating order with `status: "approved"` instead of `"pending"` -> MUST return `PERMISSION_DENIED`.
7. **Shadow Field / Ghost Admin Flag Injection**: Customer creating `/users/{uid}` with `role: "admin"` or `isBlocked: false` hijack, or extra ghost keys -> MUST return `PERMISSION_DENIED`.
8. **Self-Unblock Privilege Escalation**: Blocked customer updating `/users/{uid}` with `{ isBlocked: false }` -> MUST return `PERMISSION_DENIED`.
9. **Blocked Customer Order Bypass**: Blocked customer attempting `create /orders/{orderId}` directly via SDK -> MUST return `PERMISSION_DENIED`.
10. **Email Verification Spoof**: Unverified auth token (`email_verified: false`) claiming admin email attempting write -> MUST return `PERMISSION_DENIED`.
11. **Document ID Poisoning**: Creating `/orders/../../../../etc/passwd` or a 1,500-char ID -> MUST return `PERMISSION_DENIED`.
12. **Denial-of-Wallet Oversized Payload**: Customer creating an order with `items.size() > 50` or 5KB string in `orderNumber` -> MUST return `PERMISSION_DENIED`.
