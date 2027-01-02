import { z } from 'zod';
import type { OrderItem, OrderStatus, ProductVariant } from '../../connectors/types';
import { ORDERS_STALE_MS } from './shop-sync-store';
import { hasDataConnector, PLATFORMS, type Platform, type ShopSource } from '../domain';
import { isSold, SALES } from '../orders/sold';
import { normalizeVi } from '../policy/normalize';
import type { Database } from '../store/db';
import { BUCKETS, PeriodSpecSchema, periodWindow, type Bucket, type PeriodSpec, type PeriodWindow } from './period';
import { TOP_PRODUCTS, topProducts, type OrderRow, type TopProducts } from './product-ranks';
import { UNKNOWN_SOURCES, type AttentionCounts, type FigureScope, type FinanceFigures, type OverviewSources, type RatingFigures, type ReplyFigures } from './sources';
import { DAY_MS } from './vn-time';

/** What Tổng quan shows. Without `platform` and `shopId`: every shop. */
export interface OverviewQuery {
  period: PeriodSpec;
  /** The board's columns; the usual ones when left out or unsuitable. */
  bucket?: Bucket;
  platform?: Platform;
  shopId?: string;
}
export const OverviewQuerySchema: z.ZodType<OverviewQuery> = z.object({
  period: PeriodSpecSchema,
  bucket: z.enum(BUCKETS).optional(),
  platform: z.enum(PLATFORMS).optional(),
  shopId: z.string().min(1).max(100).optional(),
});

export interface OverviewTotals {
  revenue: number;
  orders: number;
  averageOrder: number | null;
  units: number;
  cancelled: number;
  returned: number;
}

export interface OverviewPoint {
  /** Start of the hour, day, week or month. */
  at: string;
  /** Its end, exclusive. */
  until: string;
  /** Null for time still to come, and for columns before any shop's orders are known. */
  revenue: number | null;
  orders: number | null;
  /** The same column one period earlier; null when that period isn't complete or had no such column. */
  previousRevenue: number | null;
  /** Every figure of this column, and of the same one a period earlier; null when `revenue` and `previousRevenue` are. */
  totals: OverviewTotals | null;
  before: OverviewTotals | null;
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
  /** Set when reading stopped at this moment, before the period's end: later orders are missing. */
  readUntil: string | null;
  /** Set when reading its orders has stopped: the last time it worked. */
  staleSince: string | null;
  /** The period column by column, in step with `series`. */
  activity: OverviewActivity[];
}

/** Null where ShopDesk doesn't read it, and for time still to come. */
export interface OverviewActivity {
  orders: number | null;
  /** Messages from buyers. */
  messages: number | null;
}

/** The same figures for the headline, a platform or a shop, so they always add up. */
export interface OverviewFigures {
  /** Null when none of its shops' orders are read. */
  totals: OverviewTotals | null;
  /** Null when ShopDesk doesn't hold every order of the earlier period. */
  previous: OverviewTotals | null;
  /** Set when orders before this moment are missing from the period. */
  completeFrom: string | null;
  /** Set when reading stopped at this moment, before the period's end: later orders are missing. */
  readUntil: string | null;
  /** Null when none of its shops' orders are read. */
  finance: FinanceFigures | null;
  replies: ReplyFigures | null;
  ratings: RatingFigures | null;
}
export interface PlatformFigures extends OverviewFigures {
  platform: Platform;
  shopIds: string[];
  /** Of those, the shops whose orders aren't read: the figures leave them out. */
  unread: string[];
}
export interface ShopFigures extends OverviewFigures {
  shopId: string;
}

/** Open work now, whatever the period and the filter. */
export interface OverviewTodo extends AttentionCounts {
  needsReply: number;
  waitingOwner: number;
  toShip: number;
  /** Orders the platform waits for the shop to accept. */
  toConfirm: number;
  /** Of those, orders ShopDesk can only count: they are handled on the shop's own page. */
  toShipOnPlatform: number;
  /** The shop with most of those. */
  toShipAt: string | null;
  cancelRequested: number;
  /** Under way, with nothing for the owner to do. `…OnPlatform` as above. */
  unpaid: number;
  unpaidOnPlatform: number;
  shipping: number;
  shippingOnPlatform: number;
}

