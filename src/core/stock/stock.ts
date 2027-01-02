import type { OrderItem, OrderStatus } from '../../connectors/types';
import type { Settings } from '../settings';
import { listingKey } from '../finance/cost-book';
import type { Database } from '../store/db';
import type { GoodsStore } from './goods-store';
import type { LinksStore } from './links-store';
import { Matcher } from './matcher';
import { someOf, type SomeOf } from './some-of';
import type { Level, Move, MoveKind, OrderOutcome, OrderToCheck, Part, UnknownListing } from './types';

const OPENED = 'stock.opened_at';

interface OrderRow {
  shop_id: string;
  id: string;
  platform: string;
  status: OrderStatus;
  items: string | null;
  created_at: string;
  outcome: OrderOutcome | null;
}

/** Not shipped yet: the goods lie here but belong to someone. */
const WAITING: ReadonlySet<OrderStatus> = new Set(['unpaid', 'to_confirm', 'to_ship', 'cancel_requested']);
const SHIPPED: ReadonlySet<OrderStatus> = new Set(['shipping', 'delivered', 'completed', 'return_refund']);

const orderKey = (shopId: string, id: string) => `${shopId}|${id}`;
const sumUp = (parts: readonly Part[]): Map<string, number> => {
  const out = new Map<string, number>();
  for (const p of parts) out.set(p.goodsId, (out.get(p.goodsId) ?? 0) + p.quantity);
  return out;
};

/** Which pieces of an order are meant. Null: all of them. */
type PiecesOf = (o: { shopId: string; platformOrderId: string }) => readonly SomeOf[] | null;
interface OrderGoods {
  shopId: string;
  platformOrderId: string;
  updatedAt: string;
  lines: Part[];
}

export interface StockDeps {
  db: Database;
  settings: Settings;
  goods: GoodsStore;
  links: LinksStore;
  now?: () => Date;
}

/**
 * One stock for every shop (stock-and-trade design §2). On hand is the sum of `stock_moves`; orders are compared with
 * what was already taken for them and only the difference is written, so nothing can count twice.
 */
export class Stock {
  private readonly now: () => Date;

  constructor(private readonly d: StockDeps) {
    this.now = d.now ?? (() => new Date());
  }

  openedAt(): string | null {
    return this.d.settings.get(OPENED);
  }

  /**
   * Starts the count with what a file says can still be sold. Orders open now are held back from the first minute and
   * the shelves hold that much more, so that "có thể bán" is exactly the file's. `since` is when the file was made:
   * what was ordered, bought in or sent back after it isn't in its numbers. Again: starts over.
   */
  open(levels: readonly { goodsId: string; sellable: number }[], since = this.now().toISOString()): void {
    const at = this.now().toISOString();
    if (since > at) throw new Error('an opening in the future');
    this.d.db.transaction(() => {
      const before = this.onHand();
      this.d.db.prepare('DELETE FROM stock_open_orders').run();
      this.d.settings.set(OPENED, since);
      const matcher = this.matcher();
      const keep = this.d.db.prepare('INSERT INTO stock_open_orders (shop_id, platform_order_id) VALUES (?, ?)');
      const held: Part[] = [];
      const waiting = this.d.db.prepare(`${ORDERS} WHERE o.status IN (${[...WAITING].map(() => '?').join(', ')}) AND o.created_at < ?`).all(...WAITING, since) as OrderRow[];
      const taken = this.takenByOrder();
      for (const o of waiting) {
        const { parts, known } = this.needs(matcher, o);
        if (!known) continue;
        keep.run(o.shop_id, o.id);
        // Lines of an earlier opening: this order starts afresh.
        for (const [goodsId, quantity] of taken.get(orderKey(o.shop_id, o.id)) ?? []) this.move(goodsId, quantity, 'order', { shopId: o.shop_id, ref: o.id, at });
        held.push(...parts);
      }
      // What orders placed since the file was made have taken already stays taken.
      const later = this.d.db.prepare('SELECT shop_id, platform_order_id AS id FROM orders WHERE created_at >= ?').all(since) as { shop_id: string; id: string }[];
      const left = later.flatMap((o) => [...(taken.get(orderKey(o.shop_id, o.id)) ?? [])].map(([goodsId, quantity]) => ({ goodsId, quantity: -quantity })));
      const cameIn = this.d.db.prepare("SELECT goods_id AS goodsId, SUM(quantity) AS quantity FROM stock_moves WHERE kind IN ('purchase', 'return') AND created_at >= ? GROUP BY goods_id").all(since) as Part[];
      const extra = sumUp([...held, ...left, ...cameIn]);
      const said = new Map(levels.map((l) => [l.goodsId, l.sellable]));
      const now = this.onHand();
      for (const goodsId of new Set([...said.keys(), ...extra.keys(), ...before.keys()])) {
        const should = (said.get(goodsId) ?? 0) + (extra.get(goodsId) ?? 0);
        this.move(goodsId, should - (now.get(goodsId) ?? 0), 'opening', { at });
      }
    })();
  }

