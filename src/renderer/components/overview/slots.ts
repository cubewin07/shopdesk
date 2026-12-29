import type { OverviewPoint, OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import type { ChartMark } from './ColumnChart';
import { vnDate, vnHour, vnMonth, vnRange } from './format';

const t = vi.overview.board;

export type Unit = OverviewReport['series']['unit'];

export function slotName(unit: Unit, p: OverviewPoint): string {
  if (unit === 'hour') return t.hours(vnHour(p.at));
  if (unit === 'week') return vnRange(p.at, p.until, p.at);
  return unit === 'month' ? t.month(vnMonth(p.at)) : vnDate(p.at);
}

/** The part of the period before orders are known, from 0 to 1. With none known at all there is no such part. */
export function unknownPart(values: (number | null)[]): number {
  const first = values.findIndex((v) => v !== null);
  return first < 0 ? 0 : first / values.length;
}

/** Hours are marked where they begin, the others in the middle of their column. Many days are marked now and then, counted from the last. */
export function slotMarks(points: OverviewPoint[], unit: Unit): ChartMark[] {
  const n = points.length;
  if (unit === 'hour') return Array.from({ length: Math.floor(n / 3) + 1 }, (_, i) => ({ at: (i * 3) / n, text: `${i * 3}h`, minor: i % 2 === 1 }));
  const few = n <= 12;
  const every = Math.max(n <= 20 ? 3 : 5, Math.ceil(n / 8));
  return points
    .map((p, i) => ({ at: (i + 0.5) / n, text: unit === 'month' ? t.monthShort(vnMonth(p.at)) : vnDate(p.at), minor: few && i % 2 === 1 }))
    .filter((_, i) => few || (n - 1 - i) % every === 2)
    // In the narrow window only every other mark has room.
    .map((m, i) => (few ? m : { ...m, minor: i % 2 === 1 }));
}
