import { useState, type ReactNode } from 'react';
import type { OrderStatus } from '../../../connectors/types';
import type { Shop } from '../../../core/domain';
import { OVERVIEW_PERIODS, type OverviewPeriod, type OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { useOverview } from '../../state/useOverview';
import type { TabId } from '../PageNav';
import { PlatformBadge } from '../PlatformBadge';
import { SegmentedControl } from '../ui/SegmentedControl';
import { DayBoard } from './DayBoard';
import { formatCount, vnLongDate, vnTime } from './format';
import { salesOf } from './sales';

const t = vi.overview;
const PERIOD_OPTIONS = OVERVIEW_PERIODS.map((value) => ({ value, label: t.periods[value] }));

interface Props {
  shops: Shop[];
  onOpenTab: (tab: TabId) => void;
  onOpenOrders: (status: OrderStatus) => void;
  onOpenShop: (shopId: string) => void;
}

/** Every shop at once: what was sold, what is waiting, how the day went, what is running out (spec §6.8). */
export function OverviewView({ shops, onOpenTab, onOpenOrders, onOpenShop }: Props) {
  const [period, setPeriod] = useState<OverviewPeriod>('today');
  const { report, loading, failed } = useOverview(period);
  return (
    <div data-testid="overview" className="mx-auto flex w-full max-w-[1320px] flex-col px-10 pt-7 pb-12 max-xl:px-7">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h1 className="sr-only">{vi.tabs.overview}</h1>
        <p className="font-semibold text-quiet">
          {report && (
            <>
              <span className="inline-block first-letter:uppercase">{vnLongDate(report.generatedAt)}</span>
              <span className="font-normal text-muted">, {t.updated(vnTime(report.generatedAt))}</span>
            </>
          )}
        </p>
        <SegmentedControl testId="overview-period" ariaLabel={t.periodLabel} value={period} options={PERIOD_OPTIONS} onChange={setPeriod} />
      </header>
      {failed && (
        <p role="alert" className="card mt-4 border-lacquer-line bg-lacquer-tint px-5 py-4 font-semibold text-lacquer">
          {t.failed}
        </p>
      )}
      {report && (
        <div aria-busy={loading} className={`transition-opacity duration-[var(--dur-med)] ${loading ? 'opacity-60' : ''}`}>
          <div className="mt-5 grid grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)] items-start gap-x-14 gap-y-6 max-xl:gap-x-8">
            <SalesWords report={report} shops={shops} />
            <Todo todo={report.todo} onOpenTab={onOpenTab} onOpenOrders={onOpenOrders} />
          </div>
          <div className="mt-9">
            <DayBoard report={report} shops={shops} onOpenShop={onOpenShop} />
          </div>
          <div className="mt-10 grid grid-cols-2 items-start gap-x-14 gap-y-8 max-lg:grid-cols-1">
            <TopProducts report={report} />
            <Stock report={report} shops={shops} />
          </div>
        </div>
      )}
    </div>
  );
}

function SalesWords({ report, shops }: { report: OverviewReport; shops: Shop[] }) {
  const s = salesOf(report, shops);
  return (
    <section aria-label={t.board.columns.revenue}>
      <p data-testid="overview-revenue" className={`font-display leading-[1.08] font-bold tracking-tight text-balance text-cobalt ${s.money ? 'text-[60px] whitespace-nowrap max-xl:text-[48px]' : 'text-[42px] max-xl:text-[34px]'}`}>
        {s.headline}
      </p>
      <p className="mt-2 max-w-[56ch] text-[16.5px] leading-relaxed text-quiet">
        {s.detail}{' '}
        {s.change && (
          <span data-testid="overview-change">
            <strong className={`font-bold ${s.change.tone === 'up' ? 'text-jade' : s.change.tone === 'down' ? 'text-lacquer' : ''}`}>{s.change.text}</strong>
            {s.change.than}
          </span>
        )}{' '}
        {s.lost}
      </p>
      <p data-testid="overview-coverage" className="mt-2 max-w-[70ch] text-[13.5px] leading-relaxed text-muted">
        {s.missing && <span className="font-semibold text-turmeric">{s.missing} </span>}
        {s.money && t.sales.rule}
      </p>
    </section>
  );
}

/** Only what is really waiting, each the way to where it is done. Nothing waiting is said in words, not as zeros. */
function Todo({ todo, onOpenTab, onOpenOrders }: { todo: OverviewReport['todo']; onOpenTab: Props['onOpenTab']; onOpenOrders: Props['onOpenOrders'] }) {
  const items = [
    { id: 'waitingOwner', n: todo.waitingOwner, urgent: true, open: () => onOpenTab('approvals') },
    { id: 'cancelRequested', n: todo.cancelRequested, urgent: true, open: () => onOpenOrders('cancel_requested') },
    { id: 'needsReply', n: todo.needsReply, urgent: false, open: () => onOpenTab('inbox') },
    { id: 'toShip', n: todo.toShip, urgent: false, open: () => onOpenOrders('to_ship') },
  ] as const;
  const waiting = items.filter((it) => it.n > 0);
  if (waiting.length === 0) {
    return (
      <p data-testid="todo-none" className="flex items-center gap-3 border-y border-line py-3.5 font-semibold text-jade">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9.2" />
          <path d="m8.2 12.3 2.6 2.6 5-5.4" />
        </svg>
        {t.todo.none}
      </p>
    );
  }
  return (
    <ul aria-label={t.todo.label} className="border-t border-line">
      {waiting.map((it) => (
        <li key={it.id} className="border-b border-line">
          <button type="button" data-testid={`todo-${it.id}`} onClick={it.open} className="group flex min-h-[50px] w-full items-center gap-3.5 py-1 text-left font-semibold transition-colors duration-[var(--dur-fast)] hover:text-cobalt">
            <span className={`min-w-[44px] text-right font-display text-[30px] leading-none font-bold ${it.urgent ? 'text-lacquer' : 'text-cobalt'}`}>{formatCount(it.n)}</span>
            <span className="flex min-w-0 flex-1 flex-col">
              {t.todo[it.id]}
              {it.id === 'toShip' && todo.toShipOnPlatform > 0 && <span className="text-[13px] font-normal text-muted">{t.todo.onPlatform(todo.toShipOnPlatform)}</span>}
            </span>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="mr-1 text-control transition-transform duration-[var(--dur-fast)] group-hover:translate-x-0.5 group-hover:text-cobalt">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        </li>
      ))}
    </ul>
  );
}

function List({ title, empty, children }: { title: string; empty: string | null; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="section-title">{title}</h2>
      {empty ? <p className="border-t border-line pt-3 text-muted">{empty}</p> : <ul className="border-t border-line">{children}</ul>}
    </section>
  );
}

const readsOrders = (r: OverviewReport) => r.shops.some((s) => s.source === 'orders');

function TopProducts({ report }: { report: OverviewReport }) {
  const best = report.topProducts.units[0]?.units ?? 0;
  return (
    <List title={t.top.title} empty={report.topProducts.units.length > 0 ? null : readsOrders(report) ? t.top.empty : t.top.unread}>
      {report.topProducts.units.map((p) => (
        <li key={p.name} data-testid="top-product" className="flex min-h-11 items-center gap-4 border-b border-line">
          <span className="min-w-0 flex-1 truncate" title={p.name}>{p.name}</span>
          <span aria-hidden="true" className="h-2.5 w-[120px] shrink-0 rounded-full bg-line-soft">
            <span className="block h-full rounded-full bg-cobalt" style={{ width: `${(p.units / best) * 100}%` }} />
          </span>
          <span className="w-10 shrink-0 text-right font-bold tabular-nums">
            {formatCount(p.units)}
           
          </span>
        </li>
      ))}
    </List>
  );
}

function Stock({ report, shops }: { report: OverviewReport; shops: Shop[] }) {
  const { low, lowTotal, outOfStock, variants } = report.stock;
  const empty = low.length > 0 ? null : variants === 0 ? t.stock.noProducts : readsOrders(report) ? t.stock.empty : t.stock.unread;
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <List title={t.stock.title} empty={empty}>
        {low.map((v) => {
          const shop = shops.find((s) => s.id === v.shopId);
          return (
            <li key={`${v.shopId}|${v.product}|${v.variant}`} data-testid="low-stock" className="flex min-h-11 items-center gap-3 border-b border-line py-1.5">
              {shop && <PlatformBadge platform={shop.platform} />}
              <span className="flex min-w-0 flex-1 flex-col leading-snug">
                <span className="truncate" title={v.product}>
                  {v.product}
                  {v.variant && <span className="text-muted">, {v.variant}</span>}
                </span>
                {shop && <span className="truncate text-[13px] text-muted">{shop.displayName}</span>}
              </span>
              <span className={`shrink-0 font-bold tabular-nums ${v.stock === 0 ? 'text-lacquer' : 'text-turmeric'}`}>{v.stock === 0 ? t.stock.out : t.stock.left(v.stock)}</span>
            </li>
          );
        })}
      </List>
      {(lowTotal > low.length || outOfStock > 0) && (
        <p className="text-[13.5px] text-muted">
          {lowTotal > low.length && `${t.stock.more(lowTotal - low.length)} `}
          {outOfStock > 0 && t.stock.outTotal(formatCount(outOfStock))}
        </p>
      )}
    </div>
  );
}
