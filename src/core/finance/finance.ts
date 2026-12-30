import type { OrderItem, OrderStatus } from '../../connectors/types';
import type { Platform } from '../domain';
import { isSold, productKey, SALES, salesPerLine, split } from '../orders/sold';
import { vnDate, type VnDate } from '../stats/period';
import type { FigureScope, FinanceFigures, FinanceGap, FinanceSource, ProductProfit } from '../stats/sources';
import { DAY_MS, HOUR_MS } from '../stats/vn-time';
import { GoodsStore } from '../stock/goods-store';
import { LinksStore } from '../stock/links-store';
import { Matcher } from '../stock/matcher';
import type { Database } from '../store/db';
import { CostBook, type KnownProduct } from './cost-book';
import { CostPricesStore } from './cost-prices-store';
import { daysOf, shareOfCost } from './cost-share';
import { CostsStore, type StoredCost } from './costs-store';
import { GoodsBack } from './goods-back';
import { SettlementsStore } from './settlements-store';
import { FEE_PARTS, type FeePart, type OrderFees } from './types';

/** Profit is shown when the orders it is worked out from make up at least this much of sales (design §4). */
const MIN_COVERED = 0.8;
/** Fees are estimated from at least this many settled orders of the same shop… */
export const ESTIMATE_ORDERS = 20;
/** …settled in as many days. */
const ESTIMATE_DAYS = 90;
/** Shops × periods kept in memory until something is written. */
const MAX_REMEMBERED = 60;

/** Sales over the counter pay no platform: their fees are known, and 0. In-store sales (#37) switch on here. */
export const hasPlatformFees = (platform: string): boolean => platform !== 'store';

export type FeeParts = Partial<Record<FeePart, number>>;

export interface SoldOrder {
  id: string;
  shopId: string;
  platform: string;
  /** In Vietnam. */
  day: VnDate;
  total: number;
  items: OrderItem[];
}
export interface Judged {
  /** Without what came back to be sold again. Null when a line's cost isn't known. */
  goods: number | null;
  /** Per line, all its pieces together, also those that came back. */
  costs: (number | null)[];
  /** Null when the platform hasn't said and there is too little to estimate from. */
  fees: { total: number; parts: FeeParts; estimated: boolean } | null;
}

interface StoredOrderRow extends SoldOrder {
  status: OrderStatus;
}
interface ShopInfo {
  id: string;
  platform: Platform;
  /** Its orders are read, so its sales are known. */
  read: boolean;
}

/** What a period's platform fees are made of, over every order sold, whether or not its cost is known. */
export interface FeeTotals {
  /** Settled orders and their sales; `parts` is theirs alone. */
  orders: number;
  sales: number;
  parts: FeeParts;
  estimated: number;
  ordersEstimated: number;
  ordersUnknown: number;
  /** Kept by the platforms for orders that were cancelled or returned. */
  returned: number;
  /** Given back to buyers on orders that still count as sold. */
  refunds: number;
}

const addParts = (into: FeeParts, parts: FeeParts): void => {
  for (const p of FEE_PARTS) if (parts[p] !== undefined) into[p] = (into[p] ?? 0) + parts[p];
};
/** What the platform paid the order on: said in the file, or what its payments, deductions and refunds add up to. */
const paidOn = (f: OrderFees): number => f.gross ?? f.net + f.total + f.refund;
/** Its deductions are known. A refund or charge that came later says nothing about them while the payment itself is missing. */
const isSettled = (f: OrderFees | undefined, sales: number): f is OrderFees => f !== undefined && Object.keys(f.parts).length > 0 && (sales <= 0 || paidOn(f) > 0);
/**
 * The part of an order's refund that comes off its sales. Some sources give a total without the pieces sent back
 * (Lazada, one row per piece), while the platform pays for all of them first: that part is already left out.
 */
