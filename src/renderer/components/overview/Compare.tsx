import { useState, type ReactNode } from 'react';
import type { Platform, Shop } from '../../../core/domain';
import type { OverviewFigures, OverviewReport } from '../../../core/stats/overview';
import { platformName } from '../../../shared/labels.vi';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { SegmentedControl } from '../ui/SegmentedControl';
import { formatCount, formatPct, formatShort, formatVnd, formatWait, vnDate } from './format';
import { ShareBar } from './List';
import { changeNote } from './sales';
import { TONE } from './tone';

const t = vi.overview.compare;
type View = 'platforms' | 'shops';

/** A buyer who usually waits longer than this is said in lacquer: the first limit of "khách chờ quá lâu" (design §6). */
const SLOW_REPLY_MS = 30 * 60_000;
/** From here on the fees of the covered orders speak for all of them; the same limit as for profit (design §4). */
const ENOUGH_COVERED = 0.8;

interface Row {
  id: string;
  testId: string;
  platform: Platform;
  name: string;
  /** What its figures leave out. */
  note: string | null;
  f: OverviewFigures;
}

function rowsOf(view: View, report: OverviewReport, shops: Shop[]): Row[] {
  const shop = (id: string) => shops.find((s) => s.id === id);
  const since = (f: OverviewFigures) => (f.completeFrom ? t.since(vnDate(f.completeFrom)) : null);
  const rows =
    view === 'platforms'
      ? report.compare.platforms.map((p): Row => {
          const unread = p.totals === null ? [] : p.unread.flatMap((id) => shop(id)?.displayName ?? []);
          return { id: p.platform, testId: `platform-${p.platform}`, platform: p.platform, name: platformName[p.platform], note: unread.length > 0 ? t.leavesOut(new Intl.ListFormat('vi').format(unread)) : since(p), f: p };
        })
      : report.compare.shops.flatMap((s): Row[] => {
          const of = shop(s.shopId);
          return of ? [{ id: s.shopId, testId: `compare-shop-${of.displayName}`, platform: of.platform, name: of.displayName, note: since(s), f: s }] : [];
        });
  return rows.toSorted((a, b) => (b.f.totals?.revenue ?? -1) - (a.f.totals?.revenue ?? -1));
}

/** Which platform and which shop is worth it, side by side. With a single row it would only repeat the page, so it is left out. */
export function Compare({ report, shops }: { report: OverviewReport; shops: Shop[] }) {
  const [wanted, setView] = useState<View>('platforms');
  const views = (['platforms', 'shops'] as const).filter((v) => report.compare[v].length > 1);
  if (views.length === 0 || report.compare.shops.every((s) => s.totals === null)) return null;
  const view = views.includes(wanted) ? wanted : views[0]!;
  const rows = rowsOf(view, report, shops);
  const most = Math.max(...rows.map((r) => r.f.totals?.revenue ?? 0));
  // What no row carries. Usually one amount for all; shops also leave out what their platform spends for all its shops.
  const leftOut = [...new Set(rows.flatMap((r) => (r.f.finance?.net == null ? [] : r.f.finance.sharedLeftOut)))];
  const shared = leftOut.length > 1 ? t.sharedVaries : (leftOut[0] ?? 0) > 0 ? t.shared[view](formatVnd(leftOut[0]!)) : null;
  const th = 'pb-2 pl-5 text-right text-[13px] font-semibold whitespace-nowrap text-muted';
  const wide = 'max-xl:hidden';
  return (
    <section aria-label={views.includes('platforms') ? t.title : t.titleShops} data-testid="compare" className="flex flex-col gap-2">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="section-title">{views.includes('platforms') ? t.title : t.titleShops}</h2>
        {views.length > 1 && <SegmentedControl testId="compare-by" ariaLabel={t.by} value={view} options={views.map((value) => ({ value, label: t.views[value] }))} onChange={setView} />}
      </div>
      <table className="w-full border-collapse text-[15px]">
        <thead>
          <tr>
            <th scope="col" className="pb-2 text-left">
              <span className="sr-only">{t.name[view]}</span>
            </th>
            <th scope="col" className={th}>{t.columns.revenue}</th>
            <td aria-hidden="true" className={wide} />
            <th scope="col" className={th}>{t.columns.orders}</th>
            <th scope="col" className={th}>{t.columns.lost}</th>
            <th scope="col" className={th}>{t.columns.fees}</th>
            <th scope="col" className={th}>{t.columns.ads}</th>
            <th scope="col" className={th}>{t.columns.profit}</th>
            <th scope="col" className={`${th} ${wide}`}>{t.columns.reply}</th>
            <th scope="col" className={`${th} ${wide}`}>{t.columns.rating}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <CompareRow key={r.id} row={r} most={most} wide={wide} />
          ))}
        </tbody>
      </table>
      {shared && <p className="text-[13.5px] text-muted">{shared}</p>}
    </section>
  );
}

