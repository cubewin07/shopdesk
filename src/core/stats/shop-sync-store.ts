import type { ShopToday } from '../../connectors/types';
import type { Database } from '../store/db';

/** Orders are read every 10 minutes: when the last read is older than this, reading has stopped. */
export const ORDERS_STALE_MS = 30 * 60_000;

export interface OrderRead {
  shopId: string;
  syncedAt: string;
}

interface Held {
  from: string;
  to: string;
  /** What read it last. A `file` doesn't keep a shop up to date by itself. */
  via: 'sync' | 'file';
}

/** What each shop's figures are based on: from when its orders are complete, or the platform's own counts. */
export class ShopSyncStore {
  constructor(private readonly db: Database) {}

  /**
   * A sync read every order placed from `from` until `syncedAt`. If that reaches back to the last sync,
   * the older start still holds; otherwise orders in between may be missing.
   */
  recordOrders(shopId: string, from: string, syncedAt: string): void {
    this.db.transaction(() => {
      const before = this.held(shopId);
      const joins = before !== undefined && from <= before.to;
      if (before && !joins) this.setAside(shopId, before);
      this.hold(shopId, { from: joins && before.from < from ? before.from : from, to: syncedAt, via: 'sync' });
    })();
  }

  /**
   * For orders that are only ever typed in here: days without one are days without a sale, not a gap.
   * So everything since the earliest known day counts, also what was set aside before.
   */
  recordTypedIn(shopId: string, from: string, at: string): void {
    const earliest = this.db
      .prepare('SELECT MIN(f) FROM (SELECT complete_from AS f FROM order_sync WHERE shop_id = @shopId UNION ALL SELECT from_at FROM order_spans WHERE shop_id = @shopId)')
      .pluck()
      .get({ shopId }) as string | null;
    this.recordOrders(shopId, earliest !== null && earliest < from ? earliest : from, at);
  }

  /**
   * An imported file holds every order placed from `from` until `to`. It joins what is there when the two touch,
   * also backwards. Across a gap nothing is claimed: the newer stretch counts, and the older one waits until the gap is filled.
   */
  recordFile(shopId: string, from: string, to: string): void {
    this.db.transaction(() => {
      const before = this.held(shopId);
      if (!before) return this.hold(shopId, { from, to, via: 'file' });
      if (to < before.from) {
        this.setAside(shopId, { from, to });
        return this.hold(shopId, before);
      }
      if (from > before.to) {
        this.setAside(shopId, before);
        return this.hold(shopId, { from, to, via: 'file' });
      }
      // A few minutes past the last sync: the next one reads them, and the shop is still kept up to date.
      const live = before.via === 'sync' && Date.parse(to) - Date.parse(before.to) <= ORDERS_STALE_MS;
      const later = to > before.to && !live;
      this.hold(shopId, { from: from < before.from ? from : before.from, to: later ? to : before.to, via: later ? 'file' : before.via });
    })();
  }

  private held(shopId: string): Held | undefined {
    return this.db.prepare('SELECT complete_from AS "from", synced_at AS "to", via FROM order_sync WHERE shop_id = ?').get(shopId) as Held | undefined;
  }

  private setAside(shopId: string, s: Pick<Held, 'from' | 'to'>): void {
    this.db.prepare('INSERT INTO order_spans (shop_id, from_at, to_at) VALUES (?, ?, ?) ON CONFLICT (shop_id, from_at) DO UPDATE SET to_at = MAX(to_at, excluded.to_at)').run(shopId, s.from, s.to);
  }

  /** Stores what counts now, together with every older stretch it reaches. */
  private hold(shopId: string, h: Held): void {
    const spans = this.db.prepare('SELECT from_at AS "from", to_at AS "to" FROM order_spans WHERE shop_id = ? ORDER BY to_at DESC').all(shopId) as Pick<Held, 'from' | 'to'>[];
    let { from } = h;
    for (const s of spans) {
      if (s.to < from || s.from > h.to) continue;
      if (s.from < from) from = s.from;
      this.db.prepare('DELETE FROM order_spans WHERE shop_id = ? AND from_at = ?').run(shopId, s.from);
    }
    this.db
      .prepare('INSERT INTO order_sync (shop_id, complete_from, synced_at, via) VALUES (?, ?, ?, ?) ON CONFLICT (shop_id) DO UPDATE SET complete_from = excluded.complete_from, synced_at = excluded.synced_at, via = excluded.via')
      .run(shopId, from, h.to, h.via);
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
