import type { OverviewPoint, OverviewQuery, OverviewReport, OverviewTotals } from '../../../core/stats/overview';
import type { FinanceFigures } from '../../../core/stats/sources';

/** A report with nothing in it, for tests to fill in. */
export function emptyReport(query: OverviewQuery = { period: { kind: 'today' } }, over: Partial<OverviewReport> = {}): OverviewReport {
  return {
    period: query.period,
    from: '2026-12-21T17:00:00.000Z',
    to: '2026-12-22T08:00:00.000Z',
    previousFrom: '2026-12-20T17:00:00.000Z',
    previousTo: '2026-12-21T08:00:00.000Z',
    generatedAt: '2026-12-22T08:00:00.000Z',
    totals: { revenue: 0, orders: 0, averageOrder: null, units: 0, cancelled: 0, returned: 0 },
    previous: null,
    completeFrom: null,
    readUntil: null,
    storeSince: null,
    finance: null,
    previousFinance: null,
    service: { replies: null, ratings: null },
    series: { unit: 'hour', buckets: ['hour'], points: [] },
    shops: [],
    compare: { platforms: [], shops: [] },
    todo: {
      needsReply: 0,
      waitingOwner: 0,
      toShip: 0,
      toConfirm: 0,
      toShipOnPlatform: 0,
      toShipAt: null,
      cancelRequested: 0,
      unpaid: 0,
      unpaidOnPlatform: 0,
      shipping: 0,
      shippingOnPlatform: 0,
      unusualOrders: 0,
      waitingTooLong: 0,
      badlyRatedProducts: 0,
      business: { listingsToChange: 0, notFromStock: 0, returnsToReceive: 0, returnsToAnswer: 0, ordersToCheck: 0 },
      alerts: { login: 0, loginAt: null, unread: 0, unreadAt: null, failed: 0, failedAt: null, claude: null, goodsLow: 0 },
    },
    topProducts: { units: [], revenue: [], returned: [], revenueUnknown: 0, profit: [], profitUnknown: 0, falling: null },
    stock: { low: [], lowTotal: 0, variants: 0, outOfStock: 0 },
    ...over,
  };
}

/** One column of the chart. `over` names what a test looks at; the rest follows from sales and orders. */
export function point(at: string, until: string, revenue: number | null, orders: number | null, previousRevenue: number | null = null, over: Partial<OverviewTotals> = {}): OverviewPoint {
  const of = (sales: number, n: number): OverviewTotals => ({ revenue: sales, orders: n, averageOrder: n > 0 ? Math.round(sales / n) : null, units: n, cancelled: 0, returned: 0 });
  return { at, until, revenue, orders, previousRevenue, totals: revenue === null ? null : { ...of(revenue, orders ?? 0), ...over }, before: previousRevenue === null ? null : of(previousRevenue, 1) };
}

/** Money of a good month: everything known, 25% kept. */
export function finance(over: Partial<FinanceFigures> = {}): FinanceFigures {
  return {
    sales: 100_000_000,
    coveredSales: 100_000_000,
    goods: 54_000_000,
    fees: 11_000_000,
    feesEstimated: 0,
    ordersEstimated: 0,
    feeParts: {},
    ads: 6_000_000,
    operating: 4_000_000,
    sharedLeftOut: 0,
    gross: 46_000_000,
    net: 25_000_000,
    ordersWithoutCost: 0,
    salesWithoutCost: 0,
    ordersWithoutFees: 0,
    salesWithoutFees: 0,
    gaps: [],
    received: null,
    returnedFees: 0,
    refunds: 0,
    ...over,
  };
}
