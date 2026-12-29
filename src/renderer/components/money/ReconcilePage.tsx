import { useState } from 'react';
import type { ReconciledOrder, ReconcileQuery, ReconcileReport } from '../../../core/reconcile/reconcile';
import { PeriodSpecSchema, vnDate, type PeriodSpec } from '../../../core/stats/period';
import { DAY_MS } from '../../../core/stats/vn-time';
import { MIN_ORDERS } from '../../../core/reconcile/unusual-fees';
import { vi } from '../../i18n/vi';
import { useReconcile } from '../../state/useReconcile';
import { formatCount, formatVnd } from '../overview/format';
import { ScopeSelect } from '../ScopeSelect';
import { shopLabel } from '../shop-display';
import type { ShopScope } from '../shop-scope';
import { Drawer } from '../ui/Drawer';
import { ExportButton } from '../ui/ExportButtons';
import { SegmentedControl } from '../ui/SegmentedControl';
import type { MoneyPageProps } from './MoneyView';
import { OrderSheet } from './reconcile/OrderSheet';
import { PaidByMonth } from './reconcile/PaidByMonth';
import { PayoutSheet } from './reconcile/PayoutSheet';
import { LongList, MoneyRow } from './reconcile/Rows';
import { RulesLine } from './reconcile/RulesLine';
import { amountOf, paidOf, shopById, shortDate, whenOf, whyOf } from './reconcile/text';

const t = vi.money.reconcile;
const PERIODS = ['30d', 'month', 'last_month', 'quarter', 'year', 'custom'] as const;
type PeriodChoice = (typeof PERIODS)[number];
const PERIOD_OPTIONS = PERIODS.map((value) => ({ value, label: t.periods[value] }));
const TABS = ['problems', 'unknown', 'waiting', 'match'] as const;
type Tab = (typeof TABS)[number];
/** As far back as a chosen period can reach. */
const FAR_BACK_DAYS = 3 * 365;

const scopeQuery = (scope: ShopScope): Pick<ReconcileQuery, 'platform' | 'shopId'> => {
  const [kind, id] = [scope.slice(0, scope.indexOf(':')), scope.slice(scope.indexOf(':') + 1)];
  return kind === 'platform' ? { platform: id as ReconcileQuery['platform'] } : kind === 'shop' ? { shopId: id } : {};
};

