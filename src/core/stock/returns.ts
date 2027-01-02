import type { PlatformReturn } from '../../connectors/types';
import { DAY_MS } from '../stats/vn-time';
import type { Database } from '../store/db';
import type { SomeOf } from './some-of';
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
  /** Back at the shop before stock was opened, so already among the goods counted then. */
  counted: boolean;
  /** When the carrier says it brought the goods back. Null: it hasn't said so. */
  backAt: string | null;
}
/** Hàng hoàn in four numbers. */
export interface ReturnFigures {
  /** Orders waiting for goods: nobody says they are here, or the platform does and the shop hasn't received them. */
  away: number;
  saidBack: number;
  /** Orders received lately, and the pieces of them that can't be sold again. */
  received: number;
  lost: number;
}
export const FIGURE_DAYS = 30;
export interface ReceivedLine {
  goodsId: string;
  sellable: number;
  damaged: number;
  missing: number;
}
export interface ReturnReceived extends Omit<ReturnToReceive, 'status' | 'lines' | 'updatedAt' | 'counted' | 'backAt'> {
  receivedAt: string;
  note: string;
  lines: ReceivedLine[];
}

/** SQL, of a row in `returns`: its goods are on their way back, or the carrier says they are here. */
const COMES_BACK = "t.stage NOT IN ('withdrawn', 'rejected') AND (t.goods_back_at IS NOT NULL OR t.stage IN ('coming', 'check') OR t.kind = 'failed_delivery')";

/** What should come back of an order. Null: all of it, unless the buyer sends back only some and keeps the rest. */
export function returnedPieces(db: Database, shopId: string, platformOrderId: string): SomeOf[] | null {
  const rows = db.prepare(`SELECT kind, items_json AS items FROM returns WHERE shop_id = ? AND platform_order_id = ? AND stage NOT IN ('withdrawn', 'rejected')`).all(shopId, platformOrderId) as { kind: string; items: string }[];
  if (rows.length === 0 || rows.some((r) => r.kind === 'failed_delivery')) return null;
  const items = rows.flatMap((r) => JSON.parse(r.items) as PlatformReturn['items']);
  return items.map((i) => ({ name: i.name, variant: i.variant, quantity: i.returned }));
}

/** Hàng hoàn: goods come back to stock when somebody has them in hand, never because a platform says so. */
export class Returns {
  constructor(
    private readonly db: Database,
    private readonly stock: Stock,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Orders whose goods left and should come back: cancelled or returned as a whole, or on the platform's list of
   * returns, whatever the order itself says. Those the platform says are here come first, then the longest under way.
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
      .all() as Omit<ReturnToReceive, 'lines' | 'counted' | 'backAt'>[];
    if (rows.length === 0) return [];
    const dueOf = this.stock.goodsLookup((o) => returnedPieces(this.db, o.shopId, o.platformOrderId));
    return rows
      .flatMap((r) => {
        const due = dueOf(r.platformOrderId, r.shopId);
        return due ? [{ ...r, lines: due.lines, counted: this.countedAtOpening(r.shopId, r.platformOrderId), backAt: this.backAt(r.shopId, r.platformOrderId) }] : [];
      })
      .toSorted((a, b) => Number(a.backAt === null) - Number(b.backAt === null) || (a.backAt ?? '').localeCompare(b.backAt ?? ''));
  }

  figures(waiting: readonly Pick<ReturnToReceive, 'backAt'>[]): ReturnFigures {
    const since = new Date(this.now().getTime() - FIGURE_DAYS * DAY_MS).toISOString();
    const lately = this.db.prepare('SELECT COUNT(DISTINCT shop_id || \'|\' || platform_order_id) AS received, COALESCE(SUM(damaged + missing), 0) AS lost FROM stock_returns WHERE created_at >= ?').get(since) as { received: number; lost: number };
    const saidBack = waiting.filter((w) => w.backAt !== null).length;
    return { away: waiting.length - saidBack, saidBack, ...lately };
  }

  /** Any order ShopDesk holds, for a parcel that left before the count started. Null: not found, or its goods aren't known. */
  find(orderId: string, shopId?: string): (Omit<ReturnToReceive, 'status'> & { received: boolean }) | null {
    const found = this.dueOf(orderId.trim(), shopId);
    if (!found) return null;
    const { shopId: shop, platformOrderId: id } = found;
    const inKho = this.db.prepare('SELECT 1 FROM stock_returns WHERE shop_id = ? AND platform_order_id = ?').get(shop, id) !== undefined;
    // Marked in Theo dõi đơn. Goods that should be stock again and aren't had no link then, and can still be received.
    const marked = this.db.prepare("SELECT 1 FROM order_receipts WHERE shop_id = ? AND platform_order_id = ? AND outcome = 'good'").get(shop, id) !== undefined;
    return { ...found, counted: this.countedAtOpening(shop, id), backAt: this.backAt(shop, id), received: inKho || (marked && !this.growsStock(shop, id)) };
  }

  /** Whether stock is short of these goods: they left it, or the carrier brought them back after it was opened. */
  growsStock(shopId: string, platformOrderId: string): boolean {
    if (!this.stock.openedAt() || this.countedAtOpening(shopId, platformOrderId)) return false;
    const left = this.db.prepare("SELECT 1 FROM stock_moves WHERE kind = 'order' AND shop_id = ? AND ref = ? GROUP BY goods_id HAVING SUM(quantity) < 0").get(shopId, platformOrderId);
    return left !== undefined || this.backAt(shopId, platformOrderId) !== null;
  }

  private countedAtOpening(shopId: string, platformOrderId: string): boolean {
    const [opened, back] = [this.stock.openedAt(), this.backAt(shopId, platformOrderId)];
    return opened !== null && back !== null && back <= opened;
  }

  /** When the carrier last brought goods of this order back. Null: it says nothing. */
  private backAt(shopId: string, platformOrderId: string): string | null {
    return this.db.prepare('SELECT MAX(goods_back_at) FROM returns WHERE shop_id = ? AND platform_order_id = ?').pluck().get(shopId, platformOrderId) as string | null;
  }

  private dueOf(platformOrderId: string, shopId?: string) {
    return this.stock.goodsOf(platformOrderId, shopId, (o) => returnedPieces(this.db, o.shopId, o.platformOrderId));
  }

  receive(shopId: string, platformOrderId: string, lines: readonly ReceivedLine[], note = ''): void {
    const due = this.dueOf(platformOrderId, shopId);
    if (!due) throw new Error('unknown order');
    const sum = (l: ReceivedLine) => l.sellable + l.damaged + l.missing;
    // Every piece is accounted for: that is what the page asks.
    if (lines.length !== due.lines.length || due.lines.some((d) => lines.filter((l) => l.goodsId === d.goodsId).reduce((n, l) => n + sum(l), 0) !== d.quantity)) throw new Error('pieces left over');
    const counted = this.countedAtOpening(shopId, platformOrderId);
    this.db.transaction(() => {
      const at = this.now().toISOString();
      const add = this.db.prepare('INSERT INTO stock_returns (shop_id, platform_order_id, goods_id, sellable, damaged, missing, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      for (const l of lines) {
        add.run(shopId, platformOrderId, l.goodsId, l.sellable, l.damaged, l.missing, note, at);
        if (l.sellable > 0 && !counted) this.stock.change(l.goodsId, l.sellable, 'return', { shopId, ref: platformOrderId, note });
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
