import { vi } from '../../i18n/vi';

const STAR = 'M12 2.6l2.9 6 6.5.9-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.1 1.1-6.5L2.6 9.5l6.5-.9z';

/** One to five stars; read out as "4 trên 5 sao". */
export function Stars({ rating, size = 15 }: { rating: number; size?: number }) {
  return (
    <span role="img" aria-label={vi.reviews.stars(rating)} className="inline-flex shrink-0 gap-px">
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" className={n <= Math.round(rating) ? 'text-cobalt' : 'text-line'}>
          <path d={STAR} fill="currentColor" />
        </svg>
      ))}
    </span>
  );
}
