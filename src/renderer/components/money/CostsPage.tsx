import { useState } from 'react';
import { PLATFORMS, type Platform } from '../../../core/domain';
import type { CostsReport } from '../../../core/finance/costs-report';
import type { CostInput } from '../../../core/finance/types';
import type { PeriodSpec } from '../../../core/stats/period';
import { vi } from '../../i18n/vi';
import { useCosts } from '../../state/useFinance';
import { change, formatCount, formatPct, formatShort, formatVnd } from '../overview/format';
import { List } from '../overview/List';
import { PlatformBadge } from '../PlatformBadge';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ExportButton } from '../ui/ExportButtons';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CostDialog } from './CostDialog';
import { longDay, vnToday } from './cost-item';
import type { MoneyPageProps } from './MoneyView';

const t = vi.money.costs;
const PERIODS = (['month', 'last_month', '30d', 'quarter', 'year', 'custom'] as const).map((value) => ({ value, label: t.periods[value] }));
type Period = (typeof PERIODS)[number]['value'];
type Item = CostsReport['items'][number];
/** Rows shown at first, and added by "Xem thêm". */
const PAGE = 50;
const MAX_DAYS = 3 * 365;

const asInput = (c: Item): CostInput => ({ kind: c.kind, amount: c.amount, spread: c.spread, onDay: c.onDay, ...(c.shopId && { shopId: c.shopId }), ...(c.platform && { platform: c.platform }), ...(c.note && { note: c.note }) });
const when = (c: Item): string => (c.spread === 'month' ? t.wholeMonth(longDay(c.onDay.slice(0, 7))) : longDay(c.onDay));
const what = (c: Item): string => `${vi.money.costKinds[c.kind]} ${formatVnd(c.amount)}, ${when(c)}`;