const refundOf = (f: OrderFees | undefined, sales: number): number => (f && f.refund > 0 ? f.refund - Math.min(f.refund, Math.max(0, paidOn(f) - sales)) : 0);

/** What the books hold, read once and again only after something was written. */
class Books {
  readonly shops: Map<string, ShopInfo>;
  readonly cost: CostBook;
  /** One page asks for the same days of the same shops many times: for all, by platform and by shop. */
  readonly orders = new Map<string, StoredOrderRow[]>();
  readonly judged = new WeakMap<object, Judged>();
  private readonly fees = new Map<string, Map<string, OrderFees>>();
  private readonly shares = new Map<string, number | null>();
  private readonly settlements: SettlementsStore;
  private readonly matcher: Matcher;
  private readonly back = new Map<string, GoodsBack>();

  constructor(
    private readonly db: Database,
    private readonly now: number,
  ) {
    const shops = db.prepare('SELECT s.id, s.platform, r.shop_id IS NOT NULL AS read FROM shops s LEFT JOIN order_sync r ON r.shop_id = s.id WHERE s.deleted_at IS NULL').all() as { id: string; platform: Platform; read: number }[];
    this.shops = new Map(shops.map((s) => [s.id, { ...s, read: s.read === 1 }]));
    this.settlements = new SettlementsStore(db);
    this.matcher = new Matcher(new GoodsStore(db).all(), new LinksStore(db).all());
    const products = db.prepare('SELECT p.name, p.variants_json AS variants FROM products p JOIN shops s ON s.id = p.shop_id AND s.deleted_at IS NULL').all() as { name: string; variants: string | null }[];
    this.cost = new CostBook(
      new CostPricesStore(db).all(),
      products.map((p): KnownProduct => ({ name: p.name, variants: p.variants ? (JSON.parse(p.variants) as { name: string }[]).map((v) => v.name) : [] })),
      this.matcher,
    );
  }

  feesOf(shopId: string): Map<string, OrderFees> {
    const known = this.fees.get(shopId) ?? this.settlements.feesByOrder(shopId);
    this.fees.set(shopId, known);
    return known;
  }

  /**
   * Of each line, the pieces that are back to be sold again and so cost nothing. Only once the refund is known: until
   * then the order's sales still count, and without their cost they would look like profit.
   */
  piecesBack(o: SoldOrder): number[] {
    if (!((this.feesOf(o.shopId).get(o.id)?.refund ?? 0) > 0)) return o.items.map(() => 0);
    const back = this.back.get(o.shopId) ?? new GoodsBack(this.db, o.shopId, this.matcher);
    this.back.set(o.shopId, back);
    return back.piecesOf(o.id, o.items);
  }

  /** Given back to the buyer and still in the order's sales. */
  refundOf(o: Pick<SoldOrder, 'id' | 'shopId' | 'total'>): number {
    return refundOf(this.feesOf(o.shopId).get(o.id), o.total);
  }

  /** The part of its sales the platform has lately taken from this shop. Null: too few settled orders to say. */
  usualShare(shopId: string): number | null {
    const known = this.shares.get(shopId);
    if (known !== undefined) return known;
    const rows = this.db
      .prepare(
        `SELECT o.platform_order_id AS id, o.status, ${SALES} AS total FROM orders o
         JOIN (SELECT platform_order_id AS id, MIN(settled_at) AS at FROM settlements WHERE shop_id = ? AND platform_order_id IS NOT NULL GROUP BY platform_order_id) s ON s.id = o.platform_order_id
         WHERE o.shop_id = ? AND s.at >= ? AND ${SALES} > 0`,
      )
      .all(shopId, shopId, new Date(this.now - ESTIMATE_DAYS * DAY_MS).toISOString()) as { id: string; status: OrderStatus; total: number }[];
    const fees = this.feesOf(shopId);
    const settled = rows.filter((o) => isSold(o) && isSettled(fees.get(o.id), o.total));
    const sales = settled.reduce((n, o) => n + o.total, 0);
    const share = settled.length >= ESTIMATE_ORDERS ? settled.reduce((n, o) => n + fees.get(o.id)!.total, 0) / sales : null;
    this.shares.set(shopId, share);
    return share;
  }
}

