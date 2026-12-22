import type { Shop } from '../../../core/domain';
import type { OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { change, formatCount, formatVnd } from './format';

const t = vi.overview.sales;

export interface Sales {
  headline: string;
  /** A sum of money, so it may be set larger than words. */
  money: boolean;
  /** What is behind the headline. */
  detail: string | null;
  change: { text: string; than: string; tone: 'up' | 'down' | 'plain' } | null;
  lost: string | null;
  /** Shops the headline leaves out. */
  missing: string | null;
}

/** Sales in words, and only what is known: money from orders, else today's counts, else nothing. */
export function salesOf(r: OverviewReport, shops: Shop[]): Sales {
  const name = (id: string) => shops.find((s) => s.id === id)?.displayName ?? '';
  const counted = r.shops.filter((s) => s.source === 'orders');
  const others = r.shops.filter((s) => s.source !== 'orders').map((s) => name(s.shopId)).filter(Boolean);
  const visitors = r.shops.reduce((n, s) => n + (s.visitors ?? 0), 0);
  const seen = visitors > 0 ? t.visitors(formatCount(visitors)) : null;

  if (counted.length > 0) {
    const { totals, previous } = r;
    const lost = [totals.cancelled > 0 && t.cancelled(formatCount(totals.cancelled)), totals.returned > 0 && t.returned(formatCount(totals.returned))].filter(Boolean).join(' ');
    const sold = totals.orders > 0;
    return {
      headline: sold ? formatVnd(totals.revenue) : t.noOrders[r.period],
      money: sold,
      detail: sold ? t.from(formatCount(totals.orders), formatCount(totals.units), formatVnd(totals.averageOrder ?? 0)) : seen,
      change: previous ? comparison(totals.revenue, previous.revenue, t.before[r.period]) : null,
      lost: lost || null,
      missing: others.length > 0 ? t.missing(new Intl.ListFormat('vi').format(others)) : null,
    };
  }

  const known = r.shops.filter((s) => s.orders !== null);
  const orders = known.reduce((n, s) => n + s.orders!, 0);
  const [only] = known;
  let headline: string = t.noFigures;
  if (orders > 0) headline = t.ordersToday(formatCount(orders));
  // One shop's zero says nothing about the shops ShopDesk cannot read.
  else if (only) headline = known.length === 1 && r.shops.length > 1 ? t.noOrdersAt(name(only.shopId)) : t.noOrders[r.period];
  return { headline, money: false, detail: seen, change: null, lost: null, missing: t.missingAll };
}

function comparison(now: number, before: number, than: string): Sales['change'] {
  const c = change(now, before);
  if (c.direction === 'new' || (now === 0 && before === 0)) return null;
  if (c.direction === 'same') return { text: t.same(than), than: '', tone: 'plain' };
  return { text: c.direction === 'up' ? t.up(c.pct) : t.down(c.pct), than: t.than(than), tone: c.direction };
}
