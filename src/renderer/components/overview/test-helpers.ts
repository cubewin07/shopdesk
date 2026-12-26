import type { OverviewPeriod, OverviewReport } from '../../../core/stats/overview';

/** A report with nothing in it, for tests to fill in. */
export function emptyReport(period: OverviewPeriod = 'today', over: Partial<OverviewReport> = {}): OverviewReport {
  return {
    period,
    from: '2026-12-21T17:00:00.000Z',
    to: '2026-12-22T08:00:00.000Z',
    generatedAt: '2026-12-22T08:00:00.000Z',
    totals: { revenue: 0, orders: 0, averageOrder: null, units: 0, cancelled: 0, returned: 0 },
    previous: null,
    series: { unit: 'hour', points: [] },
    shops: [],
    todo: { needsReply: 0, waitingOwner: 0, toShip: 0, toShipOnPlatform: 0, cancelRequested: 0, unpaid: 0, unpaidOnPlatform: 0, shipping: 0, shippingOnPlatform: 0 },
    topProducts: { units: [], revenue: [], returned: [], revenueUnknown: 0 },
    stock: { low: [], lowTotal: 0, variants: 0, outOfStock: 0 },
    ...over,
  };
}