  /** Brings stock in line with the orders as they are now. Returns how many lines it wrote. */
  settle(shopId?: string): number {
    if (!this.openedAt()) return 0;
    return this.d.db.transaction(() => {
      const matcher = this.matcher();
      const at = this.now().toISOString();
      const taken = this.takenByOrder(shopId);
      let written = 0;
      for (const o of this.tracked(shopId)) {
        const had = taken.get(orderKey(o.shop_id, o.id)) ?? new Map<string, number>();
        const should = this.shouldTake(matcher, o);
        if (!should) continue;
        for (const goodsId of new Set([...had.keys(), ...should.keys()])) {
          const more = (should.get(goodsId) ?? 0) - (had.get(goodsId) ?? 0);
          if (this.move(goodsId, -more, 'order', { shopId: o.shop_id, ref: o.id, at })) written += 1;
        }
      }
      return written;
    })();
  }

  levels(): Level[] {
    const onHand = this.onHand();
    const held = sumUp(this.held());
    const plain = (id: string): Level => {
      const have = onHand.get(id) ?? 0;
      const kept = held.get(id) ?? 0;
      return { goodsId: id, onHand: have, held: kept, sellable: have - kept };
    };
    return this.d.goods.all().map((g) => {
      if (g.parts.length === 0) return plain(g.id);
      const parts = g.parts.map((p) => ({ ...plain(p.goodsId), quantity: p.quantity }));
      const least = (of: (l: Level) => number) => Math.min(...parts.map((p) => Math.floor(of(p) / p.quantity)));
      const have = least((l) => l.onHand);
      const sellable = least((l) => l.sellable);
      return { goodsId: g.id, onHand: have, held: have - sellable, sellable };
    });
  }

  /** The owner counted what lies on the shelf: the difference is written, nothing is replaced. */
  count(goodsId: string, counted: number, note = '', ref: string | null = null): number {
    return this.d.db.transaction(() => {
      this.plain(goodsId);
      const by = counted - (this.onHand().get(goodsId) ?? 0);
      this.move(goodsId, by, 'count', { note, ref });
      return by;
    })();
  }

  /** Goods that came in or went out for a reason of their own. */
  change(goodsId: string, quantity: number, kind: Exclude<MoveKind, 'opening' | 'order'>, more: { shopId?: string; ref?: string; note?: string } = {}): void {
    this.plain(goodsId);
    this.move(goodsId, quantity, kind, more);
  }

  /** Pieces that left with orders placed since then, whether or not the count had started: combos count for their parts and themselves. */
  sold(since: string): Map<string, number> {
    const matcher = this.matcher();
    const rows = this.d.db.prepare(`${ORDERS} WHERE o.created_at >= ? AND o.status NOT IN ('unpaid', 'cancelled', 'return_refund')`).all(since) as OrderRow[];
    return sumUp(
      rows.flatMap((o) =>
        itemsOf(o).flatMap((i) => {
          const m = matcher.match(o.shop_id, i);
          if (typeof m === 'string') return [];
          return m.goods.parts.length > 0 ? [{ goodsId: m.goods.id, quantity: i.quantity }, ...matcher.taken(m.goods, i.quantity)] : matcher.taken(m.goods, i.quantity);
        }),
      ),
    );
  }

