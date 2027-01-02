import type { Database } from '../store/db';

export interface OrderRef {
  shopId: string;
  platformOrderId: string;
}

/** Đã soạn: which orders somebody has gathered the goods for. */
export class PrepStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Returns how many orders changed. One that is already marked keeps its time. */
  mark(orders: readonly OrderRef[], prepared: boolean): number {
    const at = this.now().toISOString();
    const set = this.db.prepare('INSERT OR IGNORE INTO order_prep (shop_id, platform_order_id, prepared_at) SELECT shop_id, platform_order_id, ? FROM orders WHERE shop_id = ? AND platform_order_id = ?');
    const drop = this.db.prepare('DELETE FROM order_prep WHERE shop_id = ? AND platform_order_id = ?');
    return this.db.transaction(() => orders.reduce((n, o) => n + (prepared ? set.run(at, o.shopId, o.platformOrderId) : drop.run(o.shopId, o.platformOrderId)).changes, 0))();
  }
}
