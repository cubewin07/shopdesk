import { useState, type KeyboardEvent } from 'react';
import type { OverviewPeriod, OverviewPoint, OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { axisTop, formatShort, formatVnd, vnDate, vnHour } from './format';

const t = vi.overview.chart;

/** Which slots get a label under the axis: every third hour, every day of a week, every fifth day of a month. */
function axisLabel(unit: 'hour' | 'day', p: OverviewPoint, i: number, n: number): string | null {
  if (unit === 'hour') return i % 3 === 0 ? `${vnHour(p.at)}h` : null;
  return n <= 7 || (n - 1 - i) % 5 === 0 ? vnDate(p.at) : null;
}

const slotName = (unit: 'hour' | 'day', p: OverviewPoint) => (unit === 'hour' ? t.hours(vnHour(p.at)) : vnDate(p.at));

/** Columns for this period; a short line on each slot marks the period before. */
export function RevenueChart({ series, period }: { series: OverviewReport['series']; period: OverviewPeriod }) {
  const [active, setActive] = useState<number | null>(null);
  const { points, unit } = series;
  const max = axisTop(Math.max(0, ...points.flatMap((p) => [p.revenue ?? 0, p.previousRevenue ?? 0])));
  const compared = points.some((p) => p.previousRevenue !== null);
  const pct = (v: number) => (max ? (v / max) * 100 : 0);
  const shown = active === null ? null : points[active];

  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (e.key === 'Escape') setActive(null);
    if (!step) return;
    e.preventDefault();
    setActive((cur) => Math.min(points.length - 1, Math.max(0, cur === null ? (step > 0 ? 0 : points.length - 1) : cur + step)));
  };

  return (
    <figure className="flex min-w-0 flex-col">
      <figcaption className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 text-[13px] text-muted">
        <span className="font-semibold">{t.label[unit]}</span>
        {compared && (
          <span className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px] bg-ink-soft" />
              {t.current[period]}
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-[2px] w-3.5 rounded-full bg-chart-before" />
              {t.previous[period]}
            </span>
          </span>
        )}
      </figcaption>

      <div
        role="group"
        tabIndex={0}
        aria-label={`${t.label[unit]}. ${t.keys}`}
        data-testid="revenue-chart"
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        onMouseLeave={() => setActive(null)}
        className="relative mt-3 rounded-lg pl-12"
      >
        <div className="relative h-[176px]">
          {(max ? [max, max / 2, 0] : [0]).map((v) => (
            <div key={v} aria-hidden="true" className="absolute inset-x-0 border-t border-line-soft" style={{ bottom: `${pct(v)}%` }}>
              <span className="absolute right-full mr-2.5 -translate-y-1/2 text-xs whitespace-nowrap text-muted tabular-nums">{formatShort(v)}</span>
            </div>
          ))}
          {max === 0 && <p className="absolute inset-0 flex items-center justify-center text-sm text-muted">{t.empty}</p>}
          <div className="absolute inset-0 flex">
            {points.map((p, i) => (
              <div
                key={p.at}
                data-testid={`chart-slot-${i}`}
                onMouseEnter={() => setActive(i)}
                className={`relative flex min-w-0 flex-1 items-end justify-center ${active === i ? 'bg-line-soft/70' : ''}`}
              >
                {(p.revenue ?? 0) > 0 && <div className="w-[62%] max-w-[24px] rounded-t-[4px] bg-ink-soft" style={{ height: `${pct(p.revenue!)}%` }} />}
                {(p.previousRevenue ?? 0) > 0 && <div className="absolute inset-x-[8%] h-[2px] rounded-full bg-chart-before ring-1 ring-sheet" style={{ bottom: `calc(${pct(p.previousRevenue!)}% - 1px)` }} />}
              </div>
            ))}
          </div>
          {shown && (
            <div
              role="status"
              data-testid="chart-tooltip"
              className="pointer-events-none absolute bottom-full z-10 mb-1 flex min-w-[168px] flex-col gap-0.5 rounded-lg bg-ink px-3 py-2 text-[13px] text-paper shadow-pop"
              style={active! < points.length / 2 ? { left: `${(active! / points.length) * 100}%` } : { right: `${((points.length - 1 - active!) / points.length) * 100}%` }}
            >
              <span className="text-rail-muted">{slotName(unit, shown)}</span>
              {shown.revenue !== null && (
                <span className="font-semibold">
                  {formatVnd(shown.revenue)}
                  <span className="font-normal text-rail-text"> ({t.orders(shown.orders ?? 0)})</span>
                </span>
              )}
              {shown.previousRevenue !== null && (
                <span className="text-rail-text">
                  {t.previous[period]}: {formatVnd(shown.previousRevenue)}
                </span>
              )}
            </div>
          )}
        </div>
        <div aria-hidden="true" className="flex h-6 items-end">
          {points.map((p, i) => (
            <span key={p.at} className="flex min-w-0 flex-1 justify-center overflow-visible text-xs whitespace-nowrap text-muted tabular-nums">
              {axisLabel(unit, p, i, points.length)}
            </span>
          ))}
        </div>
      </div>

      <table className="sr-only">
        <caption>{t.label[unit]}</caption>
        <thead>
          <tr>
            <th>{t.time[unit]}</th>
            <th>{t.current[period]}</th>
            {compared && <th>{t.previous[period]}</th>}
          </tr>
        </thead>
        <tbody>
          {points
            .filter((p) => p.revenue !== null)
            .map((p) => (
              <tr key={p.at}>
                <th>{slotName(unit, p)}</th>
                <td>
                  {formatVnd(p.revenue!)}, {t.orders(p.orders ?? 0)}
                </td>
                {compared && <td>{p.previousRevenue === null ? '' : formatVnd(p.previousRevenue)}</td>}
              </tr>
            ))}
        </tbody>
      </table>
    </figure>
  );
}
