import { productKey } from '../orders/sold';
import type { StoredReview } from './reviews-store';

/** Up to this many stars, a rating is a low one. */
export const LOW_STARS = 3;

export interface BadProduct {
  /** `productKey` of its name. */
  key: string;
  name: string;
  shopIds: string[];
  low: number;
  total: number;
  average: number;
  /** When the newest low rating was given. */
  lastLowAt: string;
}

/** Without a name there is nothing to tell products apart by but the platform's own id. */
export const reviewProductKey = (r: Pick<StoredReview, 'productName' | 'shopId' | 'platformProductId'>): string => productKey(r.productName) || `${r.shopId}|${r.platformProductId}`;

/** Products with enough low ratings, in number and in share, so that a single bad review never counts. Worst first. */
export function badlyRated(reviews: readonly StoredReview[], limits: { lowRatings: number; lowShare: number }): BadProduct[] {
  const by = new Map<string, StoredReview[]>();
  for (const r of reviews) by.set(reviewProductKey(r), [...(by.get(reviewProductKey(r)) ?? []), r]);
  return [...by]
    .flatMap(([key, list]) => {
      const low = list.filter((r) => r.rating <= LOW_STARS);
      if (low.length < Math.max(2, limits.lowRatings) || low.length * 100 < limits.lowShare * list.length) return [];
      return {
        key,
        name: list[0]!.productName,
        shopIds: [...new Set(list.map((r) => r.shopId))],
        low: low.length,
        total: list.length,
        average: list.reduce((s, r) => s + r.rating, 0) / list.length,
        lastLowAt: low.reduce((max, r) => (r.createdAt > max ? r.createdAt : max), ''),
      };
    })
    .sort((a, b) => b.low - a.low || a.average - b.average || a.name.localeCompare(b.name, 'vi'));
}