/** Đối soát: what an order should bring in, what the platform paid, and what reached the bank. What is wrong comes first. */
export function ReconcilePage({ shops, onOpenSection }: MoneyPageProps) {
  const [period, setPeriod] = useState<PeriodSpec>({ kind: '30d' });
  /** What stands in the two date fields, also while it makes no period yet. */
  const [days, setDays] = useState({ from: '', to: '' });
  const [scope, setScope] = useState<ShopScope>('all');
  const query = { period, ...scopeQuery(scope) };
  const { report, failed, reload } = useReconcile(query);
  const toImports = (
    <button type="button" data-testid="reconcile-to-imports" onClick={() => onOpenSection('imports')} className="font-semibold whitespace-nowrap text-cobalt underline underline-offset-2">
      {t.toImports}
    </button>
  );
  const today = vnDate(Date.now());
  const isPeriod = (d: typeof days) => PeriodSpecSchema.safeParse({ kind: 'custom', ...d }).success;
  // A date is typed key by key: until the days make a period, the last ones that did stay on the page.
  const showDays = (next: typeof days) => {
    setDays(next);
    if (isPeriod(next)) setPeriod({ kind: 'custom', ...next });
  };
  const showSince = (daysAgo: number) => showDays({ from: vnDate(Date.now() - daysAgo * DAY_MS), to: today });
  const choose = (kind: PeriodChoice) => (kind === 'custom' ? showSince(29) : setPeriod({ kind }));
  const empty = report?.noFile && scope === 'all';

  return (
    <div data-testid="money-reconcile" className="flex flex-col gap-8">
      {report && !empty && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <SegmentedControl testId="reconcile-period" ariaLabel={t.periodLabel} value={period.kind as PeriodChoice} options={PERIOD_OPTIONS} onChange={choose} />
            <div className="flex flex-wrap items-center gap-2.5">
              {shops.length > 1 && <ScopeSelect testId="reconcile-scope" shops={shops} scope={scope} onScope={setScope} />}
              <ExportButton request={{ what: 'reconcile', query }} />
            </div>
          </div>
          {period.kind === 'custom' && (
            <div className="flex flex-wrap items-center gap-4">
              {(['from', 'to'] as const).map((end) => (
                <label key={end} className="flex items-center gap-2 text-[14px] font-semibold text-muted">
                  {t[end]}
                  <input type="date" value={days[end]} max={today} onChange={(e) => showDays({ ...days, [end]: e.target.value })} className="field text-[14px] font-medium" />
                </label>
              ))}
              {!isPeriod(days) && (
                <span role="alert" className="text-[13.5px] font-semibold text-lacquer">
                  {vi.money.costs.badDays}
                </span>
              )}
            </div>
          )}
        </div>
      )}
      {failed && (
        <p role="alert" className="font-semibold text-lacquer">
          {t.failed}
        </p>
      )}
      {report?.noFile && (
        <p data-testid="reconcile-needs-file" className="text-[17px]">
          {t.needsFile} {toImports}
        </p>
      )}
      {report && !report.noFile && (
        <Orders report={report} shops={shops} toImports={toImports} onReload={reload} onEarlier={() => showSince(FAR_BACK_DAYS)} />
      )}
      {report && (!report.noFile || report.hasStatement) && <Money report={report} shops={shops} toImports={toImports} onReload={reload} />}
    </div>
  );
}

interface PartProps {
  report: ReconcileReport;
  shops: MoneyPageProps['shops'];
  toImports: React.ReactNode;
  onReload: () => void;
}

