import type { Order, OrderStatus } from '../../connectors/types';
import type { Platform } from '../domain';
import { normalizeVi } from '../policy/normalize';
import type { Database } from '../store/db';
import { STATUS_ORDER } from './groups';
import { saysLess } from './richer-items';
import { orderSearchText } from './search-text';
import type { UnusualReason } from './unusual';

export interface StoredOrder extends Order {
  shopId: string;
}

export const ORDER_SORTS = ['date', 'total', 'status'] as const;
export interface OrderSort {
  by: (typeof ORDER_SORTS)[number];
  dir: 'asc' | 'desc';
}

export interface OrderFilter {
  shopId?: string;
  platform?: Platform;
  status?: OrderStatus;
  /** Any of these. */
  statuses?: readonly OrderStatus[];
  /** Only orders with a warning that nobody dismissed. */
  unusual?: boolean;
  /** Only orders marked as prepared, or only the others. */
  prepared?: boolean;
  /** Part of the order's code, buyer, product or SKU, whatever its accents and capitals. */
  search?: string;
  /** Newest first when left out. */
  sort?: OrderSort;
  buyerId?: string;
  /** `YYYY-MM-DD` (a UTC day) or a full ISO instant (the UI sends local-day bounds). */
  from?: string;
  /** Inclusive: a bare date covers that whole day. */
  to?: string;
  limit?: number;
}

/** Why an order is worth a look, in Vietnamese with its figures. */
export interface OrderFlag {
  reason: UnusualReason;
  detail: string;
}

/** An order as Đơn hàng lists it. */
export interface ListedOrder extends StoredOrder {
  /** The buyer's chat in the same shop, found by the platform's buyer id. Never by name: two buyers can share one. */
  conversationId: string | null;
  flags: OrderFlag[];
  /** When somebody marked its goods as gathered. */
  preparedAt?: string;
}

export interface OrdersPage {
  orders: ListedOrder[];
  /** Every order that fits the filter, whatever its status and warnings: not only those in `orders`. */
  counts: Partial<Record<OrderStatus, number>>;
  /** What those of each status add up to, in đồng. */
  money: Partial<Record<OrderStatus, number>>;
  /** Of `counts`, the orders that `money` leaves out: their source gives no total. */
  unpriced: Partial<Record<OrderStatus, number>>;
  /** Of `counts`, the orders marked as prepared. */
  prepared: Partial<Record<OrderStatus, number>>;
  /** Of `counts`, the ones with a warning. */
  unusual: number;
}

/**
 * Why a buyer's orders may be missing next to their chat. `not_read`: this shop's orders were never read.
 * `chat_unknown`: the chat has no buyer id. `unnamed`: none of the shop's orders say who bought. `partly`: `n` of them don't.
 */
export type BuyerGap = { kind: 'not_read' | 'chat_unknown' | 'unnamed' } | { kind: 'partly'; n: number };

interface Row {
  shop_id: string;
  platform_order_id: string;
  buyer_id: string | null;
  buyer_name: string | null;
  status: OrderStatus;
  platform_status: string | null;
  total: number | null;
  currency: string | null;
  items_json: string | null;
  tracking_no: string | null;
  created_at: string | null;
  updated_at: string | null;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const startOf = (v: string) => (DATE_ONLY.test(v) ? `${v}T00:00:00.000Z` : new Date(v).toISOString());
/** Exclusive upper bound. */
const endOf = (v: string) => (DATE_ONLY.test(v) ? new Date(Date.parse(`${v}T00:00:00.000Z`) + 86_400_000).toISOString() : new Date(Date.parse(v) + 1).toISOString());

const toOrder = (r: Row): StoredOrder => ({
  shopId: r.shop_id,
  platformOrderId: r.platform_order_id,
  buyerId: r.buyer_id ?? '',
  ...(r.buyer_name && { buyerName: r.buyer_name }),
  status: r.status,
  platformStatus: r.platform_status ?? '',
  total: r.total ?? 0,
  currency: r.currency ?? 'VND',
  items: r.items_json ? (JSON.parse(r.items_json) as Order['items']) : [],
  trackingNo: r.tracking_no ?? undefined,
  createdAt: r.created_at ?? '',
  updatedAt: r.updated_at ?? '',
});

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export const HAS_FLAG = 'EXISTS (SELECT 1 FROM order_flags f WHERE f.shop_id = o.shop_id AND f.platform_order_id = o.platform_order_id AND f.active = 1 AND f.dismissed_at IS NULL)';
/** A source that gives no total stores 0. */
const PRICED = "(COALESCE(o.total, 0) > 0 AND COALESCE(o.currency, 'VND') = 'VND')";
const IS_PREPARED = 'EXISTS (SELECT 1 FROM order_prep p WHERE p.shop_id = o.shop_id AND p.platform_order_id = o.platform_order_id)';
const STATUS_RANK = `CASE o.status ${STATUS_ORDER.map((s, i) => `WHEN '${s}' THEN ${i}`).join(' ')} ELSE ${STATUS_ORDER.length} END`;
const SORT_BY: Record<OrderSort['by'], string> = { date: 'o.created_at', total: 'o.total', status: STATUS_RANK };

const LIVE = 'JOIN shops s ON s.id = o.shop_id AND s.deleted_at IS NULL';

/** Read-only copy of platform orders (spec §6.3, G4). */
export class OrdersStore {
  constructor(private readonly db: Database) {}

