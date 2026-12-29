import type { RatingCount } from '../../../core/reviews/reviews-store';

export const STARS = [5, 4, 3, 2, 1] as const;
/** Up to this many stars, an unanswered review needs the owner. */
export const LOW_STARS = 3;

export interface RatingFigures {
  total: number;
  /** Null without reviews: no average is not an average of 0. */
  average: number | null;
  unanswered: number;
  /** Unanswered with 1 to 3 stars. */
  lowUnanswered: number;
  byStar: Record<number, number>;
}

export function ratingFigures(counts: readonly RatingCount[]): RatingFigures {
  const byStar: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let [total, sum, unanswered, lowUnanswered] = [0, 0, 0, 0];
  for (const c of counts) {
    byStar[c.rating] = (byStar[c.rating] ?? 0) + c.total;
    total += c.total;
    sum += c.rating * c.total;
    unanswered += c.unanswered;
    if (c.rating <= LOW_STARS) lowUnanswered += c.unanswered;
  }
  return { total, average: total > 0 ? sum / total : null, unanswered, lowUnanswered, byStar };
}

export const formatAverage = (n: number): string => n.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
