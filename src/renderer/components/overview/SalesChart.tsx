import type { ReactNode } from 'react';
import type { OverviewPoint, OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { Baseline, ColumnChart, useColumnSpot } from './ColumnChart';
import { formatShort, formatVnd } from './format';
import { slotMarks, slotName, unknownPart, type Unit } from './slots';

const t = vi.overview.board;

/** Without a sale in this period or the one before there is nothing to draw. */
export const hasSalesChart = (r: OverviewReport): boolean => r.series.points.some((p) => (p.revenue ?? 0) > 0 || (p.previousRevenue ?? 0) > 0);

/** When the money came in, beside the period before. */
export function SalesChart({ report, bucket }: { report: OverviewReport; /** Picks days, weeks or months. */ bucket: ReactNode }) {
  const { points, unit } = report.series;
  const { spot, setSpot, group } = useColumnSpot(points.length);
  const { kind } = report.period;
  const pointed = spot === null ? undefined : points[spot];
  return (
    <section {...group} aria-label={`${t.sales[unit]}. ${t.keys}`} data-testid="sales-chart" className="flex flex-col gap-1 rounded-lg">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4">
        <h2 className="text-base font-semibold">{t.sales[unit]}</h2>
        {bucket}
      </div>
      <div className="mb-1 flex min-h-5 flex-wrap items-baseline justify-between gap-x-5 text-note text-muted">
        <span role="status" data-testid="sales-readout" className={pointed ? 'font-semibold text-ink' : ''}>
          {pointed ? readout(pointed, unit, report) : best(points, unit)}
        </span>
        {points.some((p) => p.previousRevenue !== null) && (
          <span className="flex items-center gap-4">
            <Key className="h-2.5 w-2.5 rounded-[3px] bg-cobalt">{kind === 'custom' ? t.now : vi.overview.periods[kind]}</Key>
            <Key className="h-0.5 w-4 rounded-full bg-sky">{t.previous[kind]}</Key>
          </span>
        )}
      </div>
      <ColumnChart
        testId="sales-slot"
        height={190}
        format={formatShort}
        columns={points.map((p) => ({ key: p.at, value: p.revenue, before: p.previousRevenue }))}
        marks={slotMarks(points, unit)}
        spot={spot}
        onSpot={setSpot}
      >
        <Baseline unknown={unknownPart(points.map((p) => p.revenue))} />
      </ColumnChart>
    </section>
  );
}

function Key({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className={className} />
      {children}
    </span>
  );
}

function readout(p: OverviewPoint, unit: Unit, report: OverviewReport): string {
  const now = p.at > report.generatedAt ? t.later : p.revenue === null ? t.noOrders : `${formatVnd(p.revenue)}, ${t.ordersIn(p.orders ?? 0)}`;
  return `${slotName(unit, p)}: ${now}${p.previousRevenue === null ? '' : `. ${t.previous[report.period.kind]}: ${formatVnd(p.previousRevenue)}`}`;
}

/** What the line above the chart says while no column is pointed at. */
function best(points: OverviewPoint[], unit: Unit): string {
  const top = points.reduce<OverviewPoint | null>((a, p) => ((p.revenue ?? 0) > (a?.revenue ?? 0) ? p : a), null);
  return top ? t.best[unit](slotName(unit, top), formatVnd(top.revenue!)) : '';
}