  /** Newer data wins; an older update arriving late is ignored. */
  upsert(shopId: string, read: Order): 'inserted' | 'updated' | 'ignored' {
    const existing = this.db.prepare("SELECT updated_at, buyer_id, buyer_name, total, items_json, json_extract(raw_json, '$.deliveredAt') AS delivered_at, json_extract(raw_json, '$.sourceId') AS source_id, json_extract(raw_json, '$.sales') AS sales FROM orders WHERE shop_id = ? AND platform_order_id = ?").get(shopId, read.platformOrderId) as
      | (Pick<Row, 'updated_at' | 'buyer_id' | 'buyer_name' | 'total' | 'items_json'> & { delivered_at: string | null; source_id: string | null; sales: number | null })
      | undefined;
    if (existing?.updated_at && existing.updated_at > read.updatedAt) return 'ignored';
    const held = { items: JSON.parse(existing?.items_json ?? '[]') as Order['items'], total: existing?.total ?? 0 };
    // Only files say when an order was delivered: a read of the shop doesn't take that away.
    const deliveredAt = read.deliveredAt ?? existing?.delivered_at;
    // The platform's own number never changes either: with it the order can be asked about again.
    const sourceId = read.sourceId ?? existing?.source_id;
    // Nor does a source that knows only what the buyer pays change what the goods sold for.
    const sales = read.sales ?? existing?.sales;
    const o: Order = { ...read, ...(sourceId && { sourceId }), ...(sales && { sales }), ...(saysLess(read, held) && { items: held.items }), ...(deliveredAt && { deliveredAt }) };
    // An order's buyer never changes, so a source that doesn't name them forgets nothing.
    const buyerId = o.buyerId || existing?.buyer_id || null;
    const buyerName = o.buyerName || existing?.buyer_name || null;
    this.db
      .prepare(
        `INSERT INTO orders (shop_id, platform_order_id, buyer_id, buyer_name, status, platform_status, total, currency, items_json, tracking_no, created_at, updated_at, raw_json, search_norm)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (shop_id, platform_order_id) DO UPDATE SET
           buyer_id = excluded.buyer_id, buyer_name = excluded.buyer_name, status = excluded.status, platform_status = excluded.platform_status, total = excluded.total,
           currency = excluded.currency, items_json = excluded.items_json, tracking_no = COALESCE(excluded.tracking_no, tracking_no),
           created_at = excluded.created_at, updated_at = excluded.updated_at, raw_json = excluded.raw_json, search_norm = excluded.search_norm`,
      )
      .run(shopId, o.platformOrderId, buyerId, buyerName, o.status, o.platformStatus, o.total, o.currency, JSON.stringify(o.items), o.trackingNo ?? null, o.createdAt, o.updatedAt, JSON.stringify(o), orderSearchText(o.platformOrderId, buyerId, buyerName, o.items));
    return existing ? 'updated' : 'inserted';
  }

  /** Fills in what an order lacks. What it already says stays. */
  learn(shopId: string, platformOrderId: string, said: Pick<Order, 'sourceId' | 'sales'>): void {
    for (const [field, value] of [['sourceId', said.sourceId], ['sales', said.sales]] as const) {
      if (!value) continue;
      this.db.prepare(`UPDATE orders SET raw_json = json_set(raw_json, '$.${field}', ?) WHERE shop_id = ? AND platform_order_id = ? AND json_extract(raw_json, '$.${field}') IS NULL`).run(value, shopId, platformOrderId);
    }
  }

