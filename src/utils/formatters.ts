export function toIQD(amount: number | undefined | null): number {
  const num = typeof amount === 'number' && !isNaN(amount) ? amount : Number(amount) || 0;
  return num > 0 && num < 250 ? Math.round(num * 1320) : Math.round(num);
}

export function formatPrice(amount: number | undefined | null, _currency?: 'USD' | 'IQD' | string): string {
  const iqdAmount = toIQD(amount);
  try {
    return `${iqdAmount.toLocaleString('ar-IQ')} د.ع`;
  } catch {
    return `${iqdAmount} د.ع`;
  }
}

export function getOrderProductsSubtotalIQD(order?: {
  items?: Array<{ product?: { priceUSD?: number | null }; quantity?: number | null }>;
  subtotalUSD?: number | null;
  totalUSD?: number | null;
  shippingUSD?: number | null;
  isFreeShipping?: boolean | null;
} | null): number {
  if (!order) return 0;
  if (Array.isArray(order.items) && order.items.length > 0) {
    return order.items.reduce((sum, it) => {
      const unitIQD = Math.max(0, toIQD(it?.product?.priceUSD ?? 0));
      const qty = Math.max(1, Number(it?.quantity) || 1);
      return sum + unitIQD * qty;
    }, 0);
  }
  if (typeof order.subtotalUSD === 'number' && !isNaN(order.subtotalUSD)) {
    return Math.max(0, toIQD(order.subtotalUSD));
  }
  const total = Math.max(0, toIQD(order.totalUSD ?? 0));
  const shipping = order.isFreeShipping ? 0 : Math.max(0, toIQD(order.shippingUSD ?? 0));
  return Math.max(0, total - shipping);
}

export function formatDateTime(isoString: string | undefined | null): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return String(isoString);
    return d.toLocaleDateString('ar-IQ', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return String(isoString);
  }
}

