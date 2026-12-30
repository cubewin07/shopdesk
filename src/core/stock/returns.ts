import type { PlatformReturn } from '../../connectors/types';
import type { Database } from '../store/db';
import type { Stock } from './stock';

export interface ReturnLine {
  goodsId: string;
  quantity: number;
}
/** An order whose goods left and should come back. */
export interface ReturnToReceive {
  shopId: string;
  platformOrderId: string;
  status: 'cancelled' | 'return_refund';
  updatedAt: string;
  lines: ReturnLine[];
}
export interface ReceivedLine {
  goodsId: string;
  sellable: number;
  damaged: number;
  missing: number;
}
export interface ReturnReceived extends Omit<ReturnToReceive, 'status' | 'lines' | 'updatedAt'> {
  receivedAt: string;
  note: string;
  lines: ReceivedLine[];
}

/** SQL, of a row in `returns`: its goods are on their way back, or the carrier says they are here. */
const COMES_BACK = "t.stage NOT IN ('withdrawn', 'rejected') AND (t.goods_back_at IS NOT NULL OR t.stage IN ('coming', 'check') OR t.kind = 'failed_delivery')";

/** Hàng hoàn: goods come back to stock when somebody has them in hand, never because a platform says so. */
export class Returns {
  constructor(
    private readonly db: Database,
    private readonly stock: Stock,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Orders whose goods left and should come back, the longest under way first: cancelled or returned as a whole, or on
   * the platform's list of returns, whatever the order itself says.
   */
  waiting(): ReturnToReceive[] {
    const rows = this.db
      .prepare(
        `SELECT m.shop_id AS shopId, m.ref AS platformOrderId, CASE o.status WHEN 'cancelled' THEN o.status ELSE 'return_refund' END AS status, COALESCE(o.updated_at, '') AS updatedAt
         FROM (SELECT DISTINCT shop_id, ref FROM (SELECT shop_id, ref, SUM(quantity) AS n FROM stock_moves WHERE kind = 'order' GROUP BY shop_id, ref, goods_id HAVING n < 0)) m
         JOIN orders o ON o.shop_id = m.shop_id AND o.platform_order_id = m.ref
         WHERE (o.status IN ('cancelled', 'return_refund')
             OR EXISTS (SELECT 1 FROM returns t WHERE t.shop_id = m.shop_id AND t.platform_order_id = m.ref AND ${COMES_BACK}))
           AND NOT EXISTS (SELECT 1 FROM stock_returns r WHERE r.shop_id = m.shop_id AND r.platform_order_id = m.ref)
         ORDER BY updatedAt`,
      )
      .all() as Omit<ReturnToReceive, 'lines'>[];
    if (rows.length === 0) return [];
    const dueOf = this.stock.goodsLookup((o) => this.piecesOf(o));
    return rows.flatMap((r) => {
      const due = dueOf(r.platformOrderId, r.shopId);
      return due ? [{ ...r, lines: due.lines }] : [];
    });
  }

  /** Any order ShopDesk holds, for a parcel that left before the count started. Null: not found, or its goods aren't known. */
  find(orderId: string, shopId?: string): (Omit<ReturnToReceive, 'status'> & { received: boolean }) | null {
    const found = this.dueOf(orderId.trim(), shopId);
    if (!found) return null;
    const received = this.db.prepare('SELECT 1 FROM stock_returns WHERE shop_id = ? AND platform_order_id = ?').get(found.shopId, found.platformOrderId) !== undefined;
    return { ...found, received };
  }

  /** What should come back: the whole order, unless the buyer sends back only some of it and keeps the rest. */
  private dueOf(platformOrderId: string, shopId?: string) {
    return this.stock.goodsOf(platformOrderId, shopId, (o) => this.piecesOf(o));
  }

  private piecesOf(o: { shopId: string; platformOrderId: string }): { name: string; variant: string; quantity: number }[] | null {
    const rows = this.db.prepare(`SELECT kind, items_json AS items FROM returns WHERE shop_id = ? AND platform_order_id = ? AND stage NOT IN ('withdrawn', 'rejected')`).all(o.shopId, o.platformOrderId) as { kind: string; items: string }[];
    if (rows.length === 0 || rows.some((r) => r.kind === 'failed_delivery')) return null;
    const items = rows.flatMap((r) => JSON.parse(r.items) as PlatformReturn['items']);
    return items.map((i) => ({ name: i.name, variant: i.variant, quantity: i.returned }));
  }

  receive(shopId: string, platformOrderId: string, lines: readonly ReceivedLine[], note = ''): void {
    const due = this.dueOf(platformOrderId, shopId);
    if (!due) throw new Error('unknown order');
    const sum = (l: ReceivedLine) => l.sellable + l.damaged + l.missing;
    // Every piece is accounted for: that is what the page asks.
    if (lines.length !== due.lines.length || due.lines.some((d) => lines.filter((l) => l.goodsId === d.goodsId).reduce((n, l) => n + sum(l), 0) !== d.quantity)) throw new Error('pieces left over');
    this.db.transaction(() => {
      const at = this.now().toISOString();
      const add = this.db.prepare('INSERT INTO stock_returns (shop_id, platform_order_id, goods_id, sellable, damaged, missing, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      for (const l of lines) {
        add.run(shopId, platformOrderId, l.goodsId, l.sellable, l.damaged, l.missing, note, at);
        if (l.sellable > 0) this.stock.change(l.goodsId, l.sellable, 'return', { shopId, ref: platformOrderId, note });
      }
    })();
  }

  /** Newest first. */
  received(limit = 100): ReturnReceived[] {
    return this.db
      .prepare(
        `SELECT shop_id AS shopId, platform_order_id AS platformOrderId, MAX(created_at) AS receivedAt, MAX(note) AS note,
           json_group_array(json_object('goodsId', goods_id, 'sellable', sellable, 'damaged', damaged, 'missing', missing)) AS lines
         FROM stock_returns GROUP BY shop_id, platform_order_id ORDER BY receivedAt DESC LIMIT ?`,
      )
      .all(limit)
      .map((r) => ({ ...(r as ReturnReceived), lines: JSON.parse((r as { lines: string }).lines) as ReceivedLine[] }));
  }
}
