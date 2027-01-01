import type { ReactNode } from 'react';
import type { OverviewPoint, OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { Baseline, ColumnChart, useColumnSpot } from './ColumnChart';
import { metricName, metricOf, sayMetric, shortMetric, type Metric } from './metric';
import { slotMarks, slotName, unknownPart, type Unit } from './slots';

const t = vi.overview.board;

/** Without a sale in this period or the one before there is nothing to draw. */
export const hasSalesChart = (r: OverviewReport): boolean => r.series.points.some((p) => (p.revenue ?? 0) > 0 || (p.previousRevenue ?? 0) > 0);

/** One figure over time, beside the period before: sales, unless another is chosen. */
export function SalesChart({ report, metric, bucket }: { report: OverviewReport; metric: Metric; /** Picks days, weeks or months. */ bucket: ReactNode }) {
  const { points, unit } = report.series;
  const { spot, setSpot, group } = useColumnSpot(points.length);
  const { kind } = report.period;
  const title = `${metricName(metric)} ${t.by[unit]}`;
  const pointed = spot === null ? undefined : points[spot];
  return (
    <section {...group} aria-label={`${title}. ${t.keys}`} data-testid="sales-chart" className="flex flex-1 flex-col gap-1 rounded-lg">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4">
        <h2 className="part-title">{title}</h2>
        {bucket}
      </div>
      <div className="mb-1 flex min-h-5 flex-wrap items-baseline justify-between gap-x-5 text-note text-muted">
        <span role="status" data-testid="sales-readout" className={pointed ? 'font-semibold text-ink' : ''}>
          {pointed ? readout(pointed, metric, unit, report) : best(points, metric, unit)}
        </span>
        {points.some((p) => p.before !== null) && (
          <span className="flex items-center gap-4">
            <Key className="h-2.5 w-2.5 rounded-[3px] bg-cobalt">{kind === 'custom' ? t.now : vi.overview.periods[kind]}</Key>
            <Key className="h-0.5 w-3.5 bg-sky">{t.previous[kind]}</Key>
          </span>
        )}
      </div>
      <ColumnChart
        testId="sales-slot"
        height={300}
        fill={420}
        format={shortMetric(metric)}
        columns={points.map((p) => ({ key: p.at, value: metricOf(p.totals, metric), before: metricOf(p.before, metric) }))}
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

function readout(p: OverviewPoint, metric: Metric, unit: Unit, report: OverviewReport): string {
  const n = metricOf(p.totals, metric);
  const before = metricOf(p.before, metric);
  const known = n === null ? t.ordersIn(0) : metric === 'revenue' ? `${sayMetric(metric, n)}, ${t.ordersIn(p.orders ?? 0)}` : sayMetric(metric, n);
  const now = p.at > report.generatedAt ? t.later : p.totals === null ? t.noOrders : known;
  return `${slotName(unit, p)}: ${now}${before === null ? '' : `. ${t.previous[report.period.kind]}: ${sayMetric(metric, before)}`}`;
}

/** What the line above the chart says while no column is pointed at. */
function best(points: OverviewPoint[], metric: Metric, unit: Unit): string {
  const size = (p: OverviewPoint) => metricOf(p.totals, metric) ?? 0;
  const top = points.reduce<OverviewPoint | null>((a, p) => (size(p) > (a ? size(a) : 0) ? p : a), null);
  return top ? (metric === 'revenue' ? t.best : t.most)[unit](slotName(unit, top), sayMetric(metric, size(top))) : '';
}