export interface OverviewReport {
  period: PeriodSpec;
  from: string;
  to: string;
  /** What it is compared with. */
  previousFrom: string;
  previousTo: string;
  generatedAt: string;
  totals: OverviewTotals;
  /** Null when ShopDesk doesn't hold every order of the earlier period. */
  previous: OverviewTotals | null;
  /** Set when orders before this moment are missing from the period. */
  completeFrom: string | null;
  /** Set when reading stopped at this moment, before the period's end: later orders are missing. */
  readUntil: string | null;
  /** Set when in-store sales are only known from this moment on, so the earlier period has fewer or none of them. */
  storeSince: string | null;
  finance: FinanceFigures | null;
  previousFinance: FinanceFigures | null;
  service: { replies: ReplyFigures | null; ratings: RatingFigures | null };
  /** `buckets`: the columns the owner can choose between. */
  series: { unit: Bucket; buckets: Bucket[]; points: OverviewPoint[] };
  shops: OverviewShop[];
  compare: { platforms: PlatformFigures[]; shops: ShopFigures[] };
  todo: OverviewTodo;
  topProducts: TopProducts;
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
const LOW_SHOWN = 6;
/** Platforms stop changing an order long before this; an older one still "to ship" is stale data. */
const OPEN_ORDER_DAYS = 60;
const SOLD_RECENTLY_DAYS = 30;

/** Below this part of the period, its costs would be set against too few of its orders for profit to mean anything. */
const PROFIT_NEEDS_PERIOD = 0.8;
const NO_SALES: OverviewTotals = { revenue: 0, orders: 0, averageOrder: null, units: 0, cancelled: 0, returned: 0 };

const iso = (t: number) => new Date(t).toISOString();

/** The column a moment falls in; -1 outside all of them. */
function columnOf(edges: readonly number[], at: number): number {
  if (at < edges[0]! || at >= edges.at(-1)!) return -1;
  let lo = 0;
  let hi = edges.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (edges[mid]! <= at) lo = mid;
    else hi = mid;
  }
  return lo;
}

