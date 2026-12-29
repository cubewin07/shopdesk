import type { OrderItem, OrderStatus, ProductVariant } from '../../connectors/types';
import { ORDERS_STALE_MS } from './shop-sync-store';
import { hasDataConnector, type Platform, type ShopSource } from '../domain';
import { normalizeVi } from '../policy/normalize';
import type { Database } from '../store/db';
import { DAY_MS, HOUR_MS, vnDayStart } from './vn-time';

export const OVERVIEW_PERIODS = ['today', 'yesterday', '7d', '30d'] as const;
export type OverviewPeriod = (typeof OVERVIEW_PERIODS)[number];

export interface OverviewTotals {
  revenue: number;
  orders: number;
  averageOrder: number | null;
  units: number;
  cancelled: number;
  returned: number;
}

export interface OverviewPoint {
  /** Start of the hour or day. */
  at: string;
  /** Null for time still to come. */
  revenue: number | null;
  orders: number | null;
  /** The same hour or day one period earlier; null when that period isn't complete. */
  previousRevenue: number | null;
}

/** `orders`: from the shop's orders. `counts`: only the platform's own counts. `none`: nothing is read. */
export type OverviewSource = 'orders' | 'counts' | 'none';

export interface OverviewShop {
  shopId: string;
  source: OverviewSource;
  revenue: number | null;
  /** One period earlier; null when this shop's orders of that time are not all known. */
  previousRevenue: number | null;
  orders: number | null;
  /** Cancelled plus returned. */
  lost: number | null;
  /** Now, whatever the period. */
  toShip: number | null;
  visitors: number | null;
  needsReply: number;
  /** Set when orders before this moment are missing from the period. */
  completeFrom: string | null;
  /** Set when reading its orders has stopped: the last time it worked. */
  staleSince: string | null;
  /** The period hour by hour or day by day, in step with `series`. */
  activity: OverviewActivity[];
}

