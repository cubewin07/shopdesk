import type { Shop } from '../../../core/domain';
import type { OverviewReport, OverviewTotals } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { change, formatCount, formatPct, formatVnd, vnDate, vnRange } from './format';

const t = vi.overview.sales;

export const readsOrders = (r: OverviewReport): boolean => r.shops.some((s) => s.source === 'orders');

export type Tone = 'up' | 'down' | 'plain';

/** One number behind the revenue. `note`: its change, or its share of the orders placed. */
export interface Figure {
  id: 'orders' | 'units' | 'average' | 'cancelled' | 'returned';
  value: string;
  note: { text: string; tone: Tone } | null;
}

export interface Sales {
  headline: string;
  /** A sum of money, so it may be set larger than words. */
  money: boolean;
  /** What is behind the headline. */
  detail: string | null;
  change: { text: string; than: string; tone: Tone } | null;
  figures: Figure[];
  /** Shops the headline leaves out. */
  missing: string | null;
}

const names = (list: string[]): string => new Intl.ListFormat('vi').format(list);

/** What the period is compared with: "cùng giờ hôm qua", "1 đến 29/11". */
export const earlierName = (r: OverviewReport): string => t.before[r.period.kind] ?? vnRange(r.previousFrom, r.previousTo, r.generatedAt);

/** Part of the period's orders is missing, so its sales are a part too. */
function incomplete(counted: OverviewReport['shops'], name: (id: string) => string): string | false {
  const short = counted.filter((s) => s.completeFrom !== null);
  const [first] = short;
  if (!first) return false;
  const together = short.every((s) => vnDate(s.completeFrom!) === vnDate(first.completeFrom!));
  if (together && short.length === counted.length && short.length > 1) return t.incompleteAll(vnDate(first.completeFrom!));
  const who = names(short.map((s) => name(s.shopId)).filter(Boolean));
  return together ? t.incomplete(who, vnDate(first.completeFrom!)) : t.incompleteMany(who);
}

/** Reading stopped before the period's end, so its last sales are missing. */
function stopped(counted: OverviewReport['shops'], name: (id: string) => string): string | false {
  const late = counted.filter((s) => s.readUntil !== null);
  const [first] = late;
  if (!first) return false;
  const who = names(late.map((s) => name(s.shopId)).filter(Boolean));
  return late.every((s) => vnDate(s.readUntil!) === vnDate(first.readUntil!)) ? t.readUntil(who, vnDate(first.readUntil!)) : t.readUntilMany(who);
}

/** Sales in words, and only what is known: money from orders, else today's counts, else nothing. */
export function salesOf(r: OverviewReport, shops: Shop[]): Sales {
  const name = (id: string) => shops.find((s) => s.id === id)?.displayName ?? '';
  const counted = r.shops.filter((s) => s.source === 'orders');
  const stores = new Set(shops.filter((s) => s.platform === 'store').map((s) => s.id));
  // `storeSince` says it better: next to other shops a young store takes nothing away from the period.
  const short = r.storeSince ? counted.filter((s) => !stores.has(s.shopId)) : counted;
  const others = r.shops.filter((s) => s.source !== 'orders').map((s) => name(s.shopId)).filter(Boolean);
  const visitors = r.shops.reduce((n, s) => n + (s.visitors ?? 0), 0);
  const seen = visitors > 0 ? t.visitors(formatCount(visitors)) : null;

  if (counted.length > 0) {
    const { totals, previous } = r;
    const sold = totals.orders > 0;
    return {
      headline: sold ? formatVnd(totals.revenue) : t.noOrders[r.period.kind],
      money: sold,
      detail: sold ? null : seen,
      change: previous ? comparison(totals.revenue, previous.revenue, earlierName(r)) : null,
      figures: figuresOf(totals, previous),
      missing: [others.length > 0 && t.missing(names(others)), incomplete(short, name), stopped(counted, name), r.storeSince && t.storeSince(vnDate(r.storeSince))].filter(Boolean).join(' ') || null,
    };
  }

  const known = r.shops.filter((s) => s.orders !== null);
  const orders = known.reduce((n, s) => n + s.orders!, 0);
  const [only] = known;
  let headline: string = t.noFigures;
  if (orders > 0) headline = t.ordersToday(formatCount(orders));
  // One shop's zero says nothing about the shops ShopDesk cannot read.
  else if (only) headline = known.length === 1 && r.shops.length > 1 ? t.noOrdersAt(name(only.shopId)) : t.noOrders[r.period.kind];
  return { headline, money: false, detail: seen, change: null, figures: [], missing: t.missingAll };
}

function comparison(now: number, before: number, than: string): Sales['change'] {
  const c = change(now, before);
  if (c.direction === 'new' || (now === 0 && before === 0)) return null;
  if (c.direction === 'same') return { text: t.same(than), than: '', tone: 'plain' };
  return { text: c.direction === 'up' ? t.up(c.pct) : t.down(c.pct), than: t.than(than, formatVnd(before)), tone: c.direction };
}

/** "Tăng 12%"; null when there is nothing to compare with. */
export function changeNote(now: number | null, before: number | null | undefined): Figure['note'] {
  if (now === null || before === null || before === undefined) return null;
  const c = change(now, before);
  if (c.direction === 'new' || c.direction === 'same') return null;
  return { text: c.direction === 'up' ? t.up(c.pct) : t.down(c.pct), tone: c.direction };
}

function figuresOf(now: OverviewTotals, before: OverviewTotals | null): Figure[] {
  const placed = now.orders + now.cancelled + now.returned;
  if (placed === 0) return [];
  const lost = (id: 'cancelled' | 'returned'): Figure => ({ id, value: formatCount(now[id]), note: now[id] > 0 ? { text: t.share(formatPct(now[id] / placed)), tone: 'plain' } : null });
  return [
    { id: 'orders', value: formatCount(now.orders), note: changeNote(now.orders, before?.orders) },
    { id: 'units', value: formatCount(now.units), note: changeNote(now.units, before?.units) },
    { id: 'average', value: now.averageOrder === null ? '–' : formatVnd(now.averageOrder), note: changeNote(now.averageOrder, before?.averageOrder) },
    lost('cancelled'),
    lost('returned'),
  ];
}