/** Cost of goods, fees, costs and profit, from what ShopDesk has stored (overview-money design §4). Read-only. */
export class Finance implements FinanceSource {
  private cached: { stamp: string; books: Books } | null = null;
  private readonly costs: CostsStore;

  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.costs = new CostsStore(db);
  }

  figures(scope: FigureScope): FinanceFigures {
    const books = this.books();
    const all = this.ordersIn(scope);
    const sold = all.filter(isSold);
    const known = this.shopsRead(scope).length > 0;
    const t = { sales: 0, covered: 0, goods: 0, fees: 0, estimated: 0, ordersEstimated: 0, noCost: 0, salesNoCost: 0, noFees: 0, salesNoFees: 0, refunds: 0 };
    const feeParts: FeeParts = {};
    for (const o of sold) {
      const { goods, fees } = this.judge(o, books);
      t.sales += o.total;
      if (goods === null) {
        t.noCost += 1;
        t.salesNoCost += o.total;
      }
      if (fees === null) {
        t.noFees += 1;
        t.salesNoFees += o.total;
      }
      if (goods === null || fees === null) continue;
      t.covered += o.total;
      t.goods += goods;
      t.fees += fees.total;
      t.refunds += books.refundOf(o);
      if (fees.estimated) {
        t.estimated += fees.total;
        t.ordersEstimated += 1;
      } else addParts(feeParts, fees.parts);
    }
    const anyCovered = known && (sold.length === 0 || t.noCost + t.noFees === 0 || t.covered > 0);
    const enough = anyCovered && t.covered >= MIN_COVERED * t.sales;
    const { ads, operating, sharedLeftOut } = this.otherCosts(scope);
    const gross = enough ? t.covered - t.goods : null;
    const gaps: FinanceGap[] = [];
    if (!known || t.noCost > 0) gaps.push('goods');
    if (!known || t.noFees > 0) gaps.push('fees');
    if (ads === null) gaps.push('ads');
    if (operating === null) gaps.push('operating');
    const { received, returned } = this.settled(all);
    return {
      sales: t.sales,
      coveredSales: t.covered,
      goods: anyCovered ? t.goods : null,
      fees: anyCovered ? t.fees : null,
      feesEstimated: t.estimated,
      ordersEstimated: t.ordersEstimated,
      feeParts,
      ads,
      operating,
      sharedLeftOut,
      gross,
      net: gross === null ? null : gross - t.fees - returned - t.refunds - (ads ?? 0) - (operating ?? 0),
      ordersWithoutCost: t.noCost,
      salesWithoutCost: t.salesNoCost,
      ordersWithoutFees: t.noFees,
      salesWithoutFees: t.salesNoFees,
      gaps,
      received,
      returnedFees: returned,
      refunds: t.refunds,
    };
  }

  products(scope: FigureScope, limit: number): { top: ProductProfit[]; unknown: number } {
    const books = this.books();
    const by = new Map<string, ProductProfit & { unitsLeftOut: number }>();
    for (const o of this.ordersIn(scope).filter(isSold)) {
      const { costs, fees } = this.judge(o, books);
      const sales = salesPerLine(o);
      const shares = sales && fees ? (sales.some((s) => s > 0) ? split(fees.total, sales) : split(fees.total, sales.map(() => 1))) : null;
      o.items.forEach((i, n) => {
        if (i.unnamed) return;
        const key = productKey(i.name);
        const p = by.get(key) ?? { key, name: i.name, units: 0, profit: 0, unitsLeftOut: 0 };
        by.set(key, p);
        const cost = costs[n]!;
        if (!sales || !shares || cost === null) {
          p.unitsLeftOut += i.quantity;
          return;
        }
        p.units += i.quantity;
        p.profit += sales[n]! - cost - shares[n]!;
      });
    }
    const list = [...by.values()];
    const known = list.filter((p) => p.units > 0);
    return { top: known.toSorted((x, y) => y.profit - x.profit || x.name.localeCompare(y.name, 'vi')).slice(0, limit), unknown: list.length - known.length };
  }

  /** What one sold order cost, and what the platform took from it. */
  judge(o: SoldOrder, books = this.books()): Judged {
    const known = books.judged.get(o);
    if (known) return known;
    const each = o.items.map((i) => books.cost.costOf(o.shopId, i, o.day).cost);
    const costs = each.map((cost, n) => (cost === null ? null : cost * o.items[n]!.quantity));
    const back = books.piecesBack(o);
    const gone = each.map((cost, n) => {
      const pieces = o.items[n]!.quantity - back[n]!;
      return pieces === 0 ? 0 : cost === null ? null : cost * pieces;
    });
    const goods = gone.length === 0 || gone.includes(null) ? null : gone.reduce<number>((n, c) => n + c!, 0);
    const judged = { goods, costs, fees: this.feesOf(books, o) };
    books.judged.set(o, judged);
    return judged;
  }

  /** The platforms' deductions from every order sold, for Chi phí. */
  fees(scope: FigureScope): FeeTotals {
    const books = this.books();
    const all = this.ordersIn(scope);
    const { returned, refunds } = this.settled(all);
    const out: FeeTotals = { orders: 0, sales: 0, parts: {}, estimated: 0, ordersEstimated: 0, ordersUnknown: 0, returned, refunds };
    for (const o of all.filter(isSold)) {
      if (!hasPlatformFees(o.platform)) continue;
      const fees = this.feesOf(books, o);
      if (fees === null) out.ordersUnknown += 1;
      else if (fees.estimated) {
        out.estimated += fees.total;
        out.ordersEstimated += 1;
      } else {
        out.orders += 1;
        out.sales += o.total;
        addParts(out.parts, fees.parts);
      }
    }
    return out;
  }

  /** Costs in scope with what each weighs on its days, and what belongs to nobody in it. */
  costsIn(scope: FigureScope): { items: { cost: StoredCost; share: number }[]; leftOut: number } {
    const [first, last] = daysOf(scope.from, scope.to);
    const items: { cost: StoredCost; share: number }[] = [];
    let leftOut = 0;
    for (const cost of this.costs.touching(first, last)) {
      const belongs = this.belongs(cost, scope);
      if (belongs === 'elsewhere') continue;
      const share = shareOfCost(cost, first, last);
      if (belongs === 'shared') leftOut += share;
      else items.push({ cost, share });
    }
    return { items, leftOut };
  }

  /** Every order of the scope's shops, whatever became of it. A shop counts once its orders have been read. */
  ordersIn(scope: Pick<FigureScope, 'from' | 'to' | 'shopIds'>): StoredOrderRow[] {
    const { orders } = this.books();
    if (orders.size > MAX_REMEMBERED) orders.clear();
    return this.shopsRead(scope).flatMap((shop) => {
      const key = `${shop.id}|${scope.from}|${scope.to}`;
      const rows = orders.get(key) ?? this.readOrders(shop, scope);
      orders.set(key, rows);
      return rows;
    });
  }

  /** Sales of these shops are known: the orders of at least one of them are read. */
  readsAny(scope: Pick<FigureScope, 'shopIds'>): boolean {
    return this.shopsRead(scope).length > 0;
  }

  /** Finds cost prices, as the figures do. */
  costBook(): CostBook {
    return this.books().cost;
  }

  private readOrders(shop: ShopInfo, { from, to }: Pick<FigureScope, 'from' | 'to'>): StoredOrderRow[] {
    const rows = this.db
      .prepare(`SELECT platform_order_id AS id, status, ${SALES} AS total, items_json AS items, created_at AS at FROM orders WHERE shop_id = ? AND created_at >= ? AND created_at < ?`)
      .all(shop.id, new Date(from).toISOString(), new Date(to).toISOString()) as { id: string; status: OrderStatus; total: number | null; items: string | null; at: string }[];
    return rows.map((r) => ({
      id: r.id,
      shopId: shop.id,
      platform: shop.platform,
      status: r.status,
      day: vnDate(Date.parse(r.at)),
      total: r.total ?? 0,
      items: r.items ? (JSON.parse(r.items) as OrderItem[]) : [],
    }));
  }

  private feesOf(books: Books, o: SoldOrder): Judged['fees'] {
    if (!hasPlatformFees(o.platform)) return { total: 0, parts: {}, estimated: false };
    const settled = books.feesOf(o.shopId).get(o.id);
    if (isSettled(settled, o.total)) return { total: settled.total, parts: settled.parts, estimated: false };
    const share = books.usualShare(o.shopId);
    return share === null ? null : { total: Math.round(o.total * share), parts: {}, estimated: true };
  }

  private otherCosts(scope: FigureScope): Pick<FinanceFigures, 'ads' | 'operating' | 'sharedLeftOut'> {
    const { items, leftOut } = this.costsIn(scope);
    const sum = (list: typeof items) => (list.length === 0 ? null : list.reduce((n, i) => n + i.share, 0));
    return { ads: sum(items.filter((i) => i.cost.kind === 'ads')), operating: sum(items.filter((i) => i.cost.kind !== 'ads')), sharedLeftOut: leftOut };
  }

  private belongs(c: StoredCost, scope: FigureScope): 'here' | 'shared' | 'elsewhere' {
    const { shops } = this.books();
    // With everything shown, only shops whose sales aren't known are missing: their costs are left out with them, and said.
    const missing = (platform: Platform | undefined) => (scope.everything && platform !== undefined && platform !== 'fake' ? 'shared' : 'elsewhere');
    if (c.shopId) return scope.shopIds.includes(c.shopId) ? 'here' : missing(shops.get(c.shopId)?.platform);
    if (!c.platform) return scope.everything ? 'here' : 'shared';
    const mine = [...shops.values()].filter((s) => s.platform === c.platform);
    const shown = mine.filter((s) => scope.shopIds.includes(s.id));
    if (mine.length === 0) return scope.everything ? 'here' : 'elsewhere';
    if (shown.length === mine.length || (scope.everything && shown.length > 0)) return 'here';
    return shown.length > 0 ? 'shared' : missing(c.platform);
  }

  private settled(orders: readonly StoredOrderRow[]): { received: number | null; returned: number; refunds: number } {
    const books = this.books();
    let received: number | null = null;
    let returned = 0;
    let refunds = 0;
    for (const o of orders) {
      const fees = books.feesOf(o.shopId).get(o.id);
      if (!fees) continue;
      received = (received ?? 0) + fees.net;
      if (isSold(o)) refunds += books.refundOf(o);
      else returned += fees.total;
    }
    return { received, returned, refunds };
  }

  private shopsRead(scope: Pick<FigureScope, 'shopIds'>): ShopInfo[] {
    const { shops } = this.books();
    return [...new Set(scope.shopIds)].flatMap((id) => shops.get(id) ?? []).filter((s) => s.read);
  }

  private books(): Books {
    const now = this.now().getTime();
    // Both counters move with every write, by this connection and by any other.
    const stamp = `${this.db.prepare('SELECT total_changes()').pluck().get()}|${this.db.pragma('data_version', { simple: true })}|${Math.floor(now / HOUR_MS)}`;
    if (this.cached?.stamp !== stamp) this.cached = { stamp, books: new Books(this.db, now) };
    return this.cached.books;
  }
}
