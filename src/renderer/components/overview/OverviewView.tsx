import { useRef, useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { Bucket, PeriodSpec } from '../../../core/stats/period';
import { vi } from '../../i18n/vi';
import { useOverview } from '../../state/useOverview';
import type { StockSection } from '../stock/StockView';
import type { MoneySection } from '../money/MoneyView';
import type { OrdersStart } from '../orders/OrdersView';
import type { TabId } from '../PageNav';
import type { CareSection } from '../reviews/ReviewsView';
import type { ShopScope } from '../shop-scope';
import { Compare } from './Compare';
import { ExportReport } from '../ui/ExportButtons';
import { MoneyPath } from './MoneyPath';
import { PeriodPicker, periodName } from './PeriodPicker';
import { Products } from './Products';
import { FigureBand } from './FigureBand';
import type { Metric } from './metric';
import { hasSalesChart, SalesChart } from './SalesChart';
import { countedShops, ScopeBar, scopeName, scopeQuery, validScope } from './ScopeBar';
import { Service } from './Service';
import { ShopBoard } from './ShopBoard';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Stock } from './Stock';
import { Todo } from './Todo';
import { TONE, TONE_INK } from './tone';
import { WhereBar } from './WhereBar';
import { vnLongDate, vnTime } from './format';
import { readsOrders, salesOf, type Sales } from './sales';

const t = vi.overview;

/** Every row of the page stands on the same two columns. */
const ROW = 'grid grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)] items-start gap-x-14 gap-y-12 max-xl:gap-x-8';

interface Props {
  shops: Shop[];
  onOpenTab: (tab: TabId) => void;
  onOpenOrders: (filter: OrdersStart) => void;
  onOpenShop: (shopId: string) => void;
  onOpenMoney: (section: MoneySection) => void;
  onOpenStock: (section: StockSection) => void;
  onOpenCare: (section: CareSection) => void;
  onOpenTracking: () => void;
  onOpenConversation: (conversationId: string) => void;
  onOpenSettings: (section: string) => void;
}

