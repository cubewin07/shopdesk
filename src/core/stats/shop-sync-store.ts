import type { ShopToday } from '../../connectors/types';
import type { Database } from '../store/db';

/** Orders are read every 10 minutes: when the last read is older than this, reading has stopped. */
export const ORDERS_STALE_MS = 30 * 60_000;

export interface OrderRead {
  shopId: string;
  syncedAt: string;
}

/** What each shop's figures are based on: from when its orders are complete, or the platform's own counts. */
export class ShopSyncStore {
  constructor(private readonly db: Database) {}

  /**
   * A sync read every order placed from `from` until `syncedAt`. If that reaches back to the last sync,
   * the older start still holds; otherwise orders in between may be missing.
   */
  recordOrders(shopId: string, from: string, syncedAt: string): void {
    const before = this.db.prepare('SELECT complete_from, synced_at FROM order_sync WHERE shop_id = ?').get(shopId) as { complete_from: string; synced_at: string } | undefined;
    const joins = before && from <= before.synced_at;
    const completeFrom = joins && before.complete_from < from ? before.complete_from : from;
    this.db
      .prepare('INSERT INTO order_sync (shop_id, complete_from, synced_at) VALUES (?, ?, ?) ON CONFLICT (shop_id) DO UPDATE SET complete_from = excluded.complete_from, synced_at = excluded.synced_at')
      .run(shopId, completeFrom, syncedAt);
  }

  /** When each shop's orders were last read. A shop that is missing was never read. */
  orderReads(): OrderRead[] {
    return (this.db.prepare('SELECT shop_id, synced_at FROM order_sync').all() as { shop_id: string; synced_at: string }[]).map((r) => ({ shopId: r.shop_id, syncedAt: r.synced_at }));
  }

  recordToday(shopId: string, t: ShopToday, updatedAt: string): void {
    this.db
      .prepare(
        `INSERT INTO shop_today (shop_id, orders, visitors, unpaid, to_ship, shipping, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (shop_id) DO UPDATE SET orders = excluded.orders, visitors = excluded.visitors, unpaid = excluded.unpaid,
           to_ship = excluded.to_ship, shipping = excluded.shipping, updated_at = excluded.updated_at`,
      )
      .run(shopId, t.orders ?? null, t.visitors ?? null, t.unpaid ?? null, t.toShip ?? null, t.shipping ?? null, updatedAt);
  }
}
