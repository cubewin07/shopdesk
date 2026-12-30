import { OrdersStore } from '../orders/orders-store';
import { DAY_MS } from '../stats/vn-time';
import type { Database } from '../store/db';
import { OPEN_STAGES } from '../tracking/returns-store';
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
/** Shopee closes an order days after it was delivered. One that stays open longer may never be paid. */
const DELIVERED_DAYS = 14;
/** Not paid out, or not understood: worth another look twice a day. */
const AGAIN_DAYS = 0.5;
/** Money can move any day while a return is open. */
const OPEN_AGAIN_DAYS = 1;
/** Paid, cancelled or never delivered: little is left to happen, but something can. */
const SELDOM_DAYS = 7;
/** How long after the last payment or change more can still be taken back. */
const WATCH_DAYS = 30;

/** Which orders a shop's own pages are asked about, and what they answered (plan 2026-12-30-shopee-own-fees). */
export class SettlementReads {
  private readonly settlements: SettlementsStore;

  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.settlements = new SettlementsStore(db, now);
  }

  /**
   * The orders to ask about now. First those whose return is new, changed or still open; then the finished ones never
   * asked about, and the ones not asked about for longest.
   */
  due(shopId: string, limit: number): string[] {
    const ago = (days: number) => new Date(this.now().getTime() - days * DAY_MS).toISOString();
    return this.db
      .prepare(
        `WITH ret AS (
           SELECT platform_order_id AS id, MAX(changed_at) AS changed, MAX(stage IN (${OPEN_STAGES.map((s) => `'${s}'`).join(', ')})) AS open
           FROM returns WHERE shop_id = @shopId GROUP BY platform_order_id
         ), asked AS (
           SELECT o.platform_order_id AS id, o.status, o.created_at FROM orders o
           WHERE o.shop_id = @shopId AND ((o.created_at >= @placed AND (o.status IN ('completed', 'return_refund', 'other', 'cancelled') OR (o.status = 'delivered' AND o.created_at < @delivered))) OR o.platform_order_id IN (SELECT id FROM ret))
           -- A return can be of an order from before ShopDesk read any.
           UNION ALL SELECT ret.id, 'other', ret.changed FROM ret WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.shop_id = @shopId AND o.platform_order_id = ret.id)
         )
         SELECT a.id FROM asked a
         LEFT JOIN ret ON ret.id = a.id
         LEFT JOIN settlement_reads r ON r.shop_id = @shopId AND r.platform_order_id = a.id
         LEFT JOIN (SELECT platform_order_id AS id, MAX(settled_at) AS last FROM settlements WHERE shop_id = @shopId GROUP BY platform_order_id) s ON s.id = a.id
         -- An order that a file has told about has its fees, in rows that a read would count again.
         WHERE NOT EXISTS (SELECT 1 FROM settlements f WHERE f.shop_id = @shopId AND f.platform_order_id = a.id AND NOT f.${IS_READ_KEY})
           AND (r.asked_at IS NULL
             OR r.asked_at < ret.changed
             OR (ret.open AND r.asked_at <= @day)
             OR (r.answer = 'paid' AND r.asked_at <= @week AND MAX(s.last, COALESCE(ret.changed, s.last)) >= @watched)
             OR (r.answer <> 'paid' AND ret.id IS NULL AND r.asked_at <= CASE a.status WHEN 'cancelled' THEN @week ELSE @again END)
             -- A parcel that never arrived is never paid out, but can still be charged for.
             OR (r.answer <> 'paid' AND ret.changed >= @watched AND r.asked_at <= @week))
         ORDER BY COALESCE(r.asked_at < ret.changed OR (r.asked_at IS NULL AND ret.id IS NOT NULL) OR ret.open, 0) DESC, r.asked_at IS NOT NULL, a.status = 'cancelled', r.asked_at, a.created_at DESC
         LIMIT @limit`,
      )
      .pluck()
      .all({ shopId, limit, placed: ago(PLACED_DAYS), delivered: ago(DELIVERED_DAYS), day: ago(OPEN_AGAIN_DAYS), week: ago(SELDOM_DAYS), watched: ago(WATCH_DAYS), again: ago(AGAIN_DAYS) }) as string[];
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