/** The orders: what is wrong in one sentence and one line of figures, then order by order. */
function Orders({ report, shops, toImports, onReload, onEarlier }: PartProps & { onEarlier: () => void }) {
  const [tab, setTab] = useState<Tab>('problems');
  const [shown, setShown] = useState<ReconciledOrder | null>(null);
  const [open, setOpen] = useState(false);
  const openOrder = (o: ReconciledOrder) => {
    setShown(o);
    setOpen(true);
  };
  const { counts, totals } = report;
  const problems = counts.differs + counts.overdue;
  const count = (n: number) => t.ordersCount(formatCount(n));
  const figures = [
    { label: t.figures.short, value: formatVnd(totals.short), under: null, bad: totals.short > 0 },
    { label: t.figures.over, value: formatVnd(totals.over), under: null, bad: false },
    { label: t.figures.overdue, value: formatVnd(totals.overdue), under: t.beforeFees(formatCount(counts.overdue)) + (totals.overdueWithoutTotal ? t.withoutTotal(formatCount(totals.overdueWithoutTotal)) : ''), bad: counts.overdue > 0 },
    { label: t.figures.waiting, value: count(counts.waiting), under: null, bad: false },
    { label: t.figures.match, value: count(counts.match), under: null, bad: false },
  ];
  const lists: Record<Tab, ReconciledOrder[]> = {
    // Both lists come largest first; so does what they make together.
    problems: [...report.orders.differs, ...report.orders.overdue].toSorted((a, b) => problemSize(b) - problemSize(a)),
    unknown: report.orders.unknown,
    waiting: report.orders.waiting,
    match: report.orders.match,
  };
  const inTab: Record<Tab, number> = { problems, unknown: counts.unknown, waiting: counts.waiting, match: counts.match };
  const list = lists[tab];
  const any = problems + counts.unknown + counts.waiting + counts.match > 0;
  const headline = problems ? t.headline.problems(formatCount(problems)) : counts.unknown ? t.headline.unknown(formatCount(counts.unknown)) : any ? t.headline.fine : t.headline.none;

  return (
    <>
      <section className="flex flex-col gap-4">
        <h2 data-testid="reconcile-headline" className="font-display text-[30px] leading-tight font-bold text-cobalt">
          {headline}
        </h2>
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          {figures.map((f) => (
            <div key={f.label} className="flex flex-col">
              <dt className="text-[14px] text-quiet">{f.label}</dt>
              <dd className={`font-display text-[23px] leading-snug font-bold tabular-nums ${f.bad ? 'text-lacquer' : ''}`}>{f.value}</dd>
              {f.under && <dd className="text-[13.5px] text-muted">{f.under}</dd>}
            </div>
          ))}
        </dl>
        {report.shopsWithoutFile.length > 0 && (
          <p className="font-semibold text-turmeric">
            {t.shopsWithoutFile(report.shopsWithoutFile.flatMap((id) => shopById(shops, id) ?? []).map((s) => shopLabel(s, shops)).join(', '))} {toImports}
          </p>
        )}
        {report.earlierProblems > 0 && (
          <p className="text-quiet">
            {t.earlier(formatCount(report.earlierProblems))}{' '}
            <button type="button" data-testid="reconcile-earlier" onClick={onEarlier} className="font-semibold text-cobalt underline underline-offset-2">
              {t.showEarlier}
            </button>
          </p>
        )}
        <RulesLine rules={report.rules} onChanged={onReload} />
      </section>

      <div className="flex flex-col gap-2" data-testid="reconcile-orders">
        <LongList
          key={tab}
          title={t.list.title}
          aside={<SegmentedControl testId="reconcile-result" ariaLabel={t.list.label} value={tab} options={TABS.map((value) => ({ value, label: `${t.list.tabs[value]} ${formatCount(inTab[value])}` }))} onChange={setTab} />}
          empty={t.list.empty[tab]}
          items={list}
          row={(o) => (
            <MoneyRow
              key={`${o.shopId}|${o.platformOrderId}`}
              testId={`reconcile-order-${o.platformOrderId}`}
              shop={shopById(shops, o.shopId)}
              title={o.platformOrderId}
              beside={whenOf(o)}
              says={
                <>
                  {tab === 'problems' && <span className="font-semibold text-lacquer">{t.results[o.result]}. </span>}
                  {whyOf(o)}
                </>
              }
              amount={amountOf(o)}
              under={paidOf(o)}
              tone={tab === 'problems' ? 'bad' : 'plain'}
              onOpen={() => openOrder(o)}
            />
          )}
        />
        {list.length < inTab[tab] && <p className="text-[14px] text-muted">{t.list.cut(formatCount(list.length))}</p>}
        <p className="text-[14px] text-muted">{t.byOrderDay}</p>
      </div>

      {report.fees.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="reconcile-fees">
          <LongList
            title={t.fees.title}
            empty={null}
            items={report.fees}
            row={(f) => (
              <MoneyRow
                key={`${f.order.shopId}|${f.order.platformOrderId}|${f.part}`}
                shop={shopById(shops, f.order.shopId)}
                title={f.order.platformOrderId}
                beside={whenOf(f.order)}
                says={f.kind === 'cancelled' ? t.fees.cancelled : f.kind === 'new' ? t.fees.new(formatCount(f.carrying), formatCount(f.orders)) : t.fees.high(formatVnd(f.usual))}
                amount={formatVnd(f.charged)}
                under={vi.money.feeParts[f.part]}
                onOpen={() => openOrder(f.order)}
              />
            )}
          />
          <p className="text-[14px] text-muted">{t.fees.note(MIN_ORDERS)}</p>
        </div>
      )}

      <Drawer open={open} onClose={() => setOpen(false)} title={shown ? t.order(shown.platformOrderId) : ''} description={shown ? [shopById(shops, shown.shopId)?.displayName, whenOf(shown)].filter(Boolean).join(', ') : undefined} testId="reconcile-order-sheet">
        {shown && <OrderSheet key={`${shown.shopId}|${shown.platformOrderId}`} order={shown} />}
      </Drawer>
    </>
  );
}

