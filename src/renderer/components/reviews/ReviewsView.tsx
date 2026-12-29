import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { ReviewFilter, ReviewSummary } from '../../../core/reviews/reviews-store';
import { vi } from '../../i18n/vi';
import { useReviews, useReviewSummary } from '../../state/useReviews';
import { formatDateTime, formatWhen } from '../orders/format';
import { PlatformBadge } from '../PlatformBadge';
import { ScopeSelect } from '../ScopeSelect';
import { shopLabel } from '../shop-display';
import { inScope, type ShopScope } from '../shop-scope';
import { SegmentedControl } from '../ui/SegmentedControl';
import { formatAverage, LOW_STARS, ratingFigures, STARS } from './figures';
import { Stars } from './Stars';

/** The most the list loads at once (the IPC maximum). */
export const REVIEWS_PAGE_LIMIT = 500;

const t = vi.reviews;
type Answered = 'all' | 'no' | 'yes';
const ANSWERED = (['all', 'no', 'yes'] as const).map((value) => ({ value, label: t.answered[value] }));

/** Đánh giá: what buyers think, over every shop. Read-only: answers are written elsewhere. */
export function ReviewsView({ shops, onOpenShop }: { shops: Shop[]; onOpenShop?: (shopId: string) => void }) {
  const [scope, setScope] = useState<ShopScope>('all');
  const [stars, setStars] = useState<number[]>([]);
  const [answered, setAnswered] = useState<Answered>('all');
  const summary = useReviewSummary();
  const shown = shops.filter((s) => inScope(s, scope));
  const ids = new Set(shown.map((s) => s.id));
  const filter: ReviewFilter = {
    limit: REVIEWS_PAGE_LIMIT,
    ...(scope !== 'all' && { shopIds: [...ids] }),
    ...(stars.length > 0 && { ratings: stars }),
    ...(answered !== 'all' && { replied: answered === 'yes' }),
  };
  const reviews = useReviews(filter);
  if (!summary) return null;

  const figures = ratingFigures(summary.counts.filter((c) => ids.has(c.shopId)));
  const shopById = new Map(shops.map((s) => [s.id, s]));
  const lowStars = STARS.filter((n) => n <= LOW_STARS);
  const showsLow = answered === 'no' && stars.length === lowStars.length && lowStars.every((n) => stars.includes(n));

  return (
    <div data-testid="reviews" className="flex min-h-full flex-col gap-4 px-8 pt-7 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="page-title">{vi.tabs.reviews}</h1>
        {shops.length > 1 && <ScopeSelect testId="reviews-scope" shops={shops} scope={scope} onScope={setScope} />}
      </div>
      <Freshness shops={shown} summary={summary} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <section className="card flex flex-wrap items-center gap-x-8 gap-y-4 p-5">
          <div className="flex flex-col items-start gap-1">
            <span data-testid="reviews-average" className="font-display text-[52px] leading-none font-bold text-cobalt tabular-nums">
              {figures.average === null ? '–' : formatAverage(figures.average)}
            </span>
            <Stars rating={figures.average ?? 0} size={18} />
            <span data-testid="reviews-total" className="text-[13px] text-muted">
              {t.total(figures.total)}
            </span>
          </div>
          <div role="group" aria-label={t.filterStars} className="flex min-w-[240px] flex-1 flex-col gap-0.5">
            {STARS.map((n) => {
              const on = stars.includes(n);
              const share = figures.total ? figures.byStar[n]! / figures.total : 0;
              return (
                <button
                  key={n}
                  type="button"
                  data-testid={`reviews-star-${n}`}
                  aria-pressed={on}
                  aria-label={t.starCount(n, figures.byStar[n]!)}
                  onClick={() => setStars((s) => (on ? s.filter((x) => x !== n) : [...s, n]))}
                  className={`flex min-h-7 items-center gap-2.5 rounded-full px-2.5 text-[13px] font-semibold tabular-nums transition-colors duration-[var(--dur-fast)] ${on ? 'bg-cobalt-tint text-cobalt' : 'text-quiet hover:bg-paper'}`}
                >
                  <span className="w-7 text-left">{n} ★</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-line-soft">
                    <span className="block h-full rounded-full bg-cobalt" style={{ width: `${share * 100}%` }} />
                  </span>
                  <span className="w-10 text-right">{figures.byStar[n]}</span>
                </button>
              );
            })}
          </div>
        </section>
        <section className="card flex flex-col p-5">
          <h2 className="section-title mb-1.5">{t.byShop}</h2>
          <ul className="flex flex-col">
            {shown.map((s) => {
              const f = ratingFigures(summary.counts.filter((c) => c.shopId === s.id));
              return (
                <li key={s.id} data-testid={`reviews-shop-${s.displayName}`} className="flex min-h-9 items-center gap-2.5 border-b border-line-soft text-sm last:border-0">
                  <PlatformBadge platform={s.platform} size="xs" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{s.displayName}</span>
                  {f.unanswered > 0 && <span className={`pill ${f.lowUnanswered > 0 ? 'bg-lacquer-tint text-lacquer' : 'bg-turmeric-tint text-turmeric'}`}>{t.unanswered(f.unanswered)}</span>}
                  <span className="w-16 text-right text-[13px] text-muted tabular-nums">{t.count(f.total)}</span>
                  <span className="w-10 text-right font-bold text-cobalt tabular-nums">{f.average === null ? '–' : formatAverage(f.average)}</span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <SegmentedControl testId="reviews-answered" ariaLabel={t.filterAnswered} value={answered} options={ANSWERED} onChange={setAnswered} />
        {figures.lowUnanswered > 0 && (
          <button
            type="button"
            data-testid="reviews-low"
            aria-pressed={showsLow}
            onClick={() => {
              setStars(showsLow ? [] : lowStars);
              setAnswered(showsLow ? 'all' : 'no');
            }}
            className={`inline-flex min-h-9 items-center rounded-full border px-3.5 text-[13.5px] font-semibold transition-colors duration-[var(--dur-fast)] ${
              showsLow ? 'border-lacquer bg-lacquer text-white' : 'border-lacquer-line bg-lacquer-tint text-lacquer hover:border-lacquer/50'
            }`}
          >
            {t.low(figures.lowUnanswered)}
          </button>
        )}
        <span className="text-[13px] text-muted">{t.readOnly}</span>
      </div>

      {reviews && reviews.length >= REVIEWS_PAGE_LIMIT && (
        <p role="status" className="rounded-xl border border-turmeric-line bg-turmeric-tint px-4 py-2.5 text-[13.5px] text-turmeric">
          {t.truncated(REVIEWS_PAGE_LIMIT)}
        </p>
      )}
      <ul data-testid="reviews-list" className="card divide-y divide-line-soft">
        {reviews?.length === 0 && <li className="p-6 text-muted">{figures.total === 0 ? t.empty : t.emptyFiltered}</li>}
        {reviews?.map((r) => {
          const shop = shopById.get(r.shopId);
          return (
            <li key={`${r.shopId}|${r.platformOrderId}|${r.platformProductId}`} data-testid={`review-${r.platformOrderId}`} className="flex flex-col gap-1.5 px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Stars rating={r.rating} />
                {shop && (
                  <button type="button" onClick={() => onOpenShop?.(shop.id)} title={t.openShop} className="flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-cobalt hover:underline">
                    <PlatformBadge platform={shop.platform} size="xs" />
                    <span className="truncate">{shop.displayName}</span>
                  </button>
                )}
                <span className={`pill ${r.replied ? 'bg-line-soft text-quiet' : r.rating <= LOW_STARS ? 'bg-lacquer-tint text-lacquer' : 'bg-turmeric-tint text-turmeric'}`}>{r.replied ? t.replied : t.notReplied}</span>
                <time dateTime={r.createdAt} title={formatDateTime(r.createdAt)} className="ml-auto text-xs text-muted tabular-nums">
                  {formatWhen(r.createdAt)}
                </time>
              </div>
              {r.comment ? <p className="max-w-[80ch] text-[15px] whitespace-pre-line [overflow-wrap:anywhere]">{r.comment}</p> : <p className="text-sm text-muted">{t.noComment}</p>}
              <p className="flex min-w-0 gap-3 text-[13px] text-muted">
                <span className="min-w-0 truncate" title={r.productName}>
                  {r.productName}
                </span>
                <span className="shrink-0 font-mono text-xs leading-5">#{r.platformOrderId}</span>
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** How current the ratings are, and which shops have none ShopDesk can read. */
function Freshness({ shops, summary }: { shops: Shop[]; summary: ReviewSummary }) {
  const reads = new Map(summary.reads.map((r) => [r.shopId, r]));
  const known = shops.flatMap((s) => reads.get(s.id)?.syncedAt ?? []);
  const never = shops.filter((s) => !reads.has(s.id));
  return (
    <p data-testid="reviews-freshness" className="-mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
      {known.length > 0 && <span>{vi.orders.freshness.updated(formatWhen(known.reduce((a, b) => (a < b ? a : b))))}</span>}
      {never.length > 0 && <span className="font-semibold text-turmeric">{t.never(never.map((s) => shopLabel(s, shops)).join(', '))}</span>}
    </p>
  );
}