  /** Orders the shop's source can be asked about again: placed since then, not cancelled, and read with a `sourceId`. */
  withSource(shopId: string, since: string): Order[] {
    const rows = this.db
      .prepare(
        `SELECT o.*, json_extract(o.raw_json, '$.sourceId') AS source_id FROM orders o ${LIVE}
         WHERE o.shop_id = ? AND o.created_at >= ? AND o.status <> 'cancelled' AND source_id IS NOT NULL`,
      )
      .all(shopId, since) as (Row & { source_id: string })[];
    return rows.map((r) => {
      const { shopId: _shop, ...order } = toOrder(r);
      return { ...order, sourceId: r.source_id };
    });
  }

  /**
   * The platform named every order it still has to ship or on its way: the others stored as such are
   * finished. How they ended isn't known, so they become `other`. Orders read since `before` are newer than that list.
   */
  closeOthers(shopId: string, open: readonly string[], before: string): number {
    const keep = new Set(open);
    const rows = this.db
      .prepare("SELECT platform_order_id AS id FROM orders WHERE shop_id = ? AND status IN ('to_confirm', 'to_ship', 'shipping') AND COALESCE(updated_at, '') < ?")
      .all(shopId, before) as { id: string }[];
    const gone = rows.filter((r) => !keep.has(r.id));
    const close = this.db.prepare("UPDATE orders SET status = 'other', platform_status = NULL, updated_at = ? WHERE shop_id = ? AND platform_order_id = ?");
    this.db.transaction(() => gone.forEach((r) => close.run(before, shopId, r.id)))();
    return gone.length;
  }

  get(shopId: string, platformOrderId: string): StoredOrder | null {
    const row = this.db.prepare(`SELECT o.* FROM orders o ${LIVE} WHERE o.shop_id = ? AND o.platform_order_id = ?`).get(shopId, platformOrderId) as Row | undefined;
    return row ? toOrder(row) : null;
  }

