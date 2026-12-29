import { useRef, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { ReviewFilter, ReviewSummary, StoredReview } from '../../../core/reviews/reviews-store';
import type { ComplaintKind } from '../../../core/stats/topic-names';
import { vi } from '../../i18n/vi';
import { useReviews, useReviewSummary } from '../../state/useReviews';
import { useBadlyRated, useComplaints, useServiceSettings } from '../../state/useService';
import { formatDateTime, formatWhen } from '../orders/format';
import { formatCount } from '../overview/format';
import { List, ShareBar } from '../overview/List';
import { PlatformBadge } from '../PlatformBadge';
import { shopLabel } from '../shop-display';
import { ExportButton } from '../ui/ExportButtons';
import { SegmentedControl } from '../ui/SegmentedControl';
import { formatAverage, LOW_STARS, ratingFigures, STARS } from './figures';
import { duringOf, type CarePeriod } from './period';
import type { CarePartProps } from './part';
import { Stars } from './Stars';

/** The most the list loads at once (the IPC maximum). */
export const REVIEWS_PAGE_LIMIT = 500;

const t = vi.reviews;
type Answered = 'all' | 'no' | 'yes';
const ANSWERED = (['all', 'no', 'yes'] as const).map((value) => ({ value, label: t.answered[value] }));
const LOW = STARS.filter((n) => n <= LOW_STARS);
/** The period that shows exactly the days a product was judged by. */
const JUDGED: Record<number, CarePeriod> = { 7: { kind: '7d' }, 30: { kind: '30d' }, 90: { kind: '90d' } };

/** What the list below shows because the owner pressed a count. */
type Behind = { complaint: ComplaintKind } | { product: string; name: string };

export function RatingsPart({ shops, allShops, period, onPeriod, onOpenShop }: CarePartProps) {
  const [stars, setStars] = useState<number[]>([]);
  const [answered, setAnswered] = useState<Answered>('all');
  const [behind, setBehind] = useState<Behind | null>(null);
  const listRef = useRef<HTMLElement>(null);
  const during = duringOf(period);
  const summary = useReviewSummary(during);
  const complaints = useComplaints(during);
  const bad = useBadlyRated();
  const days = useServiceSettings()?.ratingDays;
  const ids = new Set(shops.map((s) => s.id));
  const filter: ReviewFilter = {
    ...during,
    limit: REVIEWS_PAGE_LIMIT,
    ...(shops.length < allShops.length && { shopIds: [...ids] }),
    ...(stars.length > 0 && { ratings: stars }),
    ...(answered !== 'all' && { replied: answered === 'yes' }),
    ...(behind && ('complaint' in behind ? { complaint: behind.complaint } : { product: behind.product })),
  };
  const reviews = useReviews(filter);
  if (!summary) return null;

  const figures = ratingFigures(summary.counts.filter((c) => ids.has(c.shopId)));
  const showsLow = answered === 'no' && stars.length === LOW.length && LOW.every((n) => stars.includes(n));
  const show = (what: Behind, low: number[]) => {
    setBehind(what);
    setStars(low);
    setAnswered('all');
    listRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  };
  const byKind = new Map<ComplaintKind, number>();
  for (const c of complaints ?? []) if (ids.has(c.shopId)) byKind.set(c.complaint, (byKind.get(c.complaint) ?? 0) + c.count);
  // "Không nói rõ" says the least, so it comes last whatever its size.
  const kinds = [...byKind].sort((a, b) => Number(a[0] === 'other') - Number(b[0] === 'other') || b[1] - a[1]);
  const most = Math.max(1, ...kinds.map(([, n]) => n));
  const badHere = (bad ?? []).filter((p) => p.shopIds.some((id) => ids.has(id)));

  return (
    <>
      <Freshness shops={shops} summary={summary} from={during.from} />

      <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-x-14 gap-y-8 max-xl:grid-cols-1">
        <section className="flex flex-wrap items-center gap-x-8 gap-y-4">
          <div className="flex flex-col items-start gap-1">
            <span data-testid="reviews-average" className="font-display text-[60px] leading-none font-bold text-cobalt tabular-nums">
              {figures.average === null ? '–' : formatAverage(figures.average)}
            </span>
            {figures.average !== null && <Stars rating={figures.average} size={18} />}
            <span data-testid="reviews-total" className="text-[13.5px] text-muted">
              {t.total(figures.total, vi.care.during[period.kind])}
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
                  <span className="w-10 text-right">{formatCount(figures.byStar[n]!)}</span>
                </button>
              );
            })}
          </div>
        </section>
        <List title={t.byShop} empty={null}>
          {shops.map((s) => {
            const f = ratingFigures(summary.counts.filter((c) => c.shopId === s.id));
            return (
              <li key={s.id} data-testid={`reviews-shop-${s.displayName}`} className="flex min-h-11 items-center gap-2.5 border-b border-line">
                <PlatformBadge platform={s.platform} />
                <span className="min-w-0 flex-1 truncate">{s.displayName}</span>
                {f.unanswered > 0 && <span className={`pill ${f.lowUnanswered > 0 ? 'bg-lacquer-tint text-lacquer' : 'bg-turmeric-tint text-turmeric'}`}>{t.unanswered(f.unanswered)}</span>}
                <span className="w-16 text-right text-[13.5px] text-muted tabular-nums">{t.count(f.total)}</span>
                <span className="w-10 text-right font-bold text-cobalt tabular-nums">{f.average === null ? '–' : formatAverage(f.average)}</span>
              </li>
            );
          })}
        </List>
      </div>

      {badHere.length > 0 && (
        <div data-testid="bad-products">
          <List title={t.bad.title} empty={null}>
            {badHere.map((p) => (
              <li key={p.key} className="border-b border-line">
                <button
                  type="button"
                  data-testid={`bad-product-${p.name}`}
                  aria-pressed={behind !== null && 'product' in behind && behind.product === p.key}
                  onClick={() => {
                    show({ product: p.key, name: p.name }, LOW);
                    if (days) onPeriod(JUDGED[days]!);
                  }}
                  className="flex min-h-11 w-full items-center gap-4 py-1.5 text-left hover:text-cobalt"
                >
                  <span className="min-w-0 flex-1 truncate font-semibold" title={p.name}>
                    {p.name}
                  </span>
                  <span className="text-[13.5px] text-lacquer">{days && t.bad.counts(p.low, p.total, days)}</span>
                  <span className="w-14 text-right font-bold tabular-nums">{formatAverage(p.average)} ★</span>
                </button>
              </li>
            ))}
          </List>
        </div>
      )}

      {complaints && (
        <div data-testid="complaints" className="flex flex-col gap-2">
          <List title={t.complaints.title} empty={kinds.length === 0 ? t.complaints.none : null}>
            {kinds.map(([kind, n]) => (
              <li key={kind} className="border-b border-line">
                <button
                  type="button"
                  data-testid={`complaint-${kind}`}
                  aria-pressed={behind !== null && 'complaint' in behind && behind.complaint === kind}
                  onClick={() => show({ complaint: kind }, [])}
                  className="flex min-h-11 w-full items-center gap-4 py-1.5 text-left hover:text-cobalt"
                >
                  <span className={`min-w-0 flex-1 ${kind === 'other' ? 'text-muted' : ''}`}>{t.complaints.kinds[kind]}</span>
                  <ShareBar share={n / most} />
                  <span className="w-10 text-right font-bold tabular-nums">{formatCount(n)}</span>
                </button>
              </li>
            ))}
          </List>
          {kinds.length > 0 && <p className="text-[13.5px] text-muted">{t.complaints.note}</p>}
        </div>
      )}

      <section ref={listRef} className="flex scroll-mt-4 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <h2 className="section-title">{behind ? t.listOf('complaint' in behind ? t.complaints.kinds[behind.complaint] : behind.name) : t.list}</h2>
          {behind && (
            <button
              type="button"
              data-testid="reviews-all"
              onClick={() => {
                setBehind(null);
                setStars([]);
              }}
              className="btn-secondary min-h-9"
            >
              {t.showAll}
            </button>
          )}
          <span className="ml-auto">
            <ExportButton request={{ what: 'reviews', filter }} />
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedControl testId="reviews-answered" ariaLabel={t.filterAnswered} value={answered} options={ANSWERED} onChange={setAnswered} />
          {figures.lowUnanswered > 0 && (
            <button
              type="button"
              data-testid="reviews-low"
              aria-pressed={showsLow}
              onClick={() => {
                setBehind(null);
                setStars(showsLow ? [] : LOW);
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
        <ul data-testid="reviews-list" className="divide-y divide-line border-y border-line">
          {reviews?.length === 0 && <li className="py-6 text-muted">{figures.total === 0 ? t.empty : t.emptyFiltered}</li>}
          {reviews?.map((r) => (
            <ReviewRow key={`${r.shopId}|${r.platformOrderId}|${r.platformProductId}`} review={r} shop={allShops.find((s) => s.id === r.shopId)} onOpenShop={onOpenShop} />
          ))}
        </ul>
      </section>
    </>
  );
}

function ReviewRow({ review: r, shop, onOpenShop }: { review: StoredReview; shop: Shop | undefined; onOpenShop?: (shopId: string) => void }) {
  return (
    <li data-testid={`review-${r.platformOrderId}`} className="flex flex-col gap-1.5 py-3.5">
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
}

/** How current the ratings are, from when older ones are missing, and which shops have none ShopDesk can read. */
function Freshness({ shops, summary, from }: { shops: Shop[]; summary: ReviewSummary; from: string }) {
  const reads = new Map(summary.reads.map((r) => [r.shopId, r]));
  const known = shops.flatMap((s) => reads.get(s.id)?.syncedAt ?? []);
  const never = shops.filter((s) => !reads.has(s.id));
  const cut = shops.filter((s) => (reads.get(s.id)?.completeFrom ?? '') > from);
  return (
    <p data-testid="reviews-freshness" className="-mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
      {known.length > 0 && <span>{vi.orders.freshness.updated(formatWhen(known.reduce((a, b) => (a < b ? a : b))))}</span>}
      {cut.map((s) => (
        <span key={s.id} className="font-semibold text-turmeric">
          {t.since(shopLabel(s, shops), new Date(reads.get(s.id)!.completeFrom).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }))}
        </span>
      ))}
      {never.length > 0 && <span className="font-semibold text-turmeric">{t.never(never.map((s) => shopLabel(s, shops)).join(', '))}</span>}
    </p>
  );
}
