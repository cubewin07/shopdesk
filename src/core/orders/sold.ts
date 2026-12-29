import type { Order, OrderItem, OrderStatus } from '../../connectors/types';
import { normalizeVi } from '../policy/normalize';

/** Orders that bring in no money. Every figure uses this one rule (overview-money design §4). */
export const NOT_SOLD: ReadonlySet<OrderStatus> = new Set(['unpaid', 'cancelled', 'return_refund']);
export const isSold = (o: Pick<Order, 'status'>): boolean => !NOT_SOLD.has(o.status);

/** The same product under the same key, whatever its capitals and accents. */
export const productKey = (name: string): string => normalizeVi(name);

/** A line's sales. Some sources give no line prices; with a single line the order total is that line. Null: not known. */
export function lineSales(o: Pick<Order, 'total' | 'items'>, i: OrderItem): number | null {
  if (i.price > 0) return i.price * i.quantity;
  return o.items.length === 1 ? o.total : null;
}
