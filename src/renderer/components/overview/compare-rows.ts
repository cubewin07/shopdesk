import type { Platform, Shop } from '../../../core/domain';
import type { OverviewFigures, OverviewReport } from '../../../core/stats/overview';
import { platformName } from '../../../shared/labels.vi';
import { vi } from '../../i18n/vi';
import { formatCount, formatPct, formatShort, formatVnd, formatWait, vnDate } from './format';
import { changeNote, type Tone } from './sales';

const t = vi.overview.compare;
export const COMPARE_VIEWS = ['platforms', 'shops'] as const;
export type CompareView = (typeof COMPARE_VIEWS)[number];

/** A buyer who usually waits longer than this is said in lacquer: the first limit of "khách chờ quá lâu" (design §6). */
const SLOW_REPLY_MS = 30 * 60_000;
/** From here on the fees of the covered orders speak for all of them; the same limit as for profit (design §4). */
const ENOUGH_COVERED = 0.8;

export interface CompareRow {
  id: string;
  testId: string;
  platform: Platform;
  name: string;
  /** What its figures leave out. */
  note: string | null;
  f: OverviewFigures;
}

/** One figure in words. `quiet`: there is nothing to say; `unread`: because ShopDesk doesn't read it. */
export interface Cell {
  text: string;
  under?: { text: string; tone: Tone };
  quiet?: boolean;
  unread?: boolean;
  bad?: boolean;
  title?: string;
}
const DASH = '–';
const UNREAD: Cell = { text: DASH, quiet: true, unread: true };
const quiet = (text: string = DASH): Cell => ({ text, quiet: true });

/** The views worth showing: a single row would only repeat the page, and without any sales there is nothing to compare. */
export const compareViews = (report: OverviewReport): CompareView[] => (report.compare.shops.every((s) => s.totals === null) ? [] : COMPARE_VIEWS.filter((v) => report.compare[v].length > 1));

/** Best sales first. */
export function compareRows(view: CompareView, report: OverviewReport, shops: Shop[]): CompareRow[] {
  const shop = (id: string) => shops.find((s) => s.id === id);
  const since = (f: OverviewFigures) => (f.readUntil ? t.until(vnDate(f.readUntil)) : f.completeFrom ? t.since(vnDate(f.completeFrom)) : null);
  const rows =
    view === 'platforms'
      ? report.compare.platforms.map((p): CompareRow => {
          const unread = p.totals === null ? [] : p.unread.flatMap((id) => shop(id)?.displayName ?? []);
          return { id: p.platform, testId: `platform-${p.platform}`, platform: p.platform, name: platformName[p.platform], note: unread.length > 0 ? t.leavesOut(new Intl.ListFormat('vi').format(unread)) : since(p), f: p };
        })
      : report.compare.shops.flatMap((s): CompareRow[] => {
          const of = shop(s.shopId);
          return of ? [{ id: s.shopId, testId: `compare-shop-${of.displayName}`, platform: of.platform, name: of.displayName, note: since(s), f: s }] : [];
        });
  return rows.toSorted((a, b) => (b.f.totals?.revenue ?? -1) - (a.f.totals?.revenue ?? -1));
}

/** The shared costs no row carries. Usually one amount for all; shops also leave out what their platform spends for all its shops. */
export function sharedLeftOut(view: CompareView, rows: readonly CompareRow[]): string | null {
  const leftOut = [...new Set(rows.flatMap((r) => (r.f.finance?.net == null ? [] : r.f.finance.sharedLeftOut)))];
  return leftOut.length > 1 ? t.sharedVaries : (leftOut[0] ?? 0) > 0 ? t.shared[view](formatVnd(leftOut[0]!)) : null;
}

/** A row's figures in the order of `vi.overview.compare.columns`. */
export function compareCells({ platform, f }: CompareRow): Record<keyof typeof t.columns, Cell> {
  const { totals, previous, finance, replies, ratings } = f;
  const change = changeNote(totals?.revenue ?? null, previous?.revenue);
  const placed = totals ? totals.orders + totals.cancelled + totals.returned : 0;
  // Nobody writes to the store or rates it here, so nothing is missing.
  const unread = platform === 'store' ? quiet() : null;
  return {
    revenue: totals ? { text: formatVnd(totals.revenue), ...(change && { under: change }) } : quiet(t.unread),
    orders: totals ? { text: formatCount(totals.orders) } : UNREAD,
    lost: !totals ? UNREAD : placed > 0 ? { text: formatPct((totals.cancelled + totals.returned) / placed) } : quiet(),
    fees: finance ? feesCell(finance) : UNREAD,
    ads: finance ? adsCell(finance) : UNREAD,
    profit: finance ? profitCell(finance) : UNREAD,
    reply: !replies ? (unread ?? quiet(t.unread)) : replies.medianMs === null ? quiet() : { text: formatWait(replies.medianMs), bad: replies.medianMs > SLOW_REPLY_MS },
    rating: !ratings ? (unread ?? UNREAD) : ratings.average === null ? quiet() : { text: `${formatRating(ratings.average)} ★` },
  };
}

export const formatRating = (n: number): string => n.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
type Finance = NonNullable<OverviewFigures['finance']>;

function feesCell(f: Finance): Cell {
  if (f.fees === null || f.coveredSales <= 0) return quiet(t.unknown);
  if (f.fees === 0) return quiet(t.none);
  const covered = f.sales > 0 ? f.coveredSales / f.sales : 1;
  const estimated = f.feesEstimated > 0 || covered < ENOUGH_COVERED;
  return { text: `${estimated ? '≈ ' : ''}${formatPct(f.fees / f.coveredSales)}`, ...(covered < 1 && { title: t.feesOf(formatPct(covered)) }) };
}

function adsCell(f: Finance): Cell {
  if (f.ads === null) return quiet(t.notEntered);
  if (f.ads === 0) return quiet(t.none);
  if (f.sales <= 0) return { text: `${formatShort(f.ads)} ₫` };
  return { text: formatPct(f.ads / f.sales), under: { text: t.adsReturn(formatTimes(f.sales / f.ads)), tone: 'plain' } };
}
const formatTimes = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: n < 10 ? 1 : 0 });

function profitCell(f: Finance): Cell {
  if (f.net === null || f.coveredSales <= 0) return quiet(t.unknown);
  const loss = f.net < 0;
  return { text: `${loss ? `${t.loss} ` : ''}${formatShort(Math.abs(f.net))}`, under: { text: formatPct(Math.abs(f.net) / f.coveredSales), tone: 'plain' }, bad: loss };
}
