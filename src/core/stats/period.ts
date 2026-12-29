import { z } from 'zod';
import { DAY_MS, HOUR_MS, vnDayStart } from './vn-time';

/** The periods every figure can be asked for (docs/superpowers/specs/2026-12-29-overview-money-design.md §3). */
export const PERIOD_KINDS = ['today', 'yesterday', '7d', '30d', 'week', 'month', 'last_month', 'quarter', 'year'] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];
/** `YYYY-MM-DD` in Vietnam. */
export type VnDate = string;
/** `custom` includes both days. */
export type PeriodSpec = { kind: PeriodKind } | { kind: 'custom'; from: VnDate; to: VnDate };

export const BUCKETS = ['hour', 'day', 'week', 'month'] as const;
export type Bucket = (typeof BUCKETS)[number];

export interface PeriodWindow {
  from: number;
  /** Exclusive; now, while the period is still running. */
  to: number;
  previousFrom: number;
  previousTo: number;
  /** End of the chart, which shows the whole period even while it is running. */
  chartTo: number;
  bucket: Bucket;
  /** The columns the owner can choose between. */
  buckets: Bucket[];
  /** The start of each column, then the end of the last: one more than there are columns. */
  edges: number[];
  /** The earlier period's columns, in step with `edges`. */
  previousEdges: number[];
}

const VN_OFFSET = 7 * HOUR_MS;
const MIN_COLUMNS = 2;
const MAX_COLUMNS = 62;
const MAX_CUSTOM_DAYS = 3 * 366;

export const vnDate = (t: number): VnDate => new Date(t + VN_OFFSET).toISOString().slice(0, 10);
/** Midnight in Vietnam at the start of that day. */
export const vnDateStart = (d: VnDate): number => Date.parse(`${d}T00:00:00.000Z`) - VN_OFFSET;

/** The first of the month `add` months from the one `t` is in. */
export function vnMonthStart(t: number, add = 0): number {
  const d = new Date(t + VN_OFFSET);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + add, 1) - VN_OFFSET;
}
function vnWeekStart(t: number): number {
  const day = vnDayStart(t);
  return day - ((new Date(day + VN_OFFSET).getUTCDay() + 6) % 7) * DAY_MS;
}

export const VnDateSchema = z.string().refine((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00.000Z`)) && new Date(`${d}T00:00:00.000Z`).toISOString().startsWith(d), 'not a date');
export const PeriodSpecSchema = z.union([
  z.object({ kind: z.enum(PERIOD_KINDS) }),
  z
    .object({ kind: z.literal('custom'), from: VnDateSchema, to: VnDateSchema })
    .refine((p) => p.from <= p.to && vnDateStart(p.to) - vnDateStart(p.from) < MAX_CUSTOM_DAYS * DAY_MS, 'not a period'),
]);

interface Span {
  from: number;
  /** The end of the whole period, reached or not. */
  end: number;
  previousFrom: number;
  /** The end of the whole earlier period. */
  previousEnd: number;
}

function spanOf(spec: PeriodSpec, now: number): Span {
  const today = vnDayStart(now);
  const days = (from: number, n: number): Span => ({ from, end: from + n * DAY_MS, previousFrom: from - n * DAY_MS, previousEnd: from });
  const months = (first: number, n: number): Span => ({ from: vnMonthStart(now, first), end: vnMonthStart(now, first + n), previousFrom: vnMonthStart(now, first - n), previousEnd: vnMonthStart(now, first) });
  const month = new Date(now + VN_OFFSET).getUTCMonth();
  switch (spec.kind) {
    case 'today':
      return days(today, 1);
    case 'yesterday':
      return days(today - DAY_MS, 1);
    case '7d':
      return days(today - 6 * DAY_MS, 7);
    case '30d':
      return days(today - 29 * DAY_MS, 30);
    case 'week':
      return days(vnWeekStart(now), 7);
    case 'month':
      return months(0, 1);
    case 'last_month':
      return months(-1, 1);
    case 'quarter':
      return months(-(month % 3), 3);
    case 'year':
      return months(-month, 12);
    case 'custom':
      return days(vnDateStart(spec.from), Math.round((vnDateStart(spec.to) - vnDateStart(spec.from)) / DAY_MS) + 1);
  }
}

function edgesOf(from: number, end: number, bucket: Bucket): number[] {
  const next = (t: number): number => {
    switch (bucket) {
      case 'hour':
        return t + HOUR_MS;
      case 'day':
        return t + DAY_MS;
      case 'week':
        return vnWeekStart(t) + 7 * DAY_MS;
      case 'month':
        return vnMonthStart(t, 1);
    }
  };
  const out = [from];
  for (let t = next(from); t < end; t = next(t)) out.push(t);
  return [...out, end];
}

/**
 * The earlier columns run beside the current ones, so there are exactly as many. Days and weeks start as far into their
 * period as the ones they stand beside: a calendar week of another month begins on another day. Months of a quarter or
 * a year are calendar months in both. What a longer earlier period has more stands beside nothing, and an earlier
 * column that is missing is empty.
 */
function earlierEdges(s: Span, edges: readonly number[], calendarMonths: boolean): number[] {
  if (calendarMonths) return edgesOf(s.previousFrom, s.previousEnd, 'month').slice(0, edges.length);
  return edges.map((e) => Math.min(s.previousFrom + (e - s.from), s.previousEnd));
}

/** From when to when, what to compare with, and the columns to draw. */
export function periodWindow(spec: PeriodSpec, now: number, wanted?: Bucket): PeriodWindow {
  const s = spanOf(spec, now);
  const running = s.end > now;
  // `now` itself belongs to the period.
  const to = running ? now + 1 : s.end;
  const previousTo = running ? Math.min(s.previousFrom + (to - s.from), s.previousEnd) : s.previousEnd;
  const days = Math.round((s.end - s.from) / DAY_MS);
  const fits = (b: Bucket) => {
    const n = edgesOf(s.from, s.end, b).length - 1;
    return n >= MIN_COLUMNS && n <= MAX_COLUMNS;
  };
  const buckets: Bucket[] = days <= 1 ? ['hour'] : BUCKETS.filter((b) => b !== 'hour' && fits(b));
  const usual: Bucket = days <= 1 ? 'hour' : days <= 62 ? 'day' : days <= 26 * 7 ? 'week' : 'month';
  const bucket = wanted && buckets.includes(wanted) ? wanted : usual;
  const edges = edgesOf(s.from, s.end, bucket);
  return { from: s.from, to, previousFrom: s.previousFrom, previousTo, chartTo: s.end, bucket, buckets, edges, previousEdges: earlierEdges(s, edges, bucket === 'month' && spec.kind !== 'custom') };
}
