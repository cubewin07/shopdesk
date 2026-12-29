import type { OrderItem, OrderStatus } from '../../connectors/types';
import { isSold, lineSales, productKey, salesPerLine } from '../orders/sold';
import type { ProductProfit } from './sources';

export interface OrderRow {
  shopId: string;
  status: OrderStatus;
  total: number;
  items: OrderItem[];
  at: number;
}

export interface ProductSales {
  name: string;
  units: number;
  /** Null when some of it was sold in orders that don't say what each line cost. */
  revenue: number | null;
  /** Units in returned orders, which are not in `units`. */
  returned: number;
  shopIds: string[];
}

/** Sold less than in the earlier period. */
export interface FallingProduct {
  name: string;
  units: number;
  before: number;
}

export const PRODUCT_RANKINGS = ['units', 'revenue', 'profit', 'returned', 'falling'] as const;
export type ProductRanking = (typeof PRODUCT_RANKINGS)[number];

/** The first ten products by each measure. */
export interface TopProducts {
  units: ProductSales[];
  revenue: ProductSales[];
  returned: ProductSales[];
  /** Sold products with no known revenue. */
  revenueUnknown: number;
  /** Only products whose cost is known. */
  profit: ProductProfit[];
  /** Sold products without a known cost. */
  profitUnknown: number;
  /** The steepest first; null unless every order of both periods is known. */
  falling: FallingProduct[] | null;
}

export const TOP_PRODUCTS = 10;
/** Fewer sold than this before, and a fall says nothing. */
const FALLING_SOLD_BEFORE = 5;
const FALLING_SHARE = 0.2;

function salesByProduct(rows: readonly OrderRow[]): Map<string, ProductSales> {
  const by = new Map<string, Omit<ProductSales, 'shopIds'> & { shopIds: Set<string> }>();
  for (const o of rows) {
    const returned = o.status === 'return_refund';
    if (!returned && !isSold(o)) continue;
    // A discount comes off the products. What the buyer paid beyond them, like shipping, is no product's.
    const discounted = o.total > 0 && o.total < o.items.reduce((sum, i) => sum + i.price * i.quantity, 0) ? salesPerLine(o) : null;
    o.items.forEach((i, n) => {
      if (i.unnamed) return;
      const key = productKey(i.name);
      const cur = by.get(key) ?? { name: i.name, units: 0, revenue: 0, returned: 0, shopIds: new Set<string>() };
      by.set(key, cur);
      cur.shopIds.add(o.shopId);
      if (returned) {
        cur.returned += i.quantity;
        return;
      }
      const r = discounted?.[n] ?? lineSales(o, i);
      cur.units += i.quantity;
      cur.revenue = cur.revenue === null || r === null ? null : cur.revenue + r;
    });
  }
  return new Map([...by].map(([key, p]) => [key, { ...p, shopIds: [...p.shopIds] }]));
}

/** The largest first by each measure in turn, then by name, so the order never jumps. */
function top<T extends { name: string }>(list: readonly T[], ...measures: ((p: T) => number)[]): T[] {
  return list
    .toSorted((x, y) => measures.map((m) => m(y) - m(x)).find((d) => d !== 0) ?? x.name.localeCompare(y.name, 'vi'))
    .slice(0, TOP_PRODUCTS);
}

function fallingProducts(now: Map<string, ProductSales>, before: Map<string, ProductSales>): FallingProduct[] {
  const lost = (p: FallingProduct) => (p.before - p.units) / p.before;
  const all = [...before].map(([key, p]): FallingProduct => ({ name: now.get(key)?.name ?? p.name, units: now.get(key)?.units ?? 0, before: p.units }));
  return top(all.filter((p) => p.before >= FALLING_SOLD_BEFORE && lost(p) >= FALLING_SHARE), lost, (p) => p.before);
}

/** `earlier`: null unless every order of both periods is known. */
export function topProducts(current: readonly OrderRow[], earlier: readonly OrderRow[] | null, profit: { top: ProductProfit[]; unknown: number }): TopProducts {
  const by = salesByProduct(current);
  const all = [...by.values()];
  const sold = all.filter((p) => p.units > 0);
  const units = (p: ProductSales) => p.units;
  const revenue = (p: ProductSales) => p.revenue ?? -1;
  return {
    units: top(sold, units, revenue),
    revenue: top(sold, revenue, units),
    returned: top(all.filter((p) => p.returned > 0), (p) => p.returned, units),
    revenueUnknown: sold.filter((p) => p.revenue === null).length,
    profit: profit.top,
    profitUnknown: profit.unknown,
    falling: earlier && fallingProducts(by, salesByProduct(earlier)),
  };
}