/** Null where ShopDesk doesn't read it, and for time still to come. */
export interface OverviewActivity {
  orders: number | null;
  /** Messages from buyers. */
  messages: number | null;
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

export const PRODUCT_RANKINGS = ['units', 'revenue', 'returned'] as const;
export type ProductRanking = (typeof PRODUCT_RANKINGS)[number];

export interface OverviewReport {
  period: OverviewPeriod;
  from: string;
  to: string;
  generatedAt: string;
  totals: OverviewTotals;
  /** Null when ShopDesk doesn't hold every order of the earlier period. */
  previous: OverviewTotals | null;
  series: { unit: 'hour' | 'day'; points: OverviewPoint[] };
  shops: OverviewShop[];
  /** Open work now, whatever the period. */
  todo: {
    needsReply: number;
    waitingOwner: number;
    toShip: number;
    /** Of those, orders ShopDesk can only count: they are handled on the shop's own page. */
    toShipOnPlatform: number;
    cancelRequested: number;
    /** Under way, with nothing for the owner to do. `…OnPlatform` as above. */
    unpaid: number;
    unpaidOnPlatform: number;
    shipping: number;
    shippingOnPlatform: number;
  };
  /** The first few products by each measure; `revenueUnknown` counts the sold ones with no known revenue. */
  topProducts: Record<ProductRanking, ProductSales[]> & { revenueUnknown: number };
  stock: {
    /** Variants of recently sold products that are out or nearly out, emptiest first. */
    low: { shopId: string; product: string; variant: string; stock: number }[];
    lowTotal: number;
    /** Every variant ShopDesk knows of; 0 when no shop's products are read. */
    variants: number;
    /** Every variant with no stock, sold recently or not. */
    outOfStock: number;
  };
}

interface ShopRow {
  id: string;
  platform: Platform;
  source: ShopSource;
  sapo_page_id: string | null;
  shopmanager_id: string | null;
}

interface OrderRow {
  shopId: string;
  status: OrderStatus;
  total: number;
  items: OrderItem[];
  at: number;
}

interface ShopTodayRow {
  shop_id: string;
  orders: number | null;
  visitors: number | null;
  unpaid: number | null;
  to_ship: number | null;
  shipping: number | null;
  updated_at: string;
}

const LOW_STOCK = 5;
const TOP_PRODUCTS = 5;
const LOW_SHOWN = 6;
/** Platforms stop changing an order long before this; an older one still "to ship" is stale data. */
const OPEN_ORDER_DAYS = 60;
const SOLD_RECENTLY_DAYS = 30;

const NOT_SOLD: ReadonlySet<OrderStatus> = new Set(['unpaid', 'cancelled', 'return_refund']);
const isSale = (o: OrderRow) => !NOT_SOLD.has(o.status);
const iso = (t: number) => new Date(t).toISOString();

interface Window {
  from: number;
  /** Exclusive. */
  to: number;
  /** End of the chart, which shows the whole day even while it is running. */
  chartTo: number;
  step: number;
  /** How far back the comparison lies. */
  shift: number;
}

function windowOf(period: OverviewPeriod, now: number): Window {
  const today = vnDayStart(now);
  const end = today + DAY_MS;
  switch (period) {
    case 'today':
      return { from: today, to: now + 1, chartTo: end, step: HOUR_MS, shift: DAY_MS };
    case 'yesterday':
      return { from: today - DAY_MS, to: today, chartTo: today, step: HOUR_MS, shift: DAY_MS };
    case '7d':
      return { from: end - 7 * DAY_MS, to: now + 1, chartTo: end, step: DAY_MS, shift: 7 * DAY_MS };
    case '30d':
      return { from: end - 30 * DAY_MS, to: now + 1, chartTo: end, step: DAY_MS, shift: 30 * DAY_MS };
  }
}

function totalsOf(rows: OrderRow[]): OverviewTotals {
  const sales = rows.filter(isSale);
  const revenue = sales.reduce((s, o) => s + o.total, 0);
  return {
    revenue,
    orders: sales.length,
    averageOrder: sales.length ? Math.round(revenue / sales.length) : null,
    units: sales.reduce((s, o) => s + o.items.reduce((u, i) => u + i.quantity, 0), 0),
    cancelled: rows.filter((o) => o.status === 'cancelled').length,
    returned: rows.filter((o) => o.status === 'return_refund').length,
  };
}

/** A line's revenue. Some sources give no line prices; with a single line the order total is that line. */
function lineRevenue(o: OrderRow, i: OrderItem): number | null {
  if (i.price > 0) return i.price * i.quantity;
  return o.items.length === 1 ? o.total : null;
}

function topProducts(rows: OrderRow[]): OverviewReport['topProducts'] {
  const by = new Map<string, Omit<ProductSales, 'shopIds'> & { shopIds: Set<string> }>();
  for (const o of rows) {
    const returned = o.status === 'return_refund';
    if (!returned && !isSale(o)) continue;
    for (const i of o.items) {
      if (i.unnamed) continue;
      const key = normalizeVi(i.name);
      const cur = by.get(key) ?? { name: i.name, units: 0, revenue: 0, returned: 0, shopIds: new Set<string>() };
      by.set(key, cur);
      cur.shopIds.add(o.shopId);
      if (returned) {
        cur.returned += i.quantity;
        continue;
      }
      const r = lineRevenue(o, i);
      cur.units += i.quantity;
      cur.revenue = cur.revenue === null || r === null ? null : cur.revenue + r;
    }
  }
  const all = [...by.values()].map((p): ProductSales => ({ ...p, shopIds: [...p.shopIds] }));
  const sold = all.filter((p) => p.units > 0);
  const top = (list: ProductSales[], ...keys: ((p: ProductSales) => number)[]) =>
    list
      .toSorted((x, y) => keys.map((k) => k(y) - k(x)).find((d) => d !== 0) ?? x.name.localeCompare(y.name, 'vi'))
      .slice(0, TOP_PRODUCTS);
  const units = (p: ProductSales) => p.units;
  const revenue = (p: ProductSales) => p.revenue ?? -1;
  return {
    units: top(sold, units, revenue),
    revenue: top(sold, revenue, units),
    returned: top(all.filter((p) => p.returned > 0), (p) => p.returned, units),
    revenueUnknown: sold.filter((p) => p.revenue === null).length,
  };
}

/** Tổng quan: figures over every shop, from what ShopDesk has stored (spec §6.8). Read-only. */
export class Overview {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  report(period: OverviewPeriod): OverviewReport {
    const now = this.now().getTime();
    const w = windowOf(period, now);
    const everyShop = this.db.prepare('SELECT id, platform, source, sapo_page_id, shopmanager_id FROM shops WHERE deleted_at IS NULL ORDER BY created_at, rowid').all() as ShopRow[];
    // A test shop's made-up sales must never sit among real ones.
    const real = everyShop.filter((s) => s.platform !== 'fake');
    const shown = real.length > 0 ? real : everyShop;
    const shopIds = shown.map((s) => s.id);
    const showing = new Set(shopIds);
    const reads = this.db.prepare('SELECT shop_id, complete_from, synced_at FROM order_sync').all() as { shop_id: string; complete_from: string; synced_at: string }[];
    const complete = new Map(reads.map((r) => [r.shop_id, r.complete_from]));
    const syncedAt = new Map(reads.map((r) => [r.shop_id, r.synced_at]));