/** Chi phí: what was spent, on what, and beside the sales it helped to make. */
export function CostsPage({ shops, onOpenSection }: MoneyPageProps) {
  const [period, setPeriod] = useState<Period>('month');
  const [days, setDays] = useState(() => ({ from: `${vnToday().slice(0, 7)}-01`, to: vnToday() }));
  const [platform, setPlatform] = useState<Platform | undefined>();
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Item | null>(null);
  const [shown, setShown] = useState(PAGE);
  const valid = Boolean(days.from && days.to) && days.from <= days.to && Date.parse(days.to) - Date.parse(days.from) < MAX_DAYS * 86_400_000;
  // While the chosen days make no period, the last ones that did stay on the page.
  const [custom, setCustom] = useState(days);
  if (valid && (custom.from !== days.from || custom.to !== days.to)) setCustom(days);
  const spec: PeriodSpec = period === 'custom' ? { kind: 'custom', ...custom } : { kind: period };
  const query = { period: spec, ...(platform && { platform }) };
  const { data, failed, refresh } = useCosts(query);
  const mine = PLATFORMS.filter((p) => shops.some((s) => s.platform === p));

  return (
    <div data-testid="money-costs" className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <SegmentedControl testId="costs-period" ariaLabel={t.periodLabel} value={period} options={PERIODS} onChange={setPeriod} />
          <div className="flex items-center gap-2.5">
            <ExportButton request={{ what: 'costs', query }} />
            <button type="button" data-testid="cost-add" onClick={() => setEditing('new')} className="btn-primary">
              {t.add}
            </button>
          </div>
        </div>
        {period === 'custom' && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {(['from', 'to'] as const).map((k) => (
              <label key={k} className="flex items-center gap-2 text-[13.5px] font-semibold text-muted">
                {t[k]}
                <input type="date" value={days[k]} onChange={(e) => setDays((d) => ({ ...d, [k]: e.target.value }))} className="field text-sm font-medium" />
              </label>
            ))}
            {!valid && (
              <span role="alert" className="text-[13.5px] font-semibold text-lacquer">
                {t.badDays}
              </span>
            )}
          </div>
        )}
        {mine.length > 1 && (
          <div role="group" aria-label={t.platformLabel} className="flex flex-wrap items-center gap-2">
            {[undefined, ...mine].map((p) => (
              <button
                key={p ?? 'all'}
                type="button"
                data-testid={`costs-platform-${p ?? 'all'}`}
                aria-pressed={platform === p}
                onClick={() => setPlatform(p)}
                className={`inline-flex min-h-9 items-center gap-2 rounded-full border-2 px-3.5 text-[14px] font-semibold transition-colors duration-[var(--dur-fast)] ${platform === p ? 'border-cobalt text-cobalt' : 'border-line text-ink hover:border-control'}`}
              >
                {p && <PlatformBadge platform={p} size="sm" />}
                {p ? vi.platform[p] : t.allPlatforms}
              </button>
            ))}
          </div>
        )}
      </div>

      {failed && (
        <p role="alert" className="card border-lacquer-line bg-lacquer-tint px-5 py-4 font-semibold text-lacquer">
          {t.failed}
        </p>
      )}
      {!data && !failed && <div aria-busy="true" className="h-60 animate-pulse rounded-[20px] bg-line-soft motion-reduce:animate-none" />}
      {data && (
        <>
          <AdsWords report={data} />
          <div className="grid grid-cols-2 items-start gap-x-14 gap-y-8 max-xl:grid-cols-1">
            <Kinds report={data} />
            <div className="flex min-w-0 flex-col gap-8">
              <ByPlatform report={data} />
              <Fees report={data} onImport={() => onOpenSection('imports')} />
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <List title={t.entered} empty={data.items.length === 0 ? t.noneEntered : null}>
              {data.items.slice(0, shown).map((c) => {
                const shop = shops.find((s) => s.id === c.shopId);
                const owner = shop?.platform ?? c.platform;
                return (
                  <li key={c.id} data-testid="cost-row" className="flex min-h-14 items-center gap-4 border-b border-line py-2">
                    <span className="w-[118px] shrink-0 font-semibold">{vi.money.costKinds[c.kind]}</span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-center gap-2">
                        {owner && <PlatformBadge platform={owner} size="xs" />}
                        <span className="truncate">{shop?.displayName ?? (c.platform ? vi.platform[c.platform] : t.shared)}</span>
                      </span>
                      <span className="truncate text-[13.5px] text-muted" title={c.note || undefined}>
                        {[when(c), c.note, c.source === 'file' && t.fromFile].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end tabular-nums">
                      <span className="font-bold">{formatVnd(c.amount)}</span>
                      {c.share !== c.amount && <span className="text-[13px] text-muted">{t.weighs(formatVnd(c.share))}</span>}
                    </span>
                    <span className="flex shrink-0 gap-1">
                      <button type="button" aria-label={t.editOf(what(c))} onClick={() => setEditing(c)} className="btn-secondary min-h-9 px-4 text-[14px]">
                        {t.edit}
                      </button>
                      <button type="button" aria-label={t.deleteOf(what(c))} onClick={() => setDeleting(c)} className="btn-quiet-danger min-h-9 px-3 text-[14px]">
                        {t.delete}
                      </button>
                    </span>
                  </li>
                );
              })}
            </List>
            {data.items.length > shown && (
              <button type="button" onClick={() => setShown((n) => n + PAGE)} className="btn-secondary self-start">
                {t.more(formatCount(data.items.length - shown))}
              </button>
            )}
          </div>
        </>
      )}

      {editing && (
        <CostDialog
          shops={shops}
          platform={platform}
          cost={editing === 'new' ? undefined : asInput(editing)}
          onSave={async (cost) => {
            await (editing === 'new' ? window.shopdesk.finance.addCost(cost) : window.shopdesk.finance.changeCost(editing.id, cost));
            await refresh();
          }}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        tone="danger"
        title={t.deleteTitle}
        body={deleting && what(deleting)}
        confirmLabel={t.delete}
        cancelLabel={vi.money.cancel}
        confirmTestId="cost-delete"
        onConfirm={async () => {
          await window.shopdesk.finance.removeCost(deleting!.id);
          await refresh();
        }}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}

const Jump = ({ children }: { children: string }) => <span className="pill bg-turmeric-tint text-turmeric">{children}</span>;

/** "Quảng cáo chiếm 5,8% doanh thu": the question this page is opened with. */
function AdsWords({ report: { kinds, sales } }: { report: CostsReport }) {
  const ads = kinds.find((k) => k.kind === 'ads')!.amount;
  const title =
    ads === null ? t.adsUnknown : ads === 0 ? t.adsNone : sales === null ? t.adsSalesUnknown(formatVnd(ads)) : sales === 0 ? t.adsNoSales(formatVnd(ads)) : t.adsShare(formatPct(ads / sales));
  return (
    <section data-testid="costs-ads" className="flex flex-col gap-1">
      <h2 className="font-display text-[30px] leading-tight font-bold text-cobalt">{title}</h2>
      {sales === null ? (
        <p className="text-muted">{t.salesUnknown}</p>
      ) : (
        ads !== null &&
        ads > 0 &&
        sales > 0 && (
          <p className="text-quiet">
            {t.adsDetail(formatVnd(ads), formatVnd(sales))} {t.salesPerAd(perAd(sales / ads))}
          </p>
        )
      )}
    </section>
  );
}
const perAd = (n: number): string => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: n < 10 ? 1 : 0 }).format(n);

function Kinds({ report: { kinds, sales, sharedLeftOut } }: { report: CostsReport }) {
  const entered = kinds.filter((k) => k.amount !== null);
  const total = entered.reduce((n, k) => n + k.amount!, 0);
  const share = (n: number) => (sales ? formatPct(n / sales) : '–');
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="section-title flex min-h-9 items-center">{t.byKind}</h2>
      <table className="w-full border-t border-line tabular-nums">
        <Head labels={[t.kindHead.kind, t.kindHead.amount, t.kindHead.before, t.kindHead.share]} />
        <tbody>
          {kinds.map((k) => {
            const up = k.jumped ? change(k.amount!, k.before!) : null;
            return (
              <tr key={k.kind} data-testid={`cost-kind-${k.kind}`} className="h-11 border-b border-line">
                <th scope="row" className="pr-3 text-left font-normal">
                  <span className="flex flex-wrap items-center gap-x-2.5">
                    {vi.money.costKinds[k.kind]}
                    {up && <Jump>{up.direction === 'up' ? t.jumped(up.pct) : t.jumpedFromNone}</Jump>}
                  </span>
                </th>
                {k.amount === null ? <td className="text-right text-muted">{t.notEntered}</td> : <td className="text-right font-bold">{formatVnd(k.amount)}</td>}
                <td className="pl-4 text-right text-[14px] text-muted">{k.before === null ? '–' : formatVnd(k.before)}</td>
                <td className="pl-4 text-right text-[14px] text-muted">{k.amount === null ? '–' : share(k.amount)}</td>
              </tr>
            );
          })}
        </tbody>
        {entered.length > 0 && (
          <tfoot>
            <tr data-testid="cost-total" className="h-12">
              <th scope="row" className="text-left font-semibold">
                {t.total}
              </th>
              <td className="text-right font-bold text-cobalt">{formatVnd(total)}</td>
              <td />
              <td className="pl-4 text-right text-[14px] text-muted">{share(total)}</td>
            </tr>
          </tfoot>
        )}
      </table>
      {sharedLeftOut > 0 && <p className="text-[13.5px] text-muted">{t.leftOut(formatVnd(sharedLeftOut))}</p>}
    </section>
  );
}

