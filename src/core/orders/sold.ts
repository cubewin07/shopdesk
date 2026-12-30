import type { Order, OrderItem, OrderStatus } from '../../connectors/types';
import { normalizeVi } from '../policy/normalize';

/** Orders that bring in no money. Every figure uses this one rule (overview-money design §4). */
export const NOT_SOLD: ReadonlySet<OrderStatus> = new Set(['unpaid', 'cancelled', 'return_refund']);
export const isSold = (o: Pick<Order, 'status'>): boolean => !NOT_SOLD.has(o.status);

/**
 * SQL: what an order brings in before fees. Shopee's `total` is what the buyer pays, and Shopee pays the shop for its own
 * vouchers, so what the goods sold for counts where the source says it (overview-money design §4).
 */
export const SALES = "COALESCE(json_extract(raw_json, '$.sales'), total)";

/** The same product under the same key, whatever its capitals and accents. */
export const productKey = (name: string): string => normalizeVi(name);

/** A line's sales. Some sources give no line prices; with a single line the order total is that line. Null: not known. */
export function lineSales(o: Pick<Order, 'total' | 'items'>, i: OrderItem): number | null {
  if (i.price > 0) return i.price * i.quantity;
  return o.items.length === 1 ? o.total : null;
}

/** `amount` in parts as large as `weights`, in whole đồng that add up to it. */
export function split(amount: number, weights: readonly number[]): number[] {
  const all = weights.reduce((n, w) => n + w, 0);
  let seen = 0;
  let given = 0;
  return weights.map((w) => {
    seen += w;
    const upTo = Math.round((amount * seen) / all);
    const part = upTo - given;
    given = upTo;
    return part;
  });
}

/** Each line's part of what the order brought in, discounts included. Null when the source doesn't say what each line cost the buyer. */
export function salesPerLine(o: Pick<Order, 'total' | 'items'>): number[] | null {
  if (o.items.length === 1) return [o.total];
  const sales = o.items.map((i) => lineSales(o, i));
  const sum = sales.reduce<number>((n, s) => n + (s ?? 0), 0);
  // Lines without a price are gifts only when the others make up the whole order.
  if (sum <= 0 || (sales.includes(null) && sum !== o.total)) return null;
  return split(o.total, sales.map((s) => s ?? 0));
}