  /** Pieces ordered since then, by the shop's own names: `of` one product, or one variant of it. */
  soldListings(since: string): { of(shopId: string, listing: { name: string; variant?: string }): number } {
    const rows = this.d.db.prepare(`${ORDERS} WHERE o.created_at >= ? AND o.status NOT IN ('unpaid', 'cancelled', 'return_refund')`).all(since) as OrderRow[];
    const sold = new Map<string, number>();
    const add = (key: string, n: number) => sold.set(key, (sold.get(key) ?? 0) + n);
    for (const o of rows) {
      for (const i of itemsOf(o)) {
        const [product, variant] = [`${o.shop_id}|${listingKey({ name: i.name })}`, `${o.shop_id}|${listingKey(i)}`];
        add(product, i.quantity);
        if (variant !== product) add(variant, i.quantity);
      }
    }
    return { of: (shopId, l) => sold.get(`${shopId}|${listingKey(l)}`) ?? 0 };
  }

  /** What an order takes from stock, whoever sold it, or just some of its pieces. Null: unknown order, or one with goods nobody has linked. */
  goodsOf(platformOrderId: string, shopId?: string, only?: PiecesOf): OrderGoods | null {
    return this.goodsLookup(only)(platformOrderId, shopId);
  }

  /** The same for many orders at once. */
  goodsLookup(only?: PiecesOf): (platformOrderId: string, shopId?: string) => OrderGoods | null {
    const matcher = this.matcher();
    const taken = this.takenByOrder();
    return (platformOrderId, shopId) => {
      const o = this.d.db.prepare(`${ORDERS} WHERE o.platform_order_id = ? ${shopId ? 'AND o.shop_id = ?' : ''}`).get(platformOrderId, ...(shopId ? [shopId] : [])) as OrderRow | undefined;
      if (!o) return null;
      // What was taken stands, also when the link has changed since.
      const whole = taken.get(orderKey(o.shop_id, o.id)) ?? sumUp(this.needs(matcher, o).parts);
      const some = only?.({ shopId: o.shop_id, platformOrderId: o.id });
      const wanted = some ? sumUp(this.needs(matcher, { ...o, items: JSON.stringify(someOf(itemsOf(o), some)) }).parts) : whole;
      const lines = [...wanted].map(([goodsId, quantity]) => ({ goodsId, quantity: Math.min(quantity, whole.get(goodsId) ?? 0) })).filter((l) => l.quantity > 0);
      return lines.length > 0 ? { shopId: o.shop_id, platformOrderId: o.id, updatedAt: o.created_at, lines } : null;
    };
  }

  /** Where the goods of one order are. */
  standing(shopId: string, platformOrderId: string): { state: 'closed' | 'before' | 'held' | 'taken' | 'none'; lines: { name: string; quantity: number }[]; unlinked: boolean } {
    if (!this.openedAt()) return { state: 'closed', lines: [], unlinked: false };
    const matcher = this.matcher();
    const o = this.tracked(shopId).find((x) => x.id === platformOrderId);
    const taken = this.takenByOrder(shopId).get(orderKey(shopId, platformOrderId));
    const named = (parts: Iterable<[string, number]>) => [...parts].flatMap(([id, quantity]) => (quantity > 0 ? [{ name: matcher.get(id)?.name ?? '', quantity }] : []));
    const unlinked = o !== undefined && !this.needs(matcher, o).known;
    if (taken) return { state: 'taken', lines: named(taken), unlinked };
    if (!o) return { state: 'before', lines: [], unlinked: false };
    return WAITING.has(o.status) ? { state: 'held', lines: named(sumUp(this.needs(matcher, o).parts)), unlinked } : { state: 'none', lines: [], unlinked };
  }