    const earliest = Math.min(w.from - w.shift, now - OPEN_ORDER_DAYS * DAY_MS);
    // A shop is only counted once a sync recorded what its orders cover.
    const stored = this.ordersSince(earliest).filter((o) => complete.has(o.shopId));
    const all = stored.filter((o) => showing.has(o.shopId));
    const between = (from: number, to: number) => all.filter((o) => o.at >= from && o.at < to);
    const current = between(w.from, w.to);
    const comparable = shopIds.some((id) => complete.has(id)) && shopIds.every((id) => !complete.has(id) || complete.get(id)! <= iso(w.from - w.shift));
    // To-dos count what the page they open lists, test orders included.
    const open = stored.filter((o) => o.at >= now - OPEN_ORDER_DAYS * DAY_MS && o.at <= now);

    const earlier = between(w.from - w.shift, w.to - w.shift);
    const today = this.shopToday();
    const shops = this.shops(shown, { period, w, now, current, earlier, open, complete, syncedAt, today });
    const counted = shops.filter((s) => s.source === 'counts').map((s) => today.get(s.shopId)!);
    const onPlatform = (key: 'to_ship' | 'unpaid' | 'shipping') => counted.reduce((sum, c) => sum + (c[key] ?? 0), 0);
    const inState = (status: OrderStatus) => open.filter((o) => o.status === status).length;
    return {
      period,
      from: iso(w.from),
      to: iso(w.to),
      generatedAt: iso(now),
      totals: totalsOf(current),
      previous: comparable ? totalsOf(earlier) : null,
      series: { unit: w.step === HOUR_MS ? 'hour' : 'day', points: this.points(all, w, now, comparable) },
      shops,
      todo: {
        needsReply: this.needsReply(),
        waitingOwner: this.waitingOwner(),
        toShip: inState('to_ship') + onPlatform('to_ship'),
        toShipOnPlatform: onPlatform('to_ship'),
        cancelRequested: inState('cancel_requested'),
        unpaid: inState('unpaid') + onPlatform('unpaid'),
        unpaidOnPlatform: onPlatform('unpaid'),
        shipping: inState('shipping') + onPlatform('shipping'),
        shippingOnPlatform: onPlatform('shipping'),
      },
      topProducts: topProducts(current),
      stock: this.stock(between(now - SOLD_RECENTLY_DAYS * DAY_MS, now + 1), showing),
    };
  }