/** The whole business, one platform or one shop, over any period: what was sold, what is waiting, what is kept (overview-money design §2). */
export function OverviewView({ shops, onOpenTab, onOpenOrders, onOpenShop, onOpenMoney, onOpenStock, onOpenCare, onOpenTracking, onOpenConversation, onOpenSettings }: Props) {
  const [period, setPeriod] = useState<PeriodSpec>({ kind: 'today' });
  const [bucket, setBucket] = useState<Bucket | null>(null);
  const [metric, setMetric] = useState<Metric>('revenue');
  const [picked, setScope] = useState<ShopScope>('all');
  const header = useRef<HTMLElement>(null);
  const counted = countedShops(shops);
  const scope = validScope(picked, counted);
  const query = { period, ...(bucket && { bucket }), ...scopeQuery(scope) };
  const { report, loading, failed } = useOverview(query);
  const charted = report !== null && hasSalesChart(report);
  const sales = report && salesOf(report, shops);
  // Without a chart to choose for, or with nothing sold yet, sales are words beside what waits.
  const band = charted && sales !== null && sales.figures.length > 0;
  const buckets = report && report.series.buckets.length > 1 && (
    <SegmentedControl track testId="board-bucket" ariaLabel={t.board.bucketLabel} value={report.series.unit} options={report.series.buckets.map((value) => ({ value, label: t.board.buckets[value] }))} onChange={setBucket} />
  );
  return (
    <div data-testid="overview" className="mx-auto flex w-full max-w-[1320px] flex-col px-10 pt-7 pb-12 max-xl:px-7 **:scroll-mt-16">
      {report && sales && <WhereBar header={header} period={periodName(period)} scope={scopeName(scope, counted)} sales={sales} />}
      {/* Beside each other where there is room: the date and the period, the shops and the files. In a narrow window the files stand beside the date. */}
      <header ref={header} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2.5">
        <h1 className="sr-only">{vi.tabs.overview}</h1>
        <p className="text-quiet max-xl:col-span-2">
          {report && (
            <>
              <span className="inline-block first-letter:uppercase">{vnLongDate(report.generatedAt)}</span>
              <span className="text-muted">, {t.updated(vnTime(report.generatedAt))}</span>
            </>
          )}
        </p>
        <div className="col-span-2 justify-self-end max-xl:order-1 max-xl:col-span-3 max-xl:justify-self-start">
          <PeriodPicker
            value={period}
            onChange={(p) => {
              setPeriod(p);
              // Each period starts with its usual columns.
              setBucket(null);
            }}
          />
        </div>
        <div className="col-span-2 max-xl:order-2 max-xl:col-span-3">
          <ScopeBar shops={counted} scope={scope} onScope={setScope} />
        </div>
        <ExportReport query={query} />
      </header>
      {failed && (
        <p role="alert" className="card mt-4 border-lacquer-line bg-lacquer-tint px-5 py-4 font-semibold text-lacquer">
          {t.failed}
        </p>
      )}
      {report && sales && (
        <div aria-busy={loading} className={`mt-6 flex flex-col gap-12 transition-opacity duration-[var(--dur-med)] ${loading ? 'opacity-60' : ''}`}>
          {/* The figures and the chart they choose belong together. */}
          <div className="flex flex-col gap-7">
            {band && <FigureBand sales={sales} metric={metric} onMetric={setMetric} />}
            <div className={ROW}>
              <div className="flex min-w-0 flex-col gap-7 self-stretch">
                {!band && <SalesWords sales={sales} />}
                {charted && <SalesChart report={report} metric={band ? metric : 'revenue'} bucket={buckets} />}
              </div>
              <Todo todo={report.todo} onOpenTab={onOpenTab} onOpenOrders={onOpenOrders} onOpenShop={onOpenShop} onOpenCare={onOpenCare} onOpenStock={onOpenStock} onOpenTracking={onOpenTracking} onOpenConversation={onOpenConversation} onOpenSettings={onOpenSettings} />
            </div>
          </div>
          <div className={`${ROW} max-xl:grid-cols-1`}>
            <MoneyPath report={report} everything={scope === 'all'} onOpenMoney={onOpenMoney} />
            <Service report={report} shops={shops} onOpenCare={onOpenCare} />
          </div>
          <ShopBoard report={report} shops={shops} bucket={charted ? null : buckets} onOpenShop={onOpenShop} />
          <Compare report={report} shops={shops} />
          <div className={`${ROW} max-xl:grid-cols-1`}>
            <Products report={report} onOpenMoney={onOpenMoney} />
            <Stock report={report} shops={shops} />
          </div>
          {readsOrders(report) && <p className="max-w-[110ch] text-note text-pretty text-muted">{t.sales.rule}</p>}
        </div>
      )}
    </div>
  );
}

function SalesWords({ sales: s }: { sales: Sales }) {
  return (
    <section aria-label={t.board.columns.revenue}>
      <p data-testid="overview-revenue" className={`font-display leading-[1.08] font-bold tracking-tight text-balance text-cobalt ${s.money ? 'text-[54px] whitespace-nowrap max-xl:text-[44px]' : 'text-[42px] max-xl:text-[34px]'}`}>
        {s.headline}
      </p>
      {(s.detail || s.change) && (
        <p className="mt-2 text-base leading-relaxed text-quiet">
          {s.detail}
          {s.change && (
            <span data-testid="overview-change">
              <strong className={`font-semibold ${TONE_INK[s.change.tone]}`}>{s.change.text}</strong>
              {s.change.than}
            </span>
          )}
        </p>
      )}
      {s.missing && (
        <p data-testid="overview-coverage" className="mt-2 max-w-[70ch] text-note leading-relaxed text-turmeric">
          {s.missing}
        </p>
      )}
      {s.figures.length > 0 && (
        <dl className="mt-5 grid grid-cols-[repeat(5,auto)] justify-between gap-x-6 gap-y-4 max-xl:grid-cols-3">
          {s.figures.map((f) => (
            <div key={f.id} data-testid={`figure-${f.id}`} className="flex flex-col">
              <dt className="text-note whitespace-nowrap text-muted">{t.sales.figures[f.id]}</dt>
              <dd className="text-xl font-semibold whitespace-nowrap">{f.value}</dd>
              {f.note && <dd className={`text-note whitespace-nowrap ${TONE[f.note.tone]}`}>{f.note.text}</dd>}
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
