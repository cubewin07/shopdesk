import type { Review } from '../../connectors/types';
import type { FigureScope, RatingFigures } from '../stats/sources';
import type { ComplaintKind } from '../stats/topic-names';
import { complaintsIn } from '../stats/topics';
import type { Database } from '../store/db';
import { badlyRated, LOW_STARS, reviewProductKey, type BadProduct } from './bad-ratings';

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
  /** Given from this moment on (ISO), instead of in the last 90 days. */
  from?: string;
  /** Given before this moment. */
  to?: string;
  /** Of one product, by its `BadProduct.key`. */
  product?: string;
  /** Low ratings that complain about this. */
  complaint?: ComplaintKind;
  limit?: number;
}

/** Low ratings of one shop that complain about one thing. A rating can be in several, but not in `other` too. */
export interface ComplaintCount {
  shopId: string;
  complaint: ComplaintKind;
  count: number;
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

const toReview = (r: Row): StoredReview => ({
  shopId: r.shop_id,
  platformOrderId: r.platform_order_id,
  platformProductId: r.platform_product_id,
  productName: r.product_name,
  rating: r.rating,
  comment: r.comment,
  replied: r.replied === 1,
  createdAt: r.created_at,
});

const complaintsOf = (r: StoredReview): ComplaintKind[] => {
  if (r.rating > LOW_STARS) return [];
  const topics = complaintsIn(r.comment);
  return topics.length > 0 ? topics : ['other'];
};

const LIVE = 'JOIN shops s ON s.id = r.shop_id AND s.deleted_at IS NULL';
const LOW = Array.from({ length: LOW_STARS }, (_, i) => i + 1);
const iso = (t: number) => new Date(t).toISOString();
const marks = (list: readonly unknown[]) => list.map(() => '?').join(', ');

/** Read-only copy of the buyers' ratings. */
export class ReviewsStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {}

  private since(): string {
    return iso(this.now() - REVIEW_DAYS * 86_400_000);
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
    const args: unknown[] = [f.from ?? this.since()];
    if (f.to) {
      where.push('r.created_at < ?');
      args.push(f.to);
    }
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
    const limit = f.limit ?? 200;
    // Names and words are compared without accents, which SQL can't do.
    const { product, complaint } = f;
    const byText = product !== undefined || complaint !== undefined;
    const sql = `SELECT r.* FROM reviews r ${LIVE} WHERE ${where.join(' AND ')} ORDER BY r.created_at DESC, r.platform_order_id DESC LIMIT ?`;
    const list = (this.db.prepare(sql).all(...args, byText ? -1 : limit) as Row[]).map(toReview);
    if (!byText) return list;
    const found = list.filter((r) => (product === undefined || reviewProductKey(r) === product) && (complaint === undefined || complaintsOf(r).includes(complaint)));
    return limit < 0 ? found : found.slice(0, limit);
  }

  /** Counts per shop and star, of the last 90 days or of a chosen time. */
  summary(during: { from?: string; to?: string } = {}): ReviewSummary {
    const counts = this.db
      .prepare(
        `SELECT r.shop_id AS shopId, r.rating, COUNT(*) AS total, SUM(r.replied = 0) AS unanswered FROM reviews r ${LIVE}
         WHERE r.created_at >= ? AND r.created_at < ? GROUP BY r.shop_id, r.rating ORDER BY r.shop_id, r.rating DESC`,
      )
      .all(during.from ?? this.since(), during.to ?? '9999') as RatingCount[];
    return { counts, reads: this.reads() };
  }

  /** For `ServiceSource`. */
  ratings(scope: FigureScope): RatingFigures | null {
    const reads = new Map(this.reads().map((r) => [r.shopId, r]));
    const read = scope.shopIds.filter((id) => reads.has(id));
    if (read.length === 0) return null;
    const stars: RatingFigures['stars'] = [0, 0, 0, 0, 0];
    for (const c of this.summary({ from: iso(scope.from), to: iso(scope.to) }).counts) if (read.includes(c.shopId)) stars[c.rating - 1]! += c.total;
    const count = stars.reduce((a, b) => a + b, 0);
    const since = read.map((id) => reads.get(id)!.completeFrom).reduce((a, b) => (a > b ? a : b));
    return {
      count,
      average: count ? stars.reduce((sum, n, i) => sum + n * (i + 1), 0) / count : null,
      stars,
      completeFrom: Date.parse(since) > scope.from ? since : null,
      unread: scope.shopIds.filter((id) => !reads.has(id)),
    };
  }

  /** What the low ratings complain about, per shop. */
  complaints(during: { from?: string; to?: string } = {}): ComplaintCount[] {
    const by = new Map<string, ComplaintCount>();
    for (const r of this.list({ ...during, ratings: LOW, limit: -1 }))
      for (const complaint of complaintsOf(r)) {
        const key = `${r.shopId}|${complaint}`;
        const cur = by.get(key) ?? { shopId: r.shopId, complaint, count: 0 };
        by.set(key, cur);
        cur.count++;
      }
    return [...by.values()];
  }

  /** Products that collected too many low ratings lately, over every shop. */
  badlyRated(limits: { lowRatings: number; lowShare: number; ratingDays: number }): BadProduct[] {
    return badlyRated(this.list({ from: iso(this.now() - limits.ratingDays * 86_400_000), limit: -1 }), limits);
  }

  private reads(): ReviewSummary['reads'] {
    return this.db.prepare(`SELECT r.shop_id AS shopId, r.synced_at AS syncedAt, r.complete_from AS completeFrom FROM review_sync r ${LIVE}`).all() as ReviewSummary['reads'];
  }
}
