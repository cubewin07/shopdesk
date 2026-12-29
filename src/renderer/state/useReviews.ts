import { useEffect, useRef, useState } from 'react';
import type { ReviewFilter, ReviewSummary, StoredReview } from '../../core/reviews/reviews-store';

/** Reloads on every sync; the latest answer wins. Null until the first one. */
function useSynced<T>(load: () => Promise<T>, key: string): T | null {
  const [value, setValue] = useState<T | null>(null);
  const seq = useRef(0);
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    const refresh = () => {
      const n = ++seq.current;
      void latest.current().then((v) => {
        if (n === seq.current) setValue(v);
      });
    };
    refresh();
    const off = window.shopdesk.onEvent((e) => {
      if (e.type === 'reviews.synced' || e.type === 'shop.removed') refresh();
    });
    return () => {
      seq.current++;
      off();
    };
  }, [key]);
  return value;
}

export const useReviews = (filter: ReviewFilter): StoredReview[] | null => useSynced(() => window.shopdesk.reviews.list(filter), JSON.stringify(filter));

/** Of the last 90 days, or of a chosen time. */
export const useReviewSummary = (during?: { from: string; to: string }): ReviewSummary | null => useSynced(() => window.shopdesk.reviews.summary(during), JSON.stringify(during));
