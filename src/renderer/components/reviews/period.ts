import { PERIOD_KINDS, periodWindow, vnDate, type PeriodSpec } from '../../../core/stats/period';
import { REVIEW_DAYS } from '../../../core/reviews/review-days';
import { DAY_MS } from '../../../core/stats/vn-time';

/** Ratings come slowly, so this page also has the 90 days ShopDesk reads back. */
export type CarePeriod = PeriodSpec | { kind: '90d' };
export const CARE_PERIODS = ['7d', '30d', '90d', ...PERIOD_KINDS.filter((k) => k !== '7d' && k !== '30d'), 'custom'] as const satisfies readonly CarePeriod['kind'][];

/** The same period in the words the statistics know. */
export const specOf = (p: CarePeriod, now = Date.now()): PeriodSpec => (p.kind === '90d' ? { kind: 'custom', from: vnDate(now - (REVIEW_DAYS - 1) * DAY_MS), to: vnDate(now) } : p);

/** From when until when, to ask for reviews. The end is that of the whole period, so it stays the same while time passes. */
export function duringOf(p: CarePeriod, now = Date.now()): { from: string; to: string } {
  const w = periodWindow(specOf(p, now), now);
  return { from: new Date(w.from).toISOString(), to: new Date(w.chartTo).toISOString() };
}
