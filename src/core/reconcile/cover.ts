import { vnDateStart } from '../stats/period';
import { DAY_MS, vnDayStart } from '../stats/vn-time';

/** A stretch of time that files were read for. Epoch ms, whole days in Vietnam; `to` is exclusive. */
export interface Span {
  from: number;
  to: number;
}

/** Whole days from the first moment to the last. A day (`YYYY-MM-DD`) or an instant. */
export function daysSpan(first: string, last: string): Span {
  const at = (v: string) => (v.length === 10 ? vnDateStart(v) : Date.parse(v));
  return { from: vnDayStart(at(first)), to: vnDayStart(at(last)) + DAY_MS };
}

/** Joins spans that touch, or lie at most `gapDays` whole days apart. */
export function joinSpans(spans: readonly Span[], gapDays: number): Span[] {
  const out: Span[] = [];
  for (const s of spans.toSorted((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && s.from - last.to <= gapDays * DAY_MS) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out;
}

/** Whether one stretch holds all of it. */
export const covers = (spans: readonly Span[], from: number, to: number): boolean => spans.some((s) => s.from <= from && s.to >= to);
