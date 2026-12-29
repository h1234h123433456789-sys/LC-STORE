export type Category = string;

export interface ProductList {
  id: string;
  name: string;
  description?: string;
  categories?: string[]; // Array of category names/labels assigned to this list
  productIds: string[];
  sortOrder?: number;
  createdAt: string;
}

export function sortProductLists(lists: ProductList[]): ProductList[] {
  return [...lists].sort((a, b) => {
    const aHas = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder);
    const bHas = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder);
    if (aHas && bHas && a.sortOrder !== b.sortOrder) {
      return (a.sortOrder as number) - (b.sortOrder as number);
    }
    if (aHas !== bHas) {
      return aHas ? -1 : 1;
    }
    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
      return timeA - timeB;
    }
    return a.id.localeCompare(b.id);
  });
}

export interface ProductVariantOption {
  name: string;
  stockCount: number;
  image?: string;
}

export interface Product {
  id: string;
  name: string;
  nameEn?: string;
  category: string;
  categoryLabel: string;
  priceUSD: number; // Amount in IQD (Dinar)
  priceIQD?: number;
  costPriceIQD?: number; // Optional wholesale/purchase cost per unit in IQD (admin profit calculation only)
  originalPriceUSD?: number;
  image: string;
  images?: string[]; // Multiple images support for gallery
  shortDesc: string;
  description: string;
  specs?: {
    material?: string;
    origin?: string;
    warranty?: string;
    dimensions?: string;
  };
  inStock: boolean;
  stockCount: number;
  rating: number;
  reviewsCount: number;
  isFeatured?: boolean;
  isFeaturedInStrip?: boolean;
  sizes?: string[]; // Optional legacy sizes
  customOptions?: string[]; // Optional custom options/variants defined by admin (e.g. colors, models, types)
  customOptionLabel?: string; // Optional label for the custom options (e.g. 'اللون / النوع المطلوب')
  variantOptions?: ProductVariantOption[]; // Per-option stock count and linked image
}

export function getProductVariants(product?: Product | null): ProductVariantOption[] {
  if (!product) return [];
  if (Array.isArray(product.variantOptions) && product.variantOptions.length > 0) {
    return product.variantOptions
      .filter((v) => v && typeof v.name === 'string' && v.name.trim().length > 0)
      .map((v) => ({
        name: v.name.trim(),
        stockCount: typeof v.stockCount === 'number' ? Math.max(0, Math.floor(v.stockCount)) : 10,
        ...(v.image && typeof v.image === 'string' && v.image.trim() ? { image: v.image.trim() } : {})
      }));
  }
  if (Array.isArray(product.customOptions) && product.customOptions.length > 0) {
    const fallbackStock = typeof product.stockCount === 'number' ? Math.max(0, Math.floor(product.stockCount)) : 10;
    return product.customOptions
      .filter((opt) => typeof opt === 'string' && opt.trim().length > 0)
      .map((opt) => ({
        name: opt.trim(),
        stockCount: fallbackStock
      }));
  }
  return [];
}

export function getTotalProductStock(product?: Product | null): number {
  if (!product) return 0;
  const variants = getProductVariants(product);
  if (variants.length > 0) {
    return variants.reduce(
      (sum, v) => sum + Math.max(0, Math.floor(Number(v.stockCount) || 0)),
      0
    );
  }
  if (product.inStock === false) return 0;
  return typeof product.stockCount === 'number'
    ? Math.max(0, Math.floor(product.stockCount))
    : 10;
}

export function isProductInStock(product?: Product | null): boolean {
  return getTotalProductStock(product) > 0;
}

export function getOutOfStockVariants(product?: Product | null): ProductVariantOption[] {
  return getProductVariants(product).filter(
    (v) => Math.max(0, Math.floor(Number(v.stockCount) || 0)) <= 0
  );
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedSize?: string; // Optional legacy chosen size
  selectedOption?: string; // Chosen custom option/variant by the customer
  selectedOptionLabel?: string; // Label of the custom option group
  selectedOptionImage?: string; // Image linked to the chosen custom option/variant
}

