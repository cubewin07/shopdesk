import type { Order } from '../../connectors/types';

type Bought = Pick<Order, 'items' | 'total'>;

/** How much a source says about what was bought. Some name only the first product of an order, or give no prices. */
function detail({ items, total }: Bought): number {
  if (items.length === 0) return 0;
  if (items.some((i) => i.unnamed)) return 1;
  // All prices 0 in an order that cost something: the prices aren't known.
  if (total === 0 || items.some((i) => i.price > 0)) return 4;
  return items.some((i) => i.sku || i.variant) ? 3 : 2;
}

/** Whether `a` says less about the products than `b`. Then it never replaces it, however new it is. */
export const saysLess = (a: Bought, b: Bought): boolean => detail(a) < detail(b);