function CompareRow({ row, most, wide }: { row: Row; most: number; wide: string }) {
  const { totals, previous, finance, replies, ratings } = row.f;
  const change = changeNote(totals?.revenue ?? null, previous?.revenue);
  const placed = totals ? totals.orders + totals.cancelled + totals.returned : 0;
  const lost = totals ? totals.cancelled + totals.returned : 0;
  const cell = 'border-t border-line py-2.5 pl-5 text-right font-semibold whitespace-nowrap tabular-nums';
  return (
    <tr data-testid={row.testId}>
      <th scope="row" className="border-t border-line py-2.5 text-left font-semibold">
        <span className="flex items-center gap-3">
          <PlatformBadge platform={row.platform} size="sm" />
          <span className="flex max-w-[210px] min-w-0 flex-col leading-snug max-xl:max-w-[150px]">
            <span className="truncate" title={row.name}>{row.name}</span>
            {row.note && <span className="truncate text-[13px] font-normal text-muted" title={row.note}>{row.note}</span>}
          </span>
        </span>
      </th>
      <td className={cell}>
        {totals ? formatVnd(totals.revenue) : <Quiet>{t.unread}</Quiet>}
        {change && <Under className={TONE[change.tone]}>{change.text}</Under>}
      </td>
      <td className={`border-t border-line pl-5 ${wide}`}>{totals && <span className="flex"><ShareBar share={most > 0 ? totals.revenue / most : 0} /></span>}</td>
      <td className={cell}>{totals ? formatCount(totals.orders) : <Unread />}</td>
      <td className={cell}>{totals ? (placed > 0 ? formatPct(lost / placed) : <Quiet>–</Quiet>) : <Unread />}</td>
      <td className={cell}>{finance ? <Fees f={finance} /> : <Unread />}</td>
      <td className={cell}>{finance ? <Ads f={finance} /> : <Unread />}</td>
      <td className={cell}>{finance ? <Profit f={finance} /> : <Unread />}</td>
      <td className={`${cell} ${wide}`}>
        {!replies && row.platform !== 'store' ? <Quiet>{t.unread}</Quiet> : !replies || replies.medianMs === null ? <Quiet>–</Quiet> : <span className={replies.medianMs > SLOW_REPLY_MS ? 'text-lacquer' : ''}>{formatWait(replies.medianMs)}</span>}
      </td>
      <td className={`${cell} ${wide}`}>{!ratings && row.platform !== 'store' ? <Unread /> : !ratings || ratings.average === null ? <Quiet>–</Quiet> : `${formatRating(ratings.average)} ★`}</td>
    </tr>
  );
}

const formatRating = (n: number) => n.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
type Finance = NonNullable<OverviewFigures['finance']>;

function Fees({ f }: { f: Finance }) {
  if (f.fees === null || f.coveredSales <= 0) return <Quiet>{t.unknown}</Quiet>;
  if (f.fees === 0) return <Quiet>{t.none}</Quiet>;
  const covered = f.sales > 0 ? f.coveredSales / f.sales : 1;
  const estimated = f.feesEstimated > 0 || covered < ENOUGH_COVERED;
  return <span title={covered < 1 ? t.feesOf(formatPct(covered)) : undefined}>{`${estimated ? '≈ ' : ''}${formatPct(f.fees / f.coveredSales)}`}</span>;
}

function Ads({ f }: { f: Finance }) {
  if (f.ads === null) return <Quiet>{t.notEntered}</Quiet>;
  if (f.ads === 0) return <Quiet>{t.none}</Quiet>;
  if (f.sales <= 0) return <>{`${formatShort(f.ads)} ₫`}</>;
  return (
    <>
      {formatPct(f.ads / f.sales)}
      <Under>{t.adsReturn(formatTimes(f.sales / f.ads))}</Under>
    </>
  );
}
const formatTimes = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: n < 10 ? 1 : 0 });

function Profit({ f }: { f: Finance }) {
  if (f.net === null || f.coveredSales <= 0) return <Quiet>{t.unknown}</Quiet>;
  const loss = f.net < 0;
  return (
    <span className={loss ? 'text-lacquer' : ''}>
      {`${loss ? `${t.loss} ` : ''}${formatShort(Math.abs(f.net))}`}
      <Under className={loss ? '' : undefined}>{formatPct(Math.abs(f.net) / f.coveredSales)}</Under>
    </span>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => <span className="font-normal text-muted">{children}</span>;
/** Not read: a dash to the eye, words to a screen reader. */
const Unread = () => <span className="font-normal text-muted" aria-label={t.unread}>–</span>;
const Under = ({ children, className = 'font-normal text-muted' }: { children: ReactNode; className?: string }) => <span className={`block text-[13px] ${className}`}>{children}</span>;
