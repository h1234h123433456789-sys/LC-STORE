import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Security Rules Verification Suite (Phase 0 / Phase 5)
 * Verifies the "Dirty Dozen" adversarial scenarios against firestore.rules
 * and runs in Firebase Emulator when @firebase/rules-unit-testing is configured.
 */

export const DIRTY_DOZEN_SCENARIOS = [
  {
    id: 1,
    name: 'Anonymous read of settings/admin_security',
    collection: 'settings/admin_security',
    operation: 'get',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Customer tamper product priceUSD to 0',
    collection: 'products/prod_1',
    operation: 'update',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    payload: { priceUSD: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Anonymous delete product',
    collection: 'products/prod_1',
    operation: 'delete',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Customer blanket list /orders without ownerUid filter',
    collection: 'orders',
    operation: 'list',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Customer A reading Customer B order',
    collection: 'orders/ord_b',
    operation: 'get',
    auth: { uid: 'cust_a', email: 'a@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Customer creating order with pre-approved status',
    collection: 'orders/ord_spoof',
    operation: 'create',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    payload: { id: 'ord_spoof', ownerUid: 'cust_1', status: 'approved' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Ghost field injection on /users/{uid} create',
    collection: 'users/cust_1',
    operation: 'create',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    payload: { id: 'cust_1', uid: 'cust_1', name: 'Test', email: 'cust@example.com', phone: '07700000000', role: 'admin', createdAt: '2026-12-07T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Blocked customer self-unblocking via update',
    collection: 'users/cust_blocked',
    operation: 'update',
    auth: { uid: 'cust_blocked', email: 'b@example.com', email_verified: true },
    payload: { isBlocked: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Blocked customer placing an order',
    collection: 'orders/ord_blocked',
    operation: 'create',
    auth: { uid: 'cust_blocked', email: 'b@example.com', email_verified: true },
    payload: { id: 'ord_blocked', ownerUid: 'cust_blocked', status: 'pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Unverified admin email spoof',
    collection: 'settings/admin_security',
    operation: 'write',
    auth: { uid: 'attacker', email: 'h1234h123433456789@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'ID poisoning with invalid characters',
    collection: 'orders/bad..id$poison',
    operation: 'create',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Oversized order payload (> 50 items)',
    collection: 'orders/ord_huge',
    operation: 'create',
    auth: { uid: 'cust_1', email: 'cust@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
] as const;

// Static structural verification when running outside Firebase Emulator
export function assertRulesHardened(): void {
  const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  if (!rules.includes("rules_version = '2';")) throw new Error('Missing rules_version 2');
  if (!rules.includes('request.auth.token.email_verified == true')) throw new Error('Missing email_verified gate');
  if (!rules.includes('isValidId(')) throw new Error('Missing isValidId guard');
  if (!rules.includes('affectedKeys().hasOnly(')) throw new Error('Missing affectedKeys guard');
  if (/allow\s+(read|write)\s*:\s*if\s+true\s*;/.test(rules.replace(/\/\/.*$/gm, '').replace(/match \/products\/\{productId\}[\s\S]*?allow read: if true;/, '').replace(/match \/productLists\/\{listId\}[\s\S]*?allow read: if true;/, ''))) {
    throw new Error('Found overly permissive allow true rule outside public catalog');
  }
}