/** Payouts with their bank entry, money in that is nobody's, and what was paid per month. */
function Money({ report, shops, toImports, onReload }: PartProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);
  const shown = report.payouts.find((p) => p.id === (openId ?? lastId));
  const { moneyIn } = report;
  return (
    <>
      {!report.noFile && (
        <div className="flex flex-col gap-2" data-testid="reconcile-payouts">
          <LongList
            title={t.payouts.title}
            empty={t.payouts.empty}
            items={report.payouts}
            row={(p) => {
              const off = p.linesNet === null ? 0 : p.amount - p.linesNet;
              const look = p.state === 'missing' || p.state === 'choose';
              return (
                <MoneyRow
                  key={p.id}
                  testId={`payout-${p.ref}`}
                  shop={shopById(shops, p.shopId)}
                  title={t.payouts.ref(p.ref)}
                  beside={shortDate(p.paidAt)}
                  says={
                    <>
                      <span className={look ? 'font-semibold text-lacquer' : p.state === 'matched' ? 'font-semibold text-jade' : ''}>{t.payouts.states[p.state]}</span>
                      {p.bank && `: ${p.bank.description}, ${shortDate(p.bank.bookedAt)}`}
                      {Math.abs(off) > report.rules.tolerance && <span className="font-semibold text-lacquer">. {t.payouts.doesNotAdd(formatVnd(off))}</span>}
                    </>
                  }
                  amount={formatVnd(p.amount)}
                  under={p.orders > 0 ? t.ordersCount(formatCount(p.orders)) : null}
                  onOpen={() => {
                    setOpenId(p.id);
                    setLastId(p.id);
                  }}
                />
              );
            }}
          />
          {!report.hasStatement && report.payouts.length > 0 && (
            <p className="font-semibold text-turmeric">
              {t.payouts.noStatement} {toImports}
            </p>
          )}
        </div>
      )}

      {report.hasStatement && (
        <div className="flex flex-col gap-2" data-testid="reconcile-money-in">
          <LongList
            title={t.moneyIn.title}
            aside={moneyIn.count > 0 && <span className="text-quiet tabular-nums">{t.moneyIn.total(formatCount(moneyIn.count), formatVnd(moneyIn.total))}</span>}
            empty={t.moneyIn.empty}
            items={moneyIn.entries}
            row={(e) => <MoneyRow key={e.id} title={e.description} says={shortDate(e.bookedAt)} amount={formatVnd(e.amount)} />}
          />
          {moneyIn.count > 0 && <p className="text-[14px] text-muted">{t.moneyIn.note}</p>}
        </div>
      )}

      {report.adjustments.length > 0 && (
        <LongList
          title={t.adjustments.title}
          empty={null}
          items={report.adjustments}
          row={(l, i) => <MoneyRow key={i} shop={shopById(shops, l.shopId)} title={l.payoutRef ? t.payouts.ref(l.payoutRef) : t.payouts.adjustment} says={shortDate(l.settledAt)} amount={formatVnd(l.net)} />}
        />
      )}

      {!report.noFile && <PaidByMonth months={report.history} hasStatement={report.hasStatement} />}

      <Drawer open={openId !== null && shown !== undefined} onClose={() => setOpenId(null)} title={shown ? t.payouts.ref(shown.ref) : ''} description={shown ? [shopById(shops, shown.shopId)?.displayName, shortDate(shown.paidAt)].filter(Boolean).join(', ') : undefined} width={560} testId="payout-sheet">
        {shown && <PayoutSheet key={`${shown.id}|${shown.bank?.id ?? ''}`} payout={shown} onChanged={onReload} />}
      </Drawer>
    </>
  );
}

const problemSize = (o: ReconciledOrder) => Math.abs(o.result === 'overdue' ? (o.sales ?? 0) : (o.difference ?? 0));