function totalsOf(rows: OrderRow[]): OverviewTotals {
  const sales = rows.filter(isSold);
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

/** What one report works with. */
interface Reading {
  query: OverviewQuery;
  w: PeriodWindow;
  now: number;
  /** From when each shop's orders are complete. A shop that is missing isn't read. */
  complete: Map<string, string>;
  syncedAt: Map<string, string>;
  today: Map<string, ShopTodayRow>;
  /** Orders of the shops in scope. */
  current: OrderRow[];
  earlier: OrderRow[];
}

/** Orders placed from then until then are known. */
interface Known {
  from: number;
  until: number;
}

/** Tổng quan: figures over every shop, one platform or one shop, from what ShopDesk has stored (overview-money design). Read-only. */
export class Overview {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
    private readonly sources: OverviewSources = UNKNOWN_SOURCES,
  ) {}

  report(query: OverviewQuery): OverviewReport {
    const now = this.now().getTime();
    const w = periodWindow(query.period, now, query.bucket);
    const everyShop = this.db.prepare('SELECT id, platform, source, sapo_page_id, shopmanager_id FROM shops WHERE deleted_at IS NULL ORDER BY created_at, rowid').all() as ShopRow[];
    // A test shop's made-up sales must never sit among real ones.
    const real = everyShop.filter((s) => s.platform !== 'fake');
    const shown = real.length > 0 ? real : everyShop;
    const scope = shown.filter((s) => (!query.platform || s.platform === query.platform) && (!query.shopId || s.id === query.shopId));
    const showing = new Set(scope.map((s) => s.id));
    const reads = this.db.prepare('SELECT shop_id, complete_from, synced_at FROM order_sync').all() as { shop_id: string; complete_from: string; synced_at: string }[];
    const complete = new Map(reads.map((r) => [r.shop_id, r.complete_from]));
    // The store's sales are typed in here: there is nothing to catch up on.
    const stores = new Set(everyShop.filter((s) => s.platform === 'store').map((s) => s.id));
    const syncedAt = new Map(reads.map((r) => [r.shop_id, stores.has(r.shop_id) ? iso(now) : r.synced_at]));

    const openSince = now - OPEN_ORDER_DAYS * DAY_MS;
    // A shop is only counted once a sync recorded what its orders cover.
    const stored = this.ordersSince(Math.min(w.previousFrom, openSince)).filter((o) => complete.has(o.shopId));
    const all = stored.filter((o) => showing.has(o.shopId));
    const between = (from: number, to: number) => all.filter((o) => o.at >= from && o.at < to);
    // To-dos count what the page they open lists, test orders included.
    const open = stored.filter((o) => o.at >= openSince && o.at <= now);

    const r: Reading = { query, w, now, complete, syncedAt, today: this.shopToday(), current: between(w.from, w.to), earlier: between(w.previousFrom, w.previousTo) };
    const everything = !query.platform && !query.shopId;
    const f = this.figures(r, scope, everything);
    const counted = this.countedScope(r, scope, everything);
    return {
      period: query.period,
      from: iso(w.from),
      to: iso(w.to),
      previousFrom: iso(w.previousFrom),
      previousTo: iso(w.previousTo),
      generatedAt: iso(now),
      totals: f.totals ?? NO_SALES,
      previous: f.previous,
      completeFrom: f.completeFrom,
      readUntil: f.readUntil,
      storeSince: f.previous && (scope.filter((s) => s.platform === 'store').map((s) => complete.get(s.id)!).find((from) => from > iso(w.previousFrom)) ?? null),
      finance: f.finance,
      previousFinance: f.previous && this.sources.finance.figures({ ...counted, from: w.previousFrom, to: w.previousTo }),
      service: { replies: f.replies, ratings: f.ratings },
      series: { unit: w.bucket, buckets: w.buckets, points: this.points(all, w, now, f.previous !== null, this.known(r, counted.shopIds)) },
      shops: this.shops(r, scope, open),
      compare: this.compare(r, scope),
      todo: this.todo(r, shown, open),
      topProducts: topProducts(r.current, f.previous ? r.earlier : null, f.totals ? this.sources.finance.products(counted, TOP_PRODUCTS) : { top: [], unknown: 0 }),
      stock: this.stock(between(now - SOLD_RECENTLY_DAYS * DAY_MS, now + 1), showing),
    };
  }

  /** Money is asked only for shops whose orders are read, so it covers the same sales as the rest of the page. */
  private countedScope(r: Reading, shops: readonly ShopRow[], everything: boolean): FigureScope {
    return { from: r.w.from, to: r.w.to, shopIds: shops.filter((s) => r.complete.has(s.id)).map((s) => s.id), everything };
  }

  /** When reading a shop's orders stopped, if that is before the period's end: it has later sales nobody knows of. */
  private readUntil(r: Reading, shopId: string): string | null {
    const at = r.syncedAt.get(shopId);
    return at !== undefined && Date.parse(at) < Math.min(r.w.to, r.now - ORDERS_STALE_MS) ? at : null;
  }

  /** The stretch in which at least one of these shops was read. */
  private known(r: Reading, shopIds: readonly string[]): Known {
    const until = shopIds.map((id) => this.readUntil(r, id));
    return { from: Math.min(...shopIds.map((id) => Date.parse(r.complete.get(id)!)), r.now), until: until.length === 0 || until.includes(null) ? Infinity : Math.max(...until.map((u) => Date.parse(u!))) };
  }

  private figures(r: Reading, shops: readonly ShopRow[], everything: boolean): OverviewFigures {
    const { w } = r;
    const online = shops.filter((s) => s.platform !== 'store');
    const service: FigureScope = { from: w.from, to: w.to, shopIds: online.map((s) => s.id), everything };
    const spoken = { replies: this.sources.service.replies(service), ratings: this.sources.service.ratings(service) };
    const scope = this.countedScope(r, shops, everything);
    if (scope.shopIds.length === 0) return { totals: null, previous: null, completeFrom: null, readUntil: null, finance: null, ...spoken };
    const mine = new Set(scope.shopIds);
    const of = (rows: OrderRow[]) => totalsOf(rows.filter((o) => mine.has(o.shopId)));
    // The shop known for the shortest time decides. The store only does on its own: its first sale here
    // must not hide the comparison and the profit of every other shop for weeks (`storeSince` says it instead).
    const deciding = online.filter((s) => mine.has(s.id));
    const from = (deciding.length > 0 ? deciding.map((s) => s.id) : scope.shopIds).map((id) => r.complete.get(id)!).reduce((a, b) => (b > a ? b : a));
    const completeFrom = from > iso(w.from) ? from : null;
    // Less than a period's sales beside a whole earlier one would always look like a fall.
    const readUntil = scope.shopIds.flatMap((id) => this.readUntil(r, id) ?? []).toSorted()[0] ?? null;
    const finance = this.sources.finance.figures(scope);
    const known = (readUntil === null ? w.to : Date.parse(readUntil)) - (completeFrom === null ? w.from : Date.parse(completeFrom));
    const tooLittle = known / (w.to - w.from) < PROFIT_NEEDS_PERIOD;
    return {
      totals: of(r.current),
      previous: from <= iso(w.previousFrom) && readUntil === null ? of(r.earlier) : null,
      completeFrom,
      readUntil,
      finance: tooLittle ? { ...finance, gross: null, net: null } : finance,
      ...spoken,
    };
  }

  private compare(r: Reading, shops: readonly ShopRow[]): OverviewReport['compare'] {
    const platforms = PLATFORMS.map((platform) => ({ platform, mine: shops.filter((s) => s.platform === platform) })).filter((p) => p.mine.length > 0);
    return {
      platforms: platforms.map(({ platform, mine }) => ({
        platform,
        shopIds: mine.map((s) => s.id),
        unread: mine.filter((s) => !r.complete.has(s.id)).map((s) => s.id),
        ...this.figures(r, mine, false),
      })),
      shops: shops.map((s) => ({ shopId: s.id, ...this.figures(r, [s], false) })),
    };
  }

  private todo(r: Reading, shown: readonly ShopRow[], open: readonly OrderRow[]): OverviewTodo {
    const counted = shown.filter((s) => !r.complete.has(s.id)).flatMap((s) => r.today.get(s.id) ?? []);
    const onPlatform = (key: 'to_ship' | 'unpaid' | 'shipping') => counted.reduce((sum, c) => sum + (c[key] ?? 0), 0);
    const inState = (status: OrderStatus) => open.filter((o) => o.status === status).length;
    const [most] = counted.filter((c) => (c.to_ship ?? 0) > 0).toSorted((a, b) => b.to_ship! - a.to_ship!);
    return {
      needsReply: this.needsReply(),
      waitingOwner: this.waitingOwner(),
      toShip: inState('to_ship') + onPlatform('to_ship'),
      toShipOnPlatform: onPlatform('to_ship'),
      toShipAt: most?.shop_id ?? null,
      toConfirm: inState('to_confirm'),
      cancelRequested: inState('cancel_requested'),
      unpaid: inState('unpaid') + onPlatform('unpaid'),
      unpaidOnPlatform: onPlatform('unpaid'),
      shipping: inState('shipping') + onPlatform('shipping'),
      shippingOnPlatform: onPlatform('shipping'),
      unusualOrders: this.sources.unusualOrders(),
      waitingTooLong: this.sources.waitingTooLong(),
      badlyRatedProducts: this.sources.badlyRatedProducts(),
      business: this.sources.business(),
      alerts: this.sources.alerts(),
    };
  }

  private ordersSince(from: number): OrderRow[] {
    const rows = this.db
      .prepare(`SELECT o.shop_id, o.status, ${SALES} AS total, o.items_json, o.created_at FROM orders o JOIN shops s ON s.id = o.shop_id AND s.deleted_at IS NULL WHERE o.created_at >= ? ORDER BY o.created_at`)
      .all(iso(from)) as { shop_id: string; status: OrderStatus; total: number | null; items_json: string | null; created_at: string }[];
    return rows.map((r) => ({ shopId: r.shop_id, status: r.status, total: r.total ?? 0, items: r.items_json ? (JSON.parse(r.items_json) as OrderItem[]) : [], at: Date.parse(r.created_at) }));
  }

  private points(all: OrderRow[], w: PeriodWindow, now: number, comparable: boolean, known: Known): OverviewPoint[] {
    const sums = (edges: number[]) => {
      const out = Array.from({ length: edges.length - 1 }, (): OrderRow[] => []);
      for (const o of all) out[columnOf(edges, o.at)]?.push(o);
      return out.map(totalsOf);
    };
    const prev = sums(w.previousEdges);
    return sums(w.edges).map((c, i) => {
      const at = w.edges[i]!;
      // Nothing found in a column nobody's orders reach is not a column without sales.
      const unknown = at > now || (c.orders === 0 && (w.edges[i + 1]! <= known.from || at >= known.until));
      const totals = unknown ? null : c;
      const before = comparable && w.previousEdges[i + 1]! > w.previousEdges[i]! ? prev[i]! : null;
      return { at: iso(at), until: iso(w.edges[i + 1]!), revenue: totals && totals.revenue, orders: totals && totals.orders, previousRevenue: before && before.revenue, totals, before };
    });
  }

  private activity(shop: ShopRow, orders: OrderRow[] | null, w: PeriodWindow, now: number, known: Known = { from: 0, until: Infinity }): OverviewActivity[] {
    const reads = hasDataConnector({ platform: shop.platform, source: shop.source, sapoPageId: shop.sapo_page_id, shopManagerId: shop.shopmanager_id });
    const out = w.edges.slice(0, -1).map((at): OverviewActivity => {
      const future = at > now;
      return { orders: orders && !future ? 0 : null, messages: reads && !future ? 0 : null };
    });
    const add = (at: number, key: keyof OverviewActivity) => {
      const p = out[columnOf(w.edges, at)];
      if (p && p[key] !== null) p[key] += 1;
    };
    for (const o of orders ?? []) if (isSold(o)) add(o.at, 'orders');
    const sent = this.db.prepare("SELECT sent_at FROM messages WHERE shop_id = ? AND sender = 'buyer' AND sent_at >= ? AND sent_at < ?").all(shop.id, iso(w.from), iso(w.to)) as { sent_at: string }[];
    for (const m of sent) add(Date.parse(m.sent_at), 'messages');
    // As in `points`: before and after its orders are known, none found is not none placed.
    out.forEach((p, i) => {
      if (p.orders === 0 && (w.edges[i + 1]! <= known.from || w.edges[i]! >= known.until)) p.orders = null;
    });
    return out;
  }

  /** Each platform's own latest counts. */
  private shopToday(): Map<string, ShopTodayRow> {
    return new Map((this.db.prepare('SELECT * FROM shop_today').all() as ShopTodayRow[]).map((r) => [r.shop_id, r]));
  }

  private shops(x: Reading, shops: readonly ShopRow[], open: readonly OrderRow[]): OverviewShop[] {
    const waiting = new Map(
      (this.db.prepare('SELECT shop_id, COUNT(*) AS n FROM conversations WHERE needs_reply = 1 GROUP BY shop_id').all() as { shop_id: string; n: number }[]).map((r) => [r.shop_id, r.n]),
    );
    return shops.map((shop): OverviewShop => {
      const shopId = shop.id;
      const needsReply = waiting.get(shopId) ?? 0;
      const counts = x.today.get(shopId);
      const isToday = x.query.period.kind === 'today' && counts !== undefined && counts.updated_at >= iso(x.w.from);
      const visitors = isToday ? counts.visitors : null;
      const from = x.complete.get(shopId);
      if (from !== undefined) {
        const mine = x.current.filter((o) => o.shopId === shopId);
        const t = totalsOf(mine);
        const readUntil = this.readUntil(x, shopId);
        return {
          shopId,
          source: 'orders',
          revenue: t.revenue,
          previousRevenue: from <= iso(x.w.previousFrom) && readUntil === null ? totalsOf(x.earlier.filter((o) => o.shopId === shopId)).revenue : null,
          orders: t.orders,
          lost: t.cancelled + t.returned,
          toShip: open.filter((o) => o.shopId === shopId && o.status === 'to_ship').length,
          visitors,
          needsReply,
          completeFrom: from > iso(x.w.from) ? from : null,
          readUntil,
          staleSince: x.now - Date.parse(x.syncedAt.get(shopId)!) > ORDERS_STALE_MS ? x.syncedAt.get(shopId)! : null,
          activity: this.activity(shop, mine, x.w, x.now, { from: Date.parse(from), until: readUntil === null ? Infinity : Date.parse(readUntil) }),
        };
      }
      return { shopId, source: counts ? 'counts' : 'none', revenue: null, previousRevenue: null, orders: isToday ? counts.orders : null, lost: null, toShip: counts?.to_ship ?? null, visitors, needsReply, completeFrom: null, readUntil: null, staleSince: null, activity: this.activity(shop, null, x.w, x.now) };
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
    for (const o of sold.filter(isSold)) {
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
