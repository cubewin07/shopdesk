import { useState, type KeyboardEvent } from 'react';
import type { ReplyCount } from '../../../core/stats/replies';
import type { RepliesView } from '../../../shared/ipc';
import { vi } from '../../i18n/vi';
import { axisTop, formatCount, vnDate } from '../overview/format';
import { SegmentedControl } from '../ui/SegmentedControl';
import { formatWait } from '../overview/format';

const t = vi.care.time;
type By = 'hour' | 'columns';
/** An hour with fewer answers than this says little about how long buyers wait then. */
const ENOUGH_ANSWERS = 3;

interface Column {
  key: string;
  name: string;
  /** Under the column. */
  mark: string;
  /** Null for time still to come. */
  count: ReplyCount | null;
}

const monthOf = (at: string) => vnDate(at).split('/')[1]!;
function columnsOf(report: RepliesView): Column[] {
  const name = (at: string) => (report.bucket === 'week' ? t.week(vnDate(at)) : report.bucket === 'month' ? t.month(monthOf(at)) : vnDate(at));
  return report.columns.map((c) => ({ key: c.at, name: name(c.at), mark: report.bucket === 'month' ? `T${monthOf(c.at)}` : vnDate(c.at), count: c.count }));
}

/** When buyers ask: by hour of the day, or over the period. Each column says how they were answered. */
export function AskedChart({ report }: { report: RepliesView }) {
  const [chosen, setBy] = useState<By>('hour');
  const [spot, setSpot] = useState<number | null>(null);
  // One day has only its hours.
  const oneDay = report.bucket === 'hour';
  const by = oneDay ? 'hour' : chosen;
  const columns = by === 'hour' ? report.hours.map((count, h): Column => ({ key: String(h), name: t.hour(h), mark: `${h}h`, count })) : columnsOf(report);
  const top = axisTop(Math.max(1, ...columns.map((c) => c.count?.figures.asked ?? 0)));
  const every = Math.ceil(columns.length / 10);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return setSpot(null);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    setSpot((cur) => (cur === null ? (step > 0 ? 0 : columns.length - 1) : Math.min(columns.length - 1, Math.max(0, cur + step))));
  };
  const shown = spot === null ? undefined : columns[spot];

  return (
    <section className="flex flex-col gap-3">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="section-title">{t.title}</h2>
        {!oneDay && (
          <SegmentedControl<By>
            testId="asked-by"
            ariaLabel={t.title}
            value={by}
            options={[
              { value: 'hour', label: t.by.hour },
              { value: 'columns', label: t.by[report.bucket as 'day' | 'week' | 'month'] },
            ]}
            onChange={(v) => {
              setBy(v);
              setSpot(null);
            }}
          />
        )}
      </div>
      <p role="status" data-testid="asked-readout" className="min-h-6 text-[14.5px] font-semibold">
        {shown ? `${shown.name}: ${say(shown.count)}` : by === 'hour' ? slowest(columns) : null}
      </p>
      <div role="group" tabIndex={0} aria-label={`${t.title}. ${t.keys}`} data-testid="asked-chart" onKeyDown={onKeyDown} onBlur={() => setSpot(null)} onMouseLeave={() => setSpot(null)} className="rounded-lg">
        <div className="relative flex h-[132px] border-b-2 border-control/70">
          <span aria-hidden="true" className="absolute inset-x-0 top-4 border-t border-line-soft">
            <span className="absolute -top-2 left-0 bg-sheet pr-1.5 text-[11.5px] leading-4 text-muted tabular-nums">{formatCount(top)}</span>
          </span>
          {columns.map((c, i) => {
            const asked = c.count?.figures.asked ?? 0;
            return (
              <span key={c.key} data-testid={`asked-${i}`} onMouseEnter={() => setSpot(i)} className={`relative flex-1 ${spot === i ? 'bg-cobalt/8' : c.count ? '' : 'bg-paper'}`}>
                {asked > 0 && <span className="absolute bottom-0 left-1/2 w-[60%] max-w-[24px] -translate-x-1/2 rounded-t-[4px] bg-cobalt" style={{ height: `max(3px, ${(asked / top) * 116}px)` }} />}
              </span>
            );
          })}
        </div>
        <div aria-hidden="true" className="flex pt-1 text-[13px] text-muted tabular-nums">
          {columns.map((c, i) => (
            <span key={c.key} className="relative h-5 flex-1">
              {i % every === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{c.mark}</span>}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function say(count: ReplyCount | null): string {
  if (!count) return t.later;
  const f = count.figures;
  if (f.asked === 0) return t.asked(formatCount(0));
  return [t.asked(formatCount(f.asked)), t.replied(formatCount(f.answered)), f.medianMs !== null && vi.care.usually(formatWait(f.medianMs))].filter(Boolean).join(', ');
}

/** What the line above says while no column is pointed at. */
function slowest(columns: Column[]): string | null {
  const known = columns.flatMap((c) => (c.count && c.count.figures.answered >= ENOUGH_ANSWERS && c.count.figures.medianMs !== null ? [{ name: c.name, ms: c.count.figures.medianMs }] : []));
  if (known.length < 2) return null;
  const top = known.reduce((a, b) => (b.ms > a.ms ? b : a));
  return t.slowest(top.name, formatWait(top.ms));
}
