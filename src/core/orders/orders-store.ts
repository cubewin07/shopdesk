import type { Order, OrderStatus } from '../../connectors/types';
import type { Database } from '../store/db';

export interface StoredOrder extends Order {
  shopId: string;
}

export interface OrderFilter {
  shopId?: string;
  status?: OrderStatus;
  buyerId?: string;
  /** `YYYY-MM-DD` (a UTC day) or a full ISO instant (the UI sends local-day bounds). */
  from?: string;
  /** Inclusive: a bare date covers that whole day. */
  to?: string;
  limit?: number;
}

interface Row {
  shop_id: string;
  platform_order_id: string;
  buyer_id: string | null;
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
  status: r.status,
  platformStatus: r.platform_status ?? '',
  total: r.total ?? 0,
  currency: r.currency ?? 'VND',
  items: r.items_json ? (JSON.parse(r.items_json) as Order['items']) : [],
  trackingNo: r.tracking_no ?? undefined,
  createdAt: r.created_at ?? '',
  updatedAt: r.updated_at ?? '',
});

const LIVE = 'JOIN shops s ON s.id = o.shop_id AND s.deleted_at IS NULL';

/** Read-only copy of platform orders (spec §6.3, G4). */
export class OrdersStore {
  constructor(private readonly db: Database) {}

  /** Newer data wins; an older update arriving late is ignored. */
  upsert(shopId: string, o: Order): 'inserted' | 'updated' | 'ignored' {
    const existing = this.db.prepare('SELECT updated_at FROM orders WHERE shop_id = ? AND platform_order_id = ?').get(shopId, o.platformOrderId) as
      | { updated_at: string | null }
      | undefined;
    if (existing?.updated_at && existing.updated_at > o.updatedAt) return 'ignored';
    this.db
      .prepare(
        `INSERT INTO orders (shop_id, platform_order_id, buyer_id, status, platform_status, total, currency, items_json, tracking_no, created_at, updated_at, raw_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (shop_id, platform_order_id) DO UPDATE SET
           buyer_id = excluded.buyer_id, status = excluded.status, platform_status = excluded.platform_status, total = excluded.total,
           currency = excluded.currency, items_json = excluded.items_json, tracking_no = COALESCE(excluded.tracking_no, tracking_no),
           created_at = excluded.created_at, updated_at = excluded.updated_at, raw_json = excluded.raw_json`,
      )
      .run(shopId, o.platformOrderId, o.buyerId || null, o.status, o.platformStatus, o.total, o.currency, JSON.stringify(o.items), o.trackingNo ?? null, o.createdAt, o.updatedAt, JSON.stringify(o));
    return existing ? 'updated' : 'inserted';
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

  list(f: OrderFilter): StoredOrder[] {
    const where: string[] = [];
    const args: unknown[] = [];
    const add = (sql: string, v: unknown) => {
      where.push(sql);
      args.push(v);
    };
    if (f.shopId) add('o.shop_id = ?', f.shopId);
    if (f.status) add('o.status = ?', f.status);
    if (f.buyerId) add('o.buyer_id = ?', f.buyerId);
    if (f.from) add('o.created_at >= ?', startOf(f.from));
    if (f.to) add('o.created_at < ?', endOf(f.to));
    const sql = `SELECT o.* FROM orders o ${LIVE} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY o.created_at DESC, o.platform_order_id DESC LIMIT ?`;
    return (this.db.prepare(sql).all(...args, f.limit ?? 200) as Row[]).map(toOrder);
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
}
