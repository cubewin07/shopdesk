import type { ProductVariant } from '../../connectors/types';
import { isSold } from '../orders/sold';
import { vnDate } from '../stats/period';
import { DAY_MS, vnDayStart } from '../stats/vn-time';
import type { Database } from '../store/db';
import { skuKey, type CostRow, type Goods } from './cost-book';
import { CostPricesStore } from './cost-prices-store';
import { shownShops } from './costs-report';
import type { Finance } from './finance';

/** Something the shops sell or stock, to be given a cost price. */
export interface CostItem {
  key: string;
  /** The same for every variant of one product. */
  product: string;
  name: string;
  /** Empty when the product has none, or the source names none. */
  variant: string;
  /** Null: it has none, or its shops use different ones. */
  sku: string | null;
  shopIds: string[];
  /** Units in the days asked for. */
  sold: number;
  /** Now, over its shops. Null: not read. */
  stock: number | null;
  /** Orders whose profit is unknown because of this item, and their sales. */
  heldOrders: number;
  heldSales: number;
  /** Today's cost price; several when shops have their own. Empty: unknown. */
  costs: number[];
  /** More than one price fits and nothing says which. */
  several: boolean;
  /** The goods in the warehouse whose price it is. Null: it has its own, or none. */
  fromStock: string | null;
  /** Every price typed or imported for it, the newest first. */
  prices: CostRow[];
}
export interface CostItems {
  items: CostItem[];
  /** Each order once, whatever the number of its items without a cost. */
  heldOrders: number;
  heldSales: number;
  /** Of those, orders with goods the platform doesn't name: no cost price can help them. */
  unnamedOrders: number;
}

interface Seen extends Goods {
  shopId: string;
}

/** Giá vốn: what is sold or stocked, starting with what holds back the most sales. */
export function costItems(db: Database, finance: Finance, days: number, now: number): CostItems {
  const book = finance.costBook();
  const today = vnDate(now);
  const shopIds = shownShops(db).map((s) => s.id);
  const orders = finance.ordersIn({ from: vnDayStart(now) - (days - 1) * DAY_MS, to: now + 1, shopIds }).filter(isSold);
  const stocked = shopIds.flatMap((shopId) =>
    (db.prepare('SELECT name, variants_json AS variants FROM products WHERE shop_id = ?').all(shopId) as { name: string; variants: string | null }[]).flatMap((p) =>
      (p.variants ? (JSON.parse(p.variants) as ProductVariant[]) : []).map((v) => ({ shopId, name: p.name, variant: v.name, sku: v.sku, stock: v.stock })),
    ),
  );

  // One name with two codes in one shop: two different things that the name doesn't tell apart.
  const codes = new Map<string, Set<string>>();
  const apart = new Set<string>();
  for (const g of [...stocked, ...orders.flatMap((o) => o.items.map((i) => ({ ...i, shopId: o.shopId })))]) {
    const id = book.identify(g);
    if (id.variant || !g.sku) continue;
    const at = `${g.shopId}|${id.full}`;
    const seen = (codes.get(at) ?? new Set<string>()).add(skuKey(g.sku));
    codes.set(at, seen);
    if (seen.size > 1) apart.add(id.full);
  }

  type Draft = CostItem & { skus: Set<string>; sample: Map<string, Seen> };
  const by = new Map<string, Draft>();
  const itemOf = (g: Seen): Draft => {
    const id = book.identify(g);
    const key = apart.has(id.full) && g.sku ? `${id.full}|${skuKey(g.sku)}` : id.full;
    let item = by.get(key);
    if (!item) {
      item = { key, product: id.product, name: g.name, variant: id.variant && g.variant ? g.variant : '', sku: null, shopIds: [], sold: 0, stock: null, heldOrders: 0, heldSales: 0, costs: [], several: false, fromStock: null, prices: [], skus: new Set(), sample: new Map() };
      by.set(key, item);
    }
    if (g.sku) item.skus.add(g.sku.trim());
    // A line with a code can be found by it, so it is the better one to look a price up with.
    if (!item.sample.get(g.shopId)?.sku) item.sample.set(g.shopId, g);
    return item;
  };

  for (const s of stocked) {
    const item = itemOf(s);
    item.stock = (item.stock ?? 0) + Math.max(0, s.stock);
  }
  const out: CostItems = { items: [], heldOrders: 0, heldSales: 0, unnamedOrders: 0 };
  for (const o of orders) {
    const { costs, goods } = finance.judge(o);
    if (goods === null) {
      out.heldOrders += 1;
      out.heldSales += o.total;
    }
    if (o.items.length === 0 || o.items.some((i) => i.unnamed)) out.unnamedOrders += 1;
    const holding = new Set<Draft>();
    o.items.forEach((i, n) => {
      if (i.unnamed) return;
      const item = itemOf({ ...i, shopId: o.shopId });
      item.sold += i.quantity;
      if (goods === null && costs[n] === null) holding.add(item);
    });
    for (const item of holding) {
      item.heldOrders += 1;
      item.heldSales += o.total;
    }
  }

  const prices = new CostPricesStore(db).all().map((row) => ({ row, full: book.identify(row).full, sku: skuKey(row.sku) }));
  out.items = [...by.values()].map(({ skus, sample, ...item }) => {
    const found = [...sample.values()].map((g) => book.costOf(g.shopId, g, today));
    const codesOf = new Set([...skus].map(skuKey));
    return {
      ...item,
      sku: codesOf.size === 1 ? [...skus][0]! : null,
      shopIds: shopIds.filter((id) => sample.has(id)),
      costs: [...new Set(found.flatMap((f) => (f.cost === null ? [] : [f.cost])))],
      several: found.some((f) => f.cost === null && f.why === 'several'),
      fromStock: found.flatMap((f) => (f.cost !== null && f.goods) || [])[0] ?? null,
      prices: prices.filter((p) => (p.sku !== '' && codesOf.has(p.sku)) || (p.full === item.key.split('|')[0] && (!p.sku || codesOf.size === 0 || codesOf.has(p.sku) || item.variant !== ''))).map((p) => p.row),
    };
  });
  out.items.sort((x, y) => y.heldSales - x.heldSales || Number(x.costs.length > 0) - Number(y.costs.length > 0) || y.sold - x.sold || x.name.localeCompare(y.name, 'vi') || x.variant.localeCompare(y.variant, 'vi'));
  return out;
}
