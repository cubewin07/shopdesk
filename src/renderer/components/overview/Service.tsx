import type { ReactNode } from 'react';
import type { OverviewReport } from '../../../core/stats/overview';
import type { Shop } from '../../../core/domain';
import type { RatingFigures, ReplyFigures } from '../../../core/stats/sources';
import { vi } from '../../i18n/vi';
import type { CareSection } from '../reviews/ReviewsView';
import { formatCount, formatPct, formatWait, vnDate } from './format';
import { List } from './List';

const t = vi.overview.service;

/** How buyers are looked after: how many got an answer, how long they waited, and what they thought (overview-money design §2). */
export function Service({ report, shops, onOpenCare }: { report: OverviewReport; shops: Shop[]; onOpenCare: (section: CareSection) => void }) {
  const { replies, ratings } = report.service;
  /** Shops that are not in a figure, so it never passes for all of them. */
  const without = (ids: readonly string[] = []) => {
    const names = ids.flatMap((id) => shops.find((s) => s.id === id)?.displayName ?? []);
    return names.length > 0 ? t.without(names.join(', ')) : null;
  };
  const details = (
    <button type="button" aria-label={t.detailsLabel} onClick={() => onOpenCare('replies')} className="rounded text-[14px] font-semibold underline decoration-control underline-offset-4 hover:text-cobalt hover:decoration-cobalt">
      {t.details}
    </button>
  );
  return (
    <div data-testid="service" className="flex min-w-0 flex-col">
      <List title={t.title} aside={details} empty={replies || ratings ? null : t.unread}>
        <Replies r={replies} without={without(replies?.unread)} />
        <Ratings r={ratings} without={without(ratings?.unread)} />
      </List>
    </div>
  );
}

function Line({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <li data-testid={`service-${id}`} className="flex min-h-11 flex-wrap items-baseline justify-between gap-x-4 border-b border-line py-2.5">
      <span>{label}</span>
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-end gap-x-2 text-right tabular-nums">{children}</span>
    </li>
  );
}
const Sentence = ({ children }: { children: ReactNode }) => <li className="border-b border-line py-2.5 text-muted">{children}</li>;
const Aside = ({ children }: { children: ReactNode }) => <span className="text-[13.5px] text-muted">{children}</span>;

function Replies({ r, without }: { r: ReplyFigures | null; without: string | null }) {
  if (!r) return <Sentence>{t.noReplies}</Sentence>;
  const limits = [r.completeFrom ? t.repliesSince(vnDate(r.completeFrom)) : null, without].filter(Boolean).join(' ');
  if (r.asked === 0) return <Sentence>{[t.noneAsked, limits].filter(Boolean).join(' ')}</Sentence>;
  const by = (['claude', 'people'] as const).flatMap((who) => (r[who].medianMs === null ? [] : t.by[who](formatWait(r[who].medianMs))));
  return (
    <>
      <Line id="replied" label={t.replied}>
        <strong>{formatPct(r.answered / r.asked)}</strong>
        <Aside>{t.asked(formatCount(r.asked))}</Aside>
        {limits && <span className="w-full text-[13.5px] text-muted">{limits}</span>}
      </Line>
      {r.medianMs !== null && (
        <Line id="wait" label={t.wait}>
          <strong>{formatWait(r.medianMs)}</strong>
          {r.averageMs !== null && <Aside>{t.average(formatWait(r.averageMs))}</Aside>}
          {by.length > 0 && <span className="w-full text-[13.5px] text-muted">{by.join(', ')}</span>}
        </Line>
      )}
    </>
  );
}

function Ratings({ r, without }: { r: RatingFigures | null; without: string | null }) {
  if (!r) return <Sentence>{t.noRatings}</Sentence>;
  const since = r.completeFrom ? t.since(vnDate(r.completeFrom)) : null;
  if (r.count === 0 || r.average === null) return <Sentence>{[t.noneRated, since, without].filter(Boolean).join(' ')}</Sentence>;
  return (
    <li data-testid="service-rating" className="flex flex-col gap-2.5 border-b border-line py-2.5">
      <span className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span>{t.rating}</span>
        <span className="flex flex-wrap items-baseline justify-end gap-x-2 tabular-nums">
          <strong>{`${r.average.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ★`}</strong>
          <Aside>{[`${t.ratings(formatCount(r.count))}${since || without ? '.' : ''}`, since, without].filter(Boolean).join(' ')}</Aside>
        </span>
      </span>
      <ul className="grid grid-cols-5 gap-3">
        {([5, 4, 3, 2, 1] as const).map((star) => {
          const n = r.stars[star - 1]!;
          return (
            <li key={star} aria-label={t.star(star, formatCount(n))} className="flex flex-col gap-1 text-[13px]">
              <span aria-hidden="true" className="h-1.5 rounded-full bg-line-soft">
                <span className="block h-full rounded-full bg-cobalt" style={{ width: `${(n / r.count) * 100}%` }} />
              </span>
              <span aria-hidden="true" className="flex justify-between text-muted tabular-nums">
                <span>{star} ★</span>
                <span className={n > 0 ? 'font-semibold text-ink' : ''}>{formatCount(n)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </li>
  );
}
