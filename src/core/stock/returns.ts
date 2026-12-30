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

/** Hàng hoàn: goods come back to stock when somebody has them in hand, never because a platform says so. */
export class Returns {
  constructor(
    private readonly db: Database,
    private readonly stock: Stock,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Orders cancelled or returned after their goods left, the longest under way first. */
  waiting(): ReturnToReceive[] {
    return this.db
      .prepare(
        `SELECT m.shop_id AS shopId, m.ref AS platformOrderId, o.status, COALESCE(o.updated_at, '') AS updatedAt, json_group_array(json_object('goodsId', m.goods_id, 'quantity', m.n)) AS lines
         FROM (SELECT shop_id, ref, goods_id, -SUM(quantity) AS n FROM stock_moves WHERE kind = 'order' GROUP BY shop_id, ref, goods_id HAVING n > 0) m
         JOIN orders o ON o.shop_id = m.shop_id AND o.platform_order_id = m.ref AND o.status IN ('cancelled', 'return_refund')
         WHERE NOT EXISTS (SELECT 1 FROM stock_returns r WHERE r.shop_id = m.shop_id AND r.platform_order_id = m.ref)
         GROUP BY m.shop_id, m.ref ORDER BY updatedAt`,
      )
      .all()
      .map((r) => ({ ...(r as ReturnToReceive), lines: JSON.parse((r as { lines: string }).lines) as ReturnLine[] }));
  }

  /** Any order ShopDesk holds, for a parcel that left before the count started. Null: not found, or its goods aren't known. */
  find(orderId: string): (Omit<ReturnToReceive, 'status'> & { received: boolean }) | null {
    const found = this.stock.goodsOf(orderId.trim());
    if (!found) return null;
    const received = this.db.prepare('SELECT 1 FROM stock_returns WHERE shop_id = ? AND platform_order_id = ?').get(found.shopId, found.platformOrderId) !== undefined;
    return { ...found, received };
  }

  receive(shopId: string, platformOrderId: string, lines: readonly ReceivedLine[], note = ''): void {
    const due = this.stock.goodsOf(platformOrderId, shopId);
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