  /** Newest first. */
  history(goodsId: string, limit = 200): Move[] {
    return this.d.db
      .prepare(
        `SELECT id, quantity, kind, shop_id AS shopId, ref, note, created_at AS at, SUM(quantity) OVER (ORDER BY id) AS after
         FROM stock_moves WHERE goods_id = ? ORDER BY id DESC LIMIT ?`,
      )
      .all(goodsId, limit) as Move[];
  }

  /** Products in orders since the opening that take nothing from stock, the most sold first. */
  unknown(): UnknownListing[] {
    if (!this.openedAt()) return [];
    const matcher = this.matcher();
    const out = new Map<string, UnknownListing>();
    for (const o of this.tracked()) {
      if (o.status === 'cancelled') continue;
      for (const i of itemsOf(o)) {
        if (i.unnamed || matcher.match(o.shop_id, i) !== 'unknown') continue;
        const key = `${o.shop_id}|${i.name}|${i.variant ?? ''}`;
        const known = out.get(key);
        out.set(key, {
          shopId: o.shop_id,
          name: i.name,
          variant: i.variant ?? '',
          sku: known?.sku ?? i.sku ?? null,
          price: Math.max(known?.price ?? 0, i.price) || null,
          quantity: (known?.quantity ?? 0) + i.quantity,
          orders: (known?.orders ?? 0) + 1,
          lastOrderAt: known && known.lastOrderAt > o.created_at ? known.lastOrderAt : o.created_at,
        });
      }
    }
    return [...out.values()].toSorted((a, b) => b.quantity - a.quantity || b.lastOrderAt.localeCompare(a.lastOrderAt));
  }

  /** Pieces in those orders that their source only counts ("+2 món khác"). Nothing can be linked to them. */
  unnamed(): number {
    if (!this.openedAt()) return 0;
    return this.tracked().reduce((n, o) => (o.status === 'cancelled' ? n : itemsOf(o).reduce((m, i) => (i.unnamed ? m + i.quantity : m), n)), 0);
  }

  /** Orders the platform stopped listing before ShopDesk saw them ship. */
  toCheck(): OrderToCheck[] {
    if (!this.openedAt()) return [];
    const matcher = this.matcher();
    const taken = this.takenByOrder();
    return this.tracked()
      .filter((o) => o.status === 'other' && !o.outcome && !taken.has(orderKey(o.shop_id, o.id)))
      .map((o) => ({ shopId: o.shop_id, platformOrderId: o.id, createdAt: o.created_at, items: [...sumUp(this.needs(matcher, o).parts)].map(([goodsId, quantity]) => ({ goodsId, quantity })) }))
      .filter((o) => o.items.length > 0);
  }

  decide(shopId: string, platformOrderId: string, outcome: OrderOutcome): void {
    this.d.db
      .prepare(
        `INSERT INTO stock_decisions (shop_id, platform_order_id, outcome, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (shop_id, platform_order_id) DO UPDATE SET outcome = excluded.outcome, created_at = excluded.created_at`,
      )
      .run(shopId, platformOrderId, outcome, this.now().toISOString());
    this.settle(shopId);
  }

  matcher(): Matcher {
    return new Matcher(this.d.goods.all(), this.d.links.all());
  }

  /** What the order should have taken by now. Null: leave what was taken as it is. */
  private shouldTake(matcher: Matcher, o: OrderRow): Map<string, number> | null {
    const status = o.status === 'other' && o.outcome ? (o.outcome === 'left' ? 'shipping' : 'to_ship') : o.status;
    if (SHIPPED.has(status)) return sumUp(this.needs(matcher, o).parts);
    if (WAITING.has(status)) return new Map();
    // A cancelled sale over the counter is back on the shelf. A parcel comes back when someone receives it.
    return status === 'cancelled' && o.platform === 'store' ? new Map() : null;
  }

