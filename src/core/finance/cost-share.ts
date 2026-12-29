import { vnDate, vnDateStart, vnMonthStart, type VnDate } from '../stats/period';
import { DAY_MS } from '../stats/vn-time';
import type { StoredCost } from './costs-store';

/** The first and last day, both included, that a stretch of time touches. */
export const daysOf = (from: number, to: number): [VnDate, VnDate] => [vnDate(from), vnDate(to - 1)];

/**
 * What a cost weighs on the days from `first` to `last`, both included. A monthly one is spread evenly over
 * the days of its month, so that the parts of a month add up to exactly its amount. Today counts as a whole day.
 */
export function shareOfCost(c: Pick<StoredCost, 'amount' | 'spread' | 'onDay'>, first: VnDate, last: VnDate): number {
  if (c.spread === 'day') return c.onDay >= first && c.onDay <= last ? c.amount : 0;
  const start = vnMonthStart(vnDateStart(c.onDay));
  const days = Math.round((vnMonthStart(start, 1) - start) / DAY_MS);
  const dayIn = (t: number) => Math.min(days, Math.max(0, Math.round((t - start) / DAY_MS)));
  const upTo = (d: number) => Math.round((c.amount * d) / days);
  return upTo(dayIn(vnDateStart(last) + DAY_MS)) - upTo(dayIn(vnDateStart(first)));
}
