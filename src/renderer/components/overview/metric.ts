import type { OverviewTotals } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { formatCount, formatShort, formatVnd } from './format';
import type { Figure } from './sales';

const t = vi.overview;

/** What the chart draws: sales, or one of the figures behind them. */
export type Metric = 'revenue' | Figure['id'];

const KEY = { revenue: 'revenue', orders: 'orders', units: 'units', average: 'averageOrder', cancelled: 'cancelled', returned: 'returned' } as const satisfies Record<Metric, keyof OverviewTotals>;
const isMoney = (m: Metric): boolean => m === 'revenue' || m === 'average';

export const metricName = (m: Metric): string => (m === 'revenue' ? t.board.columns.revenue : t.sales.figures[m]);
/** Null when it isn't known, or when there is none, like the average of no orders. */
export const metricOf = (totals: OverviewTotals | null, m: Metric): number | null => totals && totals[KEY[m]];
/** With its unit: "5.682.340 ₫", "13 đơn", "17 cái". */
export const sayMetric = (m: Metric, n: number): string => (isMoney(m) ? formatVnd(n) : m === 'units' ? t.products.pieces(formatCount(n)) : t.board.ordersIn(n));
/** For the axis. */
export const shortMetric = (m: Metric): ((n: number) => string) => (isMoney(m) ? formatShort : formatCount);