  /** What a filter asks for, apart from status and warnings. */
  private where(f: OrderFilter): { where: string[]; args: unknown[] } {
    const where: string[] = [];
    const args: unknown[] = [];
    const add = (sql: string, ...v: unknown[]) => {
      where.push(sql);
      args.push(...v);
    };
    if (f.shopId) add('o.shop_id = ?', f.shopId);
    if (f.platform) add('s.platform = ?', f.platform);
    if (f.buyerId) add('o.buyer_id = ?', f.buyerId);
    if (f.from) add('o.created_at >= ?', startOf(f.from));
    if (f.to) add('o.created_at < ?', endOf(f.to));
    const words = normalizeVi((f.search ?? '').trim().replace(/^#/, ''));
    if (words) {
      const like = `%${escapeLike(words)}%`;
      // A buyer may have a name only in their chat.
      add(
        `(o.search_norm LIKE ? ESCAPE '\\' OR (o.shop_id, o.buyer_id) IN
          (SELECT c.shop_id, c.buyer_id FROM conversations c WHERE c.buyer_id <> '' AND normalize_vi(c.buyer_name) LIKE ? ESCAPE '\\'))`,
        like,
        like,
      );
    }
    return { where, args };
  }

  private rows(f: OrderFilter, only?: string): Row[] {
    const { where, args } = this.where(f);
    if (only) where.push(only);
    const statuses = f.statuses ?? (f.status ? [f.status] : null);
    if (statuses) {
      where.push(`o.status IN (${statuses.map(() => '?').join(', ')})`);
      args.push(...statuses);
    }
    if (f.unusual) where.push(HAS_FLAG);
    if (f.prepared !== undefined) where.push(f.prepared ? IS_PREPARED : `NOT ${IS_PREPARED}`);
    const sort = f.sort ?? { by: 'date', dir: 'desc' };
    const order = `${SORT_BY[sort.by]} ${sort.dir === 'asc' ? 'ASC' : 'DESC'}${sort.by === 'date' ? '' : ', o.created_at DESC'}, o.platform_order_id DESC`;
    const sql = `SELECT o.* FROM orders o ${LIVE} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${order} LIMIT ?`;
    return this.db.prepare(sql).all(...args, f.limit ?? 200) as Row[];
  }

  /** For Claude and the shops' own pages: never what was sold over the counter. */
  list(f: OrderFilter): StoredOrder[] {
    return this.rows(f, "s.platform <> 'store'").map(toOrder);
  }

  /** What Đơn hàng shows: the orders of a filter with their buyers' chats and warnings, and how many there are of each status. */
  page(f: OrderFilter): OrdersPage {
    const { where, args } = this.where(f);
    const counted = this.db
      .prepare(`SELECT o.status, COUNT(*) AS n, SUM(${HAS_FLAG}) AS unusual, SUM(CASE WHEN ${PRICED} THEN o.total ELSE 0 END) AS money, SUM(NOT ${PRICED}) AS unpriced, SUM(${IS_PREPARED}) AS prepared FROM orders o ${LIVE} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} GROUP BY o.status`)
      .all(...args) as { status: OrderStatus; n: number; unusual: number; money: number; unpriced: number; prepared: number }[];
    const by = (of: 'n' | 'money' | 'unpriced' | 'prepared') => Object.fromEntries(counted.map((c) => [c.status, c[of]]));
    const chat = this.db.prepare('SELECT id, buyer_name FROM conversations WHERE shop_id = ? AND buyer_id = ? ORDER BY last_message_at DESC LIMIT 1');
    const flags = this.flags();
    const preparedAt = this.db.prepare('SELECT prepared_at FROM order_prep WHERE shop_id = ? AND platform_order_id = ?').pluck();
    const orders = this.rows(f).map((r): ListedOrder => {
      const c = r.buyer_id ? (chat.get(r.shop_id, r.buyer_id) as { id: string; buyer_name: string | null } | undefined) : undefined;
      const buyerName = c?.buyer_name || r.buyer_name;
      const prepared = preparedAt.get(r.shop_id, r.platform_order_id) as string | undefined;
      return { ...toOrder(r), ...(buyerName && { buyerName }), ...(prepared && { preparedAt: prepared }), conversationId: c?.id ?? null, flags: flags.get(`${r.shop_id}|${r.platform_order_id}`) ?? [] };
    });
    return { orders, counts: by('n'), money: by('money'), unpriced: by('unpriced'), prepared: by('prepared'), unusual: counted.reduce((n, c) => n + c.unusual, 0) };
  }

  /** Warnings that still hold and that nobody dismissed, by `shopId|orderId`. */
  private flags(): Map<string, OrderFlag[]> {
    const rows = this.db.prepare('SELECT shop_id, platform_order_id, reason, detail FROM order_flags WHERE active = 1 AND dismissed_at IS NULL ORDER BY first_seen_at, reason').all() as {
      shop_id: string;
      platform_order_id: string;
      reason: UnusualReason;
      detail: string;
    }[];
    const out = new Map<string, OrderFlag[]>();
    for (const r of rows) {
      const key = `${r.shop_id}|${r.platform_order_id}`;
      out.set(key, [...(out.get(key) ?? []), { reason: r.reason, detail: r.detail }]);
    }
    return out;
  }

  /** The buyer's orders in the conversation's own shop (G4: orders linked to conversations). */
  forConversation(conversationId: string): StoredOrder[] {
    const rows = this.db
      .prepare(
        `SELECT o.* FROM conversations c JOIN orders o ON o.shop_id = c.shop_id AND o.buyer_id = c.buyer_id ${LIVE}
         WHERE c.id = ? AND c.buyer_id IS NOT NULL ORDER BY o.created_at DESC`,
      )
      .all(conversationId) as Row[];
    return rows.map(toOrder);
  }
  /** Whether orders of this chat's buyer may be missing from `forConversation`, and why. Null: the shop's orders all say who bought. */
  buyerGap(conversationId: string): BuyerGap | null {
    const chat = this.db.prepare('SELECT shop_id, buyer_id FROM conversations WHERE id = ?').get(conversationId) as { shop_id: string; buyer_id: string | null } | undefined;
    if (!chat) return null;
    const { n, named } = this.db.prepare('SELECT COUNT(*) AS n, COUNT(buyer_id) AS named FROM orders WHERE shop_id = ?').get(chat.shop_id) as { n: number; named: number };
    if (n === 0) return this.db.prepare('SELECT 1 FROM order_sync WHERE shop_id = ?').get(chat.shop_id) ? null : { kind: 'not_read' };
    if (named === 0) return { kind: 'unnamed' };
    if (!chat.buyer_id) return { kind: 'chat_unknown' };
    return named < n ? { kind: 'partly', n: n - named } : null;
  }
}
