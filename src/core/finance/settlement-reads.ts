import { OrdersStore } from '../orders/orders-store';
import { DAY_MS } from '../stats/vn-time';
import type { Database } from '../store/db';
import { SettlementsStore } from './settlements-store';
import type { SettlementInput } from './types';

/** What a platform said about one order. */
export interface SettlementRead {
  platformOrderId: string;
  /** The platform's own number for it, as `Order.sourceId`. */
  sourceId?: string;
  /** Its payment and each later change. Empty: not paid out yet. Null: an answer ShopDesk doesn't understand. */
  lines: SettlementInput[] | null;
}

/** Names the lines read from a shop's pages: an order's payment, or one change after it. No file uses such names. */
export const readKey = (platformOrderId: string, change?: string): string => ['read', platformOrderId, ...(change ? [change] : [])].join('|');
export const isReadKey = (naturalKey: string): boolean => naturalKey.startsWith('read|');
/** The same in SQL. */
export const IS_READ_KEY = "natural_key LIKE 'read|%'";

/** Orders older than this are never asked about. */
const PLACED_DAYS = 90;
/** Not paid out, or not understood: worth another look twice a day. */
const AGAIN_DAYS = 0.5;
/** Most cancelled orders never moved any money; one cancelled on its way can still be charged for. */
const CANCELLED_AGAIN_DAYS = 7;
/** After the payment a buyer can still send goods back. */
const PAID_AGAIN_DAYS = 7;
const RETURN_DAYS = 30;

/** Which orders a shop's own pages are asked about, and what they answered (plan 2026-12-30-shopee-own-fees). */
export class SettlementReads {
  private readonly settlements: SettlementsStore;

  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.settlements = new SettlementsStore(db, now);
  }

  /** The finished orders to ask about now: those never asked about first, then the ones not asked about for longest. */
  due(shopId: string, limit: number): string[] {
    const ago = (days: number) => new Date(this.now().getTime() - days * DAY_MS).toISOString();
    // An order that a file has told about has its fees, in rows that a read would count again.
    return this.db
      .prepare(
        `SELECT o.platform_order_id FROM orders o
         LEFT JOIN settlement_reads r ON r.shop_id = o.shop_id AND r.platform_order_id = o.platform_order_id
         WHERE o.shop_id = @shopId AND o.created_at >= @placed AND o.status IN ('completed', 'return_refund', 'other', 'cancelled')
           AND NOT EXISTS (SELECT 1 FROM settlements s WHERE s.shop_id = o.shop_id AND s.platform_order_id = o.platform_order_id AND NOT s.${IS_READ_KEY})
           AND (r.asked_at IS NULL
             OR (r.answer = 'paid' AND r.asked_at <= @paid
               AND (SELECT MIN(s.settled_at) FROM settlements s WHERE s.shop_id = o.shop_id AND s.platform_order_id = o.platform_order_id) >= @returns)
             OR (r.answer <> 'paid' AND r.asked_at <= CASE o.status WHEN 'cancelled' THEN @cancelled ELSE @again END))
         ORDER BY r.asked_at IS NOT NULL, o.status = 'cancelled', r.asked_at, o.created_at DESC LIMIT @limit`,
      )
      .pluck()
      .all({ shopId, limit, placed: ago(PLACED_DAYS), paid: ago(PAID_AGAIN_DAYS), returns: ago(RETURN_DAYS), cancelled: ago(CANCELLED_AGAIN_DAYS), again: ago(AGAIN_DAYS) }) as string[];
  }

  /**
   * Keeps what was heard, also about the orders themselves: older ones were stored with only what the buyer paid, and
   * without the number to read them again by. Returns how many new payments and changes that brought.
   */
  record(shopId: string, reads: readonly SettlementRead[]): number {
    const save = this.db.prepare(
      `INSERT INTO settlement_reads (shop_id, platform_order_id, answer, asked_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (shop_id, platform_order_id) DO UPDATE SET answer = excluded.answer, asked_at = excluded.asked_at`,
    );
    const told = this.db.prepare(`SELECT 1 FROM settlements WHERE shop_id = ? AND platform_order_id = ? AND NOT ${IS_READ_KEY}`);
    const orders = new OrdersStore(this.db);
    const at = this.now().toISOString();
    return this.db.transaction(() => {
      let added = 0;
      for (const { platformOrderId, sourceId, lines } of reads) {
        const sales = lines?.find((l) => l.naturalKey === readKey(platformOrderId))?.gross;
        orders.learn(shopId, platformOrderId, { sourceId, sales });
        save.run(shopId, platformOrderId, lines === null ? 'unreadable' : lines.length > 0 ? 'paid' : 'waiting', at);
        // A file may have come in since the order was asked about.
        if (lines?.length && !told.get(shopId, platformOrderId)) added += this.settlements.add(shopId, lines).added;
      }
      return added;
    })();
  }
}