  private ordersSince(from: number): OrderRow[] {
    const rows = this.db
      .prepare('SELECT o.shop_id, o.status, o.total, o.items_json, o.created_at FROM orders o JOIN shops s ON s.id = o.shop_id AND s.deleted_at IS NULL WHERE o.created_at >= ? ORDER BY o.created_at')
      .all(iso(from)) as { shop_id: string; status: OrderStatus; total: number | null; items_json: string | null; created_at: string }[];
    return rows.map((r) => ({ shopId: r.shop_id, status: r.status, total: r.total ?? 0, items: r.items_json ? (JSON.parse(r.items_json) as OrderItem[]) : [], at: Date.parse(r.created_at) }));
  }

  private points(all: OrderRow[], w: Window, now: number, comparable: boolean): OverviewPoint[] {
    const n = Math.round((w.chartTo - w.from) / w.step);
    const sums = (from: number) => {
      const out = Array.from({ length: n }, () => ({ revenue: 0, orders: 0 }));
      for (const o of all) {
        const slot = out[Math.floor((o.at - from) / w.step)];
        if (!slot || !isSale(o)) continue;
        slot.revenue += o.total;
        slot.orders += 1;
      }
      return out;
    };
    const cur = sums(w.from);
    const prev = sums(w.from - w.shift);
    return cur.map((c, i) => {
      const at = w.from + i * w.step;
      const future = at > now;
      return { at: iso(at), revenue: future ? null : c.revenue, orders: future ? null : c.orders, previousRevenue: comparable ? prev[i]!.revenue : null };
    });
  }

  private activity(shop: ShopRow, orders: OrderRow[] | null, w: Window, now: number): OverviewActivity[] {
    const n = Math.round((w.chartTo - w.from) / w.step);
    const reads = hasDataConnector({ platform: shop.platform, source: shop.source, sapoPageId: shop.sapo_page_id, shopManagerId: shop.shopmanager_id });
    const slot = (at: number) => Math.floor((at - w.from) / w.step);
    const out = Array.from({ length: n }, (_, i): OverviewActivity => {
      const future = w.from + i * w.step > now;
      return { orders: orders && !future ? 0 : null, messages: reads && !future ? 0 : null };
    });
    const add = (at: number, key: keyof OverviewActivity) => {
      const p = out[slot(at)];
      if (p && p[key] !== null) p[key] += 1;
    };
    for (const o of orders ?? []) if (isSale(o)) add(o.at, 'orders');
    const sent = this.db.prepare("SELECT sent_at FROM messages WHERE shop_id = ? AND sender = 'buyer' AND sent_at >= ? AND sent_at < ?").all(shop.id, iso(w.from), iso(w.to)) as { sent_at: string }[];
    for (const m of sent) add(Date.parse(m.sent_at), 'messages');
    return out;
  }

  /** Each platform's own latest counts. */
  private shopToday(): Map<string, ShopTodayRow> {
    return new Map((this.db.prepare('SELECT * FROM shop_today').all() as ShopTodayRow[]).map((r) => [r.shop_id, r]));
  }