  private needs(matcher: Matcher, o: OrderRow): { parts: Part[]; known: boolean } {
    const items = itemsOf(o);
    let known = items.length > 0;
    const parts = items.flatMap((i) => {
      const m = matcher.match(o.shop_id, i);
      if (m === 'unknown') known = false;
      return typeof m === 'string' ? [] : matcher.taken(m.goods, i.quantity);
    });
    return { parts, known };
  }

  private held(): Part[] {
    if (!this.openedAt()) return [];
    const matcher = this.matcher();
    const waiting = this.tracked().filter((o) => WAITING.has(o.status) || (o.status === 'other' && !o.outcome));
    const taken = waiting.some((o) => o.status === 'other') ? this.takenByOrder() : new Map<string, unknown>();
    return waiting.filter((o) => o.status !== 'other' || !taken.has(orderKey(o.shop_id, o.id))).flatMap((o) => this.needs(matcher, o).parts);
  }

  /** Orders that move this stock: placed since the opening, or open and known at that moment. */
  private tracked(shopId?: string): OrderRow[] {
    const opened = this.openedAt();
    return this.d.db
      .prepare(
        `${ORDERS} WHERE (o.created_at >= ? OR EXISTS (SELECT 1 FROM stock_open_orders s WHERE s.shop_id = o.shop_id AND s.platform_order_id = o.platform_order_id))
         ${shopId ? 'AND o.shop_id = ?' : ''}`,
      )
      .all(opened, ...(shopId ? [shopId] : [])) as OrderRow[];
  }

  /** Only lines since the opening: what an earlier count took is in the new one's numbers. */
  private takenByOrder(shopId?: string): Map<string, Map<string, number>> {
    const rows = this.d.db
      .prepare(`SELECT shop_id, ref, goods_id, -SUM(quantity) AS n FROM stock_moves WHERE kind = 'order' ${shopId ? 'AND shop_id = ?' : ''} GROUP BY shop_id, ref, goods_id HAVING n <> 0`)
      .all(...(shopId ? [shopId] : [])) as { shop_id: string; ref: string; goods_id: string; n: number }[];
    const out = new Map<string, Map<string, number>>();
    for (const r of rows) {
      const key = orderKey(r.shop_id, r.ref);
      out.set(key, (out.get(key) ?? new Map<string, number>()).set(r.goods_id, r.n));
    }
    return out;
  }

  private onHand(): Map<string, number> {
    const rows = this.d.db.prepare('SELECT goods_id AS id, SUM(quantity) AS n FROM stock_moves GROUP BY goods_id').all() as { id: string; n: number }[];
    return new Map(rows.map((r) => [r.id, r.n]));
  }

  private plain(goodsId: string): void {
    if (this.d.db.prepare('SELECT 1 FROM goods_parts WHERE goods_id = ?').get(goodsId)) throw new Error('a combo has no stock of its own');
  }

  private move(goodsId: string, quantity: number, kind: MoveKind, more: { shopId?: string; ref?: string | null; note?: string; at?: string } = {}): boolean {
    if (quantity === 0) return false;
    this.d.db
      .prepare('INSERT INTO stock_moves (goods_id, quantity, kind, shop_id, ref, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(goodsId, quantity, kind, more.shopId ?? null, more.ref ?? null, more.note ?? '', more.at ?? this.now().toISOString());
    return true;
  }
}

const ORDERS = `SELECT o.shop_id, o.platform_order_id AS id, s.platform, o.status, o.items_json AS items, COALESCE(o.created_at, '') AS created_at, d.outcome
  FROM orders o JOIN shops s ON s.id = o.shop_id LEFT JOIN stock_decisions d ON d.shop_id = o.shop_id AND d.platform_order_id = o.platform_order_id`;

const itemsOf = (o: OrderRow): OrderItem[] => (o.items ? (JSON.parse(o.items) as OrderItem[]) : []);