function ByPlatform({ report }: { report: CostsReport }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="section-title flex min-h-9 items-center">{t.byPlatform}</h2>
      <table className="w-full border-t border-line tabular-nums">
        <Head labels={Object.values(t.platformHead)} />
        <tbody>
          {report.platforms.map((p) => (
            <tr key={p.platform} data-testid={`ads-${p.platform}`} className="h-12 border-b border-line">
              <th scope="row" className="pr-3 text-left font-normal">
                <span className="flex items-center gap-2.5">
                  <PlatformBadge platform={p.platform} size="sm" />
                  {vi.platform[p.platform]}
                </span>
              </th>
              <td className="text-right whitespace-nowrap text-muted">{p.sales === null ? t.unread : `${formatShort(p.sales)} ₫`}</td>
              <td className="pl-3 text-right font-bold whitespace-nowrap">{p.ads === null ? <span className="font-normal text-muted">{t.notEntered}</span> : `${formatShort(p.ads)} ₫`}</td>
              <td className="pl-3 text-right">{p.adsShare === null ? '–' : formatPct(p.adsShare)}</td>
              <td className="pl-3 text-right whitespace-nowrap">{p.salesPerAd === null ? '–' : `${perAd(p.salesPerAd)} ₫`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** What the platforms took from each order, from their payout files. Read-only. */
function Fees({ report: { fees }, onImport }: { report: CostsReport; onImport: () => void }) {
  const notes = [
    fees.ordersEstimated > 0 && t.feeEstimated(formatCount(fees.ordersEstimated), formatVnd(fees.estimated)),
    fees.ordersUnknown > 0 && t.feeUnknown(formatCount(fees.ordersUnknown)),
    fees.returned !== 0 && t.feeReturned(formatVnd(fees.returned)),
    fees.refunds !== 0 && t.feeRefunds(formatVnd(fees.refunds)),
  ].filter((n) => n !== false);
  return (
    <section data-testid="costs-fees" className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4">
        <h2 className="section-title">{t.fees}</h2>
        <button type="button" onClick={onImport} className="text-[14px] font-semibold text-cobalt hover:underline">
          {t.importFees}
        </button>
      </div>
      {fees.parts.length === 0 ? (
        <p className="border-t border-line pt-3 text-muted">{t.noFees}</p>
      ) : (
        <>
          <table className="w-full border-t border-line tabular-nums">
            <Head labels={[t.feeHead.part, t.feeHead.amount, t.kindHead.share]} />
            <tbody>
              {fees.parts.map((p) => (
                <tr key={p.part} data-testid={`fee-${p.part}`} className="h-11 border-b border-line">
                  <th scope="row" className="pr-3 text-left font-normal">
                    <span className="flex flex-wrap items-center gap-x-2.5">
                      {vi.money.feeParts[p.part]}
                      {p.jumped && <Jump>{t.feeJumped(formatPct(p.shareBefore!))}</Jump>}
                    </span>
                  </th>
                  <td className="text-right font-bold whitespace-nowrap">{formatVnd(p.amount)}</td>
                  <td className="pl-4 text-right text-[14px] text-muted">{p.share === null ? '–' : formatPct(p.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[13.5px] text-muted">{t.feesFrom(formatCount(fees.orders))}</p>
        </>
      )}
      {notes.map((n) => (
        <p key={n} className="text-[13.5px] text-muted">
          {n}
        </p>
      ))}
    </section>
  );
}

const Head = ({ labels }: { labels: string[] }) => (
  <thead>
    <tr className="h-9 border-b border-line text-[13px] text-muted">
      {labels.map((l, i) => (
        <th key={l} scope="col" className={`font-semibold ${i === 0 ? 'text-left' : 'pl-3 text-right'}`}>
          {l}
        </th>
      ))}
    </tr>
  </thead>
);