  private shops(
    shops: ShopRow[],
    x: { period: OverviewPeriod; w: Window; now: number; current: OrderRow[]; earlier: OrderRow[]; open: OrderRow[]; complete: Map<string, string>; syncedAt: Map<string, string>; today: Map<string, ShopTodayRow> },
  ): OverviewShop[] {
    const waiting = new Map(
      (this.db.prepare('SELECT shop_id, COUNT(*) AS n FROM conversations WHERE needs_reply = 1 GROUP BY shop_id').all() as { shop_id: string; n: number }[]).map((r) => [r.shop_id, r.n]),
    );
    return shops.map((shop): OverviewShop => {
      const shopId = shop.id;
      const needsReply = waiting.get(shopId) ?? 0;
      const counts = x.today.get(shopId);
      const isToday = x.period === 'today' && counts !== undefined && counts.updated_at >= iso(x.w.from);
      const visitors = isToday ? counts.visitors : null;
      const from = x.complete.get(shopId);
      if (from !== undefined) {
        const mine = x.current.filter((o) => o.shopId === shopId);
        const t = totalsOf(mine);
        return {
          shopId,
          source: 'orders',
          revenue: t.revenue,
          previousRevenue: from <= iso(x.w.from - x.w.shift) ? totalsOf(x.earlier.filter((o) => o.shopId === shopId)).revenue : null,
          orders: t.orders,
          lost: t.cancelled + t.returned,
          toShip: x.open.filter((o) => o.shopId === shopId && o.status === 'to_ship').length,
          visitors,
          needsReply,
          completeFrom: from > iso(x.w.from) ? from : null,
          staleSince: x.now - Date.parse(x.syncedAt.get(shopId)!) > ORDERS_STALE_MS ? x.syncedAt.get(shopId)! : null,
          activity: this.activity(shop, mine, x.w, x.now),
        };
      }
      return { shopId, source: counts ? 'counts' : 'none', revenue: null, previousRevenue: null, orders: isToday ? counts.orders : null, lost: null, toShip: counts?.to_ship ?? null, visitors, needsReply, completeFrom: null, staleSince: null, activity: this.activity(shop, null, x.w, x.now) };
    });
  }

  private needsReply(): number {
    const sql = 'SELECT COUNT(*) AS n FROM conversations c JOIN shops s ON s.id = c.shop_id AND s.deleted_at IS NULL WHERE c.needs_reply = 1';
    return (this.db.prepare(sql).get() as { n: number }).n;
  }

  private waitingOwner(): number {
    const sql = `SELECT COUNT(*) AS n FROM escalations e JOIN conversations c ON c.id = e.conversation_id
      JOIN shops s ON s.id = c.shop_id AND s.deleted_at IS NULL WHERE e.status = 'pending'`;
    return (this.db.prepare(sql).get() as { n: number }).n;
  }

  private stock(sold: OrderRow[], showing: ReadonlySet<string>): OverviewReport['stock'] {
    const names = new Map<string, Set<string>>();
    for (const o of sold.filter(isSale)) {
      const set = names.get(o.shopId) ?? new Set<string>();
      for (const i of o.items) if (!i.unnamed) set.add(normalizeVi(i.name));
      names.set(o.shopId, set);
    }
    // Some sources put the variant in the item name ("Chảo vân đá (24cm)"), so the product's name may be only its start.
    const soldRecently = (shopId: string, product: string) => [...(names.get(shopId) ?? [])].some((n) => n === product || n.startsWith(`${product} `));
    const rows = (this.db
      .prepare('SELECT p.shop_id, p.name, p.variants_json FROM products p JOIN shops s ON s.id = p.shop_id AND s.deleted_at IS NULL')
      .all() as { shop_id: string; name: string; variants_json: string | null }[]).filter((p) => showing.has(p.shop_id));
    const low: OverviewReport['stock']['low'] = [];
    let outOfStock = 0;
    let known = 0;
    for (const p of rows) {
      const variants = p.variants_json ? (JSON.parse(p.variants_json) as ProductVariant[]) : [];
      known += variants.length;
      const short = variants.filter((v) => v.stock <= LOW_STOCK);
      outOfStock += short.filter((v) => v.stock <= 0).length;
      if (short.length === 0 || !soldRecently(p.shop_id, normalizeVi(p.name))) continue;
      low.push(...short.map((v) => ({ shopId: p.shop_id, product: p.name, variant: v.name === p.name ? '' : v.name, stock: Math.max(0, v.stock) })));
    }
    low.sort((x, y) => x.stock - y.stock || x.product.localeCompare(y.product, 'vi'));
    return { low: low.slice(0, LOW_SHOWN), lowTotal: low.length, variants: known, outOfStock };
  }
}
