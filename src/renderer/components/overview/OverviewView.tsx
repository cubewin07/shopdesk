import { useState, type ReactNode } from 'react';
import type { OrderStatus } from '../../../connectors/types';
import type { Shop } from '../../../core/domain';
import { OVERVIEW_PERIODS, type OverviewPeriod, type OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { useOverview } from '../../state/useOverview';
import type { TabId } from '../PageNav';
import { PlatformBadge } from '../PlatformBadge';
import { SegmentedControl } from '../ui/SegmentedControl';
import { change, formatCount, formatShort, formatVnd, vnLongDate, vnTime } from './format';
import { RevenueChart } from './RevenueChart';
import { ShopTable } from './ShopTable';

const t = vi.overview;
const PERIOD_OPTIONS = OVERVIEW_PERIODS.map((value) => ({ value, label: t.periods[value] }));

interface Props {
  shops: Shop[];
  onOpenTab: (tab: TabId) => void;
  onOpenOrders: (status: OrderStatus) => void;
  onOpenShop: (shopId: string) => void;
}

/** Every shop at once: what is waiting, what was sold, where, and what is running out (spec §6.8). */
export function OverviewView({ shops, onOpenTab, onOpenOrders, onOpenShop }: Props) {
  const [period, setPeriod] = useState<OverviewPeriod>('today');
  const { report, loading, failed } = useOverview(period);
  return (
    <div data-testid="overview" className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-8 pt-7 pb-10 max-xl:px-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="font-display text-3xl font-bold tracking-tight">{vi.tabs.overview}</h1>
          {report && (
            <p className="text-sm text-muted">
              <span className="inline-block first-letter:uppercase">{vnLongDate(report.generatedAt)}</span>. {t.updated(vnTime(report.generatedAt))}
            </p>
          )}
        </div>
        <SegmentedControl testId="overview-period" ariaLabel={t.periodLabel} value={period} options={PERIOD_OPTIONS} onChange={setPeriod} />
      </header>
      {failed && (
        <p role="alert" className="card px-5 py-4 font-semibold text-lacquer">
          {t.failed}
        </p>
      )}
      {report && (
        <div aria-busy={loading} className={`flex flex-col gap-6 transition-opacity duration-[var(--dur-med)] ${loading ? 'opacity-60' : ''}`}>
          <Todo todo={report.todo} onOpenTab={onOpenTab} onOpenOrders={onOpenOrders} />
          <Money report={report} shops={shops} />
          <section className="flex flex-col gap-3">
            <h2 className="section-title">{t.shops.title}</h2>
            <ShopTable rows={report.shops} shops={shops} onOpenShop={onOpenShop} />
          </section>
          <div className="grid grid-cols-2 items-start gap-x-10 gap-y-6 max-lg:grid-cols-1">
            <TopProducts report={report} />
            <Stock report={report} shops={shops} />
          </div>
        </div>
      )}
    </div>
  );
}

/** Four counters, each the way to the page where that work is done. A counter at zero goes quiet. */
function Todo({ todo, onOpenTab, onOpenOrders }: { todo: OverviewReport['todo']; onOpenTab: Props['onOpenTab']; onOpenOrders: Props['onOpenOrders'] }) {
  const items = [
    { id: 'needsReply', n: todo.needsReply, open: () => onOpenTab('inbox') },
    { id: 'waitingOwner', n: todo.waitingOwner, urgent: true, open: () => onOpenTab('approvals') },
    { id: 'toShip', n: todo.toShip, open: () => onOpenOrders('to_ship'), hint: todo.toShipOnPlatform > 0 ? t.todo.onPlatform(todo.toShipOnPlatform) : undefined },
    { id: 'cancelRequested', n: todo.cancelRequested, urgent: true, open: () => onOpenOrders('cancel_requested') },
  ] as const;
  return (
    <section aria-label={t.todo.label} className="card grid grid-cols-4 divide-x divide-line overflow-hidden">
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          data-testid={`todo-${it.id}`}
          onClick={it.open}
          className="flex min-w-0 flex-col items-start gap-0.5 px-5 py-3.5 text-left transition-colors duration-[var(--dur-fast)] hover:bg-white focus-visible:-outline-offset-2"
        >
          <span className={`font-display text-[28px] leading-none font-bold ${it.n === 0 ? 'text-rail-muted' : 'urgent' in it ? 'text-lacquer' : 'text-ink'}`}>{formatCount(it.n)}</span>
          <span className={`text-[14.5px] ${it.n === 0 ? 'text-muted' : 'font-semibold'}`}>{t.todo[it.id]}</span>
          {'hint' in it && it.hint && <span className="text-[13px] text-muted">{it.hint}</span>}
        </button>
      ))}
    </section>
  );
}

