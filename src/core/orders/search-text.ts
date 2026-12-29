import type { OrderItem } from '../../connectors/types';
import { normalizeVi } from '../policy/normalize';

/** What an order can be found by: its code, buyer, products and SKUs, each on a line of its own, without accents. */
export function orderSearchText(orderId: string, buyerId: string | null, buyerName: string | null, items: readonly OrderItem[]): string {
  const products = items.filter((i) => !i.unnamed).flatMap((i) => [i.variant ? `${i.name} ${i.variant}` : i.name, i.sku ?? '']);
  return [orderId, buyerId ?? '', buyerName ?? '', ...products].map(normalizeVi).filter(Boolean).join('\n');
}

/** The same for a stored row. Items that can't be read leave the order findable by the rest: opening the database must not fail on one. */
export function storedOrderSearchText(orderId: unknown, buyerId: unknown, buyerName: unknown, itemsJson: unknown): string {
  const text = (v: unknown) => (typeof v === 'string' ? v : null);
  let items: OrderItem[] = [];
  try {
    const parsed: unknown = JSON.parse(text(itemsJson) ?? '[]');
    if (Array.isArray(parsed)) items = parsed.filter((i): i is OrderItem => typeof (i as OrderItem | null)?.name === 'string');
  } catch {
    // found by its code and buyer
  }
  return orderSearchText(String(orderId), text(buyerId), text(buyerName), items);
}