export interface User {
  id: string;
  uid?: string;
  name: string;
  email: string;
  phone: string;
  contactType?: 'email' | 'phone';
  contactValue?: string; // for compatibility
  joinedAt: string;
  isBlocked?: boolean;
  blockReason?: string;
  blockedAt?: string;
}

export interface Order {
  id: string;
  userId?: string;
  ownerUid?: string;
  orderNumber: string;
  createdAt: string;
  items: CartItem[];
  subtotalUSD: number;
  shippingUSD: number;
  totalUSD: number;
  currency: 'USD' | 'IQD';
  currencyRate: number; // e.g. 1320 IQD per USD
  customer: {
    name: string;
    contact: string;
    phone: string;
    city: string;
    address: string;
    notes?: string;
  };
  paymentMethod: 'cod';
  status: 'pending' | 'approved' | 'rejected' | 'returned' | 'delivered';
  adminNotes?: string;
  isFreeShipping?: boolean;
  stockDeducted?: boolean;
}

export type OrderAuditAction = 'approved' | 'rejected' | 'returned' | 'deleted' | 'delivered' | 'price_adjusted';

export interface OrderAuditLog {
  id: string;
  orderId: string;
  orderNumber: string;
  action: OrderAuditAction;
  actorId: string;
  actorName: string;
  actorRole: 'admin' | 'manager';
  customerName: string;
  customerPhone: string;
  totalIQD: number;
  itemsSummary: string;
  note?: string;
  createdAt: string;
  createdAtMs: number;
}

export interface ProfitSettlementOrderSummary {
  orderNumber: string;
  customerName: string;
  city: string;
  revenueIQD: number;
  costIQD: number;
  netProfitIQD: number;
  itemsCount: number;
  itemsSummary?: string;
  createdAt: string;
}

export interface ProfitSettlementProductSummary {
  name: string;
  optionLabel?: string;
  quantity: number;
  revenueIQD: number;
  costIQD: number;
  netProfitIQD: number;
}

export interface ProfitSettlement {
  id: string;
  settledAt: string;
  settledAtMs: number;
  periodStart: string;
  periodEnd: string;
  ordersCount: number;
  itemsCount: number;
  revenueIQD: number;
  costIQD: number;
  netProfitIQD: number;
  settledBy?: string;
  note?: string;
  ordersSnapshot?: ProfitSettlementOrderSummary[];
  productsSnapshot?: ProfitSettlementProductSummary[];
}

export interface FreeShippingConfig {
  enabled: boolean;
  minOrderAmountIQD: number; // Minimum order subtotal in IQD to unlock free shipping
  minItemsCount?: number; // Legacy fallback
}

export interface AdminStaffMember {
  id: string;
  name: string;
  pin?: string;
  pinHash?: string;
  role?: 'admin' | 'manager';
  createdAt: string;
  lastLoginAt?: string;
}

export interface AdminAuthSession {
  staff: {
    id: string;
    name: string;
    role?: string;
  };
  bearerToken?: string | null;
  unlockedAt: string;
}

/**
 * Determines whether a product belongs to a specific list.
 * Products explicitly assigned to any list(s) via `productIds` stay strictly isolated
 * to those list(s) and will NEVER leak into other lists that share the same category name.
 */
export function doesProductBelongToList(
  product: Product | null | undefined,
  targetList: ProductList | null | undefined,
  allLists: ProductList[]
): boolean {
  if (!product || !targetList) return false;

  const isDirectlyInTarget =
    Array.isArray(targetList.productIds) && targetList.productIds.includes(product.id);
  if (isDirectlyInTarget) return true;

  const isAssignedToAnyList = allLists.some(
    (l) => Array.isArray(l.productIds) && l.productIds.includes(product.id)
  );
  if (isAssignedToAnyList) return false;

  const listCats = (targetList.categories || []).map((c) => c.trim().toLowerCase());
  const pLabel = (product.categoryLabel || '').trim().toLowerCase();
  const pCat = (product.category || '').trim().toLowerCase();
  return listCats.includes(pLabel) || listCats.includes(pCat);
}