function Money({ report, shops }: { report: OverviewReport; shops: Shop[] }) {
  const counted = report.shops.filter((s) => s.source === 'orders');
  const missing = report.shops.filter((s) => s.source !== 'orders').flatMap((r) => shops.find((s) => s.id === r.shopId)?.displayName ?? []);
  const { totals } = report;
  const known = counted.length > 0;
  const facts = [
    [t.facts.orders, formatCount(totals.orders)],
    [t.facts.averageOrder, totals.averageOrder === null ? '–' : formatVnd(totals.averageOrder)],
    [t.facts.units, formatCount(totals.units)],
    [t.facts.lost, `${formatCount(totals.cancelled)} / ${formatCount(totals.returned)}`],
  ] as const;
  return (
    <section aria-label={t.revenue} className="card grid grid-cols-[minmax(260px,1fr)_minmax(0,2.3fr)] gap-x-10 gap-y-6 px-6 py-5 max-xl:gap-x-7">
      <div className="flex flex-col">
        <h2 className="font-semibold text-muted">{t.revenue}</h2>
        <p data-testid="overview-revenue" className={`mt-1 leading-tight font-bold tracking-tight whitespace-nowrap ${known ? 'text-[34px] max-xl:text-[30px]' : 'text-2xl text-muted'}`}>
          {known ? formatVnd(totals.revenue) : t.noData}
        </p>
        {known && <Comparison report={report} />}
        {known && (
          <dl className="mt-4 flex flex-col border-t border-line text-[14.5px]">
            {facts.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3 border-b border-line-soft py-1.5 last:border-b-0">
                <dt className="text-quiet">{label}</dt>
                <dd className="font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <RevenueChart series={report.series} period={report.period} />
      <p data-testid="overview-coverage" className="col-span-2 border-t border-line-soft pt-3 text-[13px] leading-relaxed text-muted">
        {missing.length > 0 && (
          <strong className="font-semibold text-turmeric">
            {known && `${t.covers(counted.length, report.shops.length)} `}
            {t.missing(new Intl.ListFormat('vi').format(missing))}{' '}
          </strong>
        )}
        {t.revenueHint}
      </p>
    </section>
  );
}

function Comparison({ report }: { report: OverviewReport }) {
  const than = t.before[report.period];
  if (!report.previous) return <p className="mt-1 text-sm text-muted">{t.notComparable}</p>;
  const c = change(report.totals.revenue, report.previous.revenue);
  if (c.direction === 'new') return <p className="mt-1 text-sm text-muted">{t.noneBefore(than)}</p>;
  if (c.direction === 'same') return <p className="mt-1 text-sm text-muted">{t.same(than)}</p>;
  const up = c.direction === 'up';
  return (
    <p data-testid="overview-change" className={`mt-1 flex items-center gap-1.5 text-sm font-semibold ${up ? 'text-jade' : 'text-lacquer'}`}>
      <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="currentColor" className="shrink-0">
        <path d={up ? 'M5 1l4.5 8h-9z' : 'M5 9L.5 1h9z'} />
      </svg>
      {up ? t.up(c.pct, than) : t.down(c.pct, than)}
    </p>
  );
}

function List({ title, empty, children }: { title: string; empty: string | null; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h2 className="section-title">{title}</h2>
      {empty ? <p className="border-t border-line pt-3 text-[14.5px] text-muted">{empty}</p> : <ul className="border-t border-line">{children}</ul>}
    </section>
  );
}

function TopProducts({ report }: { report: OverviewReport }) {
  return (
    <List title={t.top.title} empty={report.topProducts.length === 0 ? t.top.empty : null}>
      {report.topProducts.map((p) => (
        <li key={p.name} data-testid="top-product" className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
          <span className="min-w-0 truncate" title={p.name}>{p.name}</span>
          <span className="flex shrink-0 items-baseline gap-3 tabular-nums">
            {p.revenue !== null && <span className="text-[13.5px] text-muted">{formatShort(p.revenue)}</span>}
            <span className="font-semibold">{t.top.units(formatCount(p.units))}</span>
          </span>
        </li>
      ))}
    </List>
  );
}

function Stock({ report, shops }: { report: OverviewReport; shops: Shop[] }) {
  const { low, lowTotal, outOfStock } = report.stock;
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <List title={t.stock.title} empty={low.length > 0 ? null : report.stock.variants > 0 ? t.stock.empty : t.stock.noProducts}>
        {low.map((v) => {
          const shop = shops.find((s) => s.id === v.shopId);
          return (
            <li key={`${v.shopId}|${v.product}|${v.variant}`} data-testid="low-stock" className="flex items-center gap-3 border-b border-line py-2.5">
              {shop && <PlatformBadge platform={shop.platform} />}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate" title={v.product}>
                  {v.product}
                  {v.variant && <span className="text-muted"> ({v.variant})</span>}
                </span>
                {shop && <span className="truncate text-[13px] text-muted">{shop.displayName}</span>}
              </span>
              <span className={`shrink-0 font-semibold tabular-nums ${v.stock === 0 ? 'text-lacquer' : 'text-turmeric'}`}>{v.stock === 0 ? t.stock.out : t.stock.left(v.stock)}</span>
            </li>
          );
        })}
      </List>
      {(lowTotal > low.length || outOfStock > 0) && (
        <p className="text-[13px] text-muted">
          {lowTotal > low.length && `${t.stock.more(lowTotal - low.length)} `}
          {outOfStock > 0 && t.stock.outTotal(formatCount(outOfStock))}
        </p>
      )}
    </div>
  );
}
