import type { Review } from '../../connectors/types';
import type { Database } from '../store/db';

/** How far back ShopDesk shows ratings, and reads them. */
export const REVIEW_DAYS = 90;

export interface StoredReview extends Review {
  shopId: string;
}

export interface ReviewFilter {
  /** Only these shops; all of them when left out. */
  shopIds?: string[];
  ratings?: number[];
  replied?: boolean;
  limit?: number;
}

/** Reviews of one star count in one shop. */
export interface RatingCount {
  shopId: string;
  rating: number;
  total: number;
  unanswered: number;
}

export interface ReviewSummary {
  counts: RatingCount[];
  /** Per shop: when its reviews were last read, and from when none is missing. A shop that is missing was never read. */
  reads: { shopId: string; syncedAt: string; completeFrom: string }[];
}

interface Row {
  shop_id: string;
  platform_order_id: string;
  platform_product_id: string;
  product_name: string;
  rating: number;
  comment: string;
  replied: number;
  created_at: string;
}

const LIVE = 'JOIN shops s ON s.id = r.shop_id AND s.deleted_at IS NULL';
const marks = (list: readonly unknown[]) => list.map(() => '?').join(', ');

/** Read-only copy of the buyers' ratings. */
export class ReviewsStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {}

  private since(): string {
    return new Date(this.now() - REVIEW_DAYS * 86_400_000).toISOString();
  }

  /** What one read returned. `full`: it went back as far as ShopDesk keeps reviews. */
  record(shopId: string, reviews: readonly Review[], read: { from: string; at: string; full: boolean }): void {
    const upsert = this.db.prepare(
      `INSERT INTO reviews (shop_id, platform_order_id, platform_product_id, product_name, rating, comment, replied, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (shop_id, platform_order_id, platform_product_id) DO UPDATE SET
         product_name = excluded.product_name, rating = excluded.rating, comment = excluded.comment, replied = excluded.replied, created_at = excluded.created_at`,
    );
    this.db.transaction(() => {
      for (const r of reviews) upsert.run(shopId, r.platformOrderId, r.platformProductId, r.productName, r.rating, r.comment, r.replied ? 1 : 0, r.createdAt);
      const before = this.db.prepare('SELECT complete_from, synced_at, full_at FROM review_sync WHERE shop_id = ?').get(shopId) as { complete_from: string; synced_at: string; full_at: string } | undefined;
      // A short read that reaches back to the last one leaves no gap; otherwise only what it covers is certain.
      const joins = before && read.from <= before.synced_at;
      const completeFrom = joins && before.complete_from < read.from ? before.complete_from : read.from;
      this.db
        .prepare(
          `INSERT INTO review_sync (shop_id, complete_from, synced_at, full_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (shop_id) DO UPDATE SET complete_from = excluded.complete_from, synced_at = excluded.synced_at, full_at = excluded.full_at`,
        )
        .run(shopId, completeFrom, read.at, read.full ? read.at : (before?.full_at ?? ''));
    })();
  }

  /** When everything was last read, or null. */
  fullReadAt(shopId: string): string | null {
    const row = this.db.prepare('SELECT full_at FROM review_sync WHERE shop_id = ?').get(shopId) as { full_at: string } | undefined;
    return row?.full_at || null;
  }

  /** Newest first. */
  list(f: ReviewFilter): StoredReview[] {
    const where = ['r.created_at >= ?'];
    const args: unknown[] = [this.since()];
    if (f.shopIds) {
      where.push(`r.shop_id IN (${marks(f.shopIds)})`);
      args.push(...f.shopIds);
    }
    if (f.ratings) {
      where.push(`r.rating IN (${marks(f.ratings)})`);
      args.push(...f.ratings);
    }
    if (f.replied !== undefined) {
      where.push('r.replied = ?');
      args.push(f.replied ? 1 : 0);
    }
    const sql = `SELECT r.* FROM reviews r ${LIVE} WHERE ${where.join(' AND ')} ORDER BY r.created_at DESC, r.platform_order_id DESC LIMIT ?`;
    return (this.db.prepare(sql).all(...args, f.limit ?? 200) as Row[]).map((r) => ({
      shopId: r.shop_id,
      platformOrderId: r.platform_order_id,
      platformProductId: r.platform_product_id,
      productName: r.product_name,
      rating: r.rating,
      comment: r.comment,
      replied: r.replied === 1,
      createdAt: r.created_at,
    }));
  }

  summary(): ReviewSummary {
    const counts = this.db
      .prepare(`SELECT r.shop_id AS shopId, r.rating, COUNT(*) AS total, SUM(r.replied = 0) AS unanswered FROM reviews r ${LIVE} WHERE r.created_at >= ? GROUP BY r.shop_id, r.rating ORDER BY r.shop_id, r.rating DESC`)
      .all(this.since()) as RatingCount[];
    const reads = this.db.prepare(`SELECT r.shop_id AS shopId, r.synced_at AS syncedAt, r.complete_from AS completeFrom FROM review_sync r ${LIVE}`).all() as ReviewSummary['reads'];
    return { counts, reads };
  }
}
