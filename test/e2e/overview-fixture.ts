import type { Platform, Shop } from '../../src/core/domain';
import type { OverviewActivity, OverviewFigures, OverviewPoint, OverviewReport, OverviewTotals } from '../../src/core/stats/overview';
import type { FinanceFigures, ReplyFigures } from '../../src/core/stats/sources';

/** Tổng quan as it looks with every part filled in, for the visual tour. Every shop, product and number is invented. */

const DAY = 86_400_000;
const MIN = 60_000;
const FROM = Date.parse('2026-11-30T17:00:00.000Z');
const iso = (t: number) => new Date(t).toISOString();

const shop = (id: string, platform: Platform, displayName: string): Shop => ({
  id, platform, displayName, partition: `persist:shop-${id}`, proxy: null, mode: 'auto', dryRun: false, status: 'active', platformShopId: null, color: '#000',
  createdAt: '2026-12-05T00:00:00.000Z', source: 'native', sapoPageId: null, shopManagerId: platform === 'tiktok' ? id : null,
});
export const SHOPS: Shop[] = [shop('sp', 'shopee', 'Bếp Xinh'), shop('sp2', 'shopee', 'Gia dụng An Tâm'), shop('tt', 'tiktok', 'Bếp Xinh TikTok'), shop('lz', 'lazada', 'Kho nồi chảo'), shop('store', 'store', 'Cửa hàng')];

const totals = (revenue: number, orders: number, cancelled: number, returned: number): OverviewTotals => ({ revenue, orders, averageOrder: Math.round(revenue / orders), units: Math.round(orders * 1.3), cancelled, returned });

/** One day of the month. */
const point = (day: number, now: OverviewTotals | null, before: OverviewTotals | null): OverviewPoint => ({ at: iso(FROM + day * DAY), until: iso(FROM + (day + 1) * DAY), revenue: now && now.revenue, orders: now && now.orders, previousRevenue: before && before.revenue, totals: now, before });

/** `kept`: the part of sales that is profit; the goods take what is left. */
function money(sales: number, orders: number, kept: number, over: Partial<FinanceFigures> = {}): FinanceFigures {
  const [fees, ads, operating, net] = [sales * 0.11, sales * 0.06, over.operating ?? 0, sales * kept].map(Math.round) as [number, number, number, number];
  const goods = sales - fees - ads - operating - net - (over.refunds ?? 0) - (over.returnedFees ?? 0);
  return {
    sales, coveredSales: sales, goods, fees, feesEstimated: 0, ordersEstimated: 0, feeParts: { commission: Math.round(fees * 0.6), paymentFee: Math.round(fees * 0.25), tax: Math.round(fees * 0.15) }, ads, operating,
    sharedLeftOut: 0, gross: sales - goods, net, ordersWithoutCost: 0, salesWithoutCost: 0, ordersWithoutFees: 0, salesWithoutFees: 0, gaps: [], received: Math.round(sales * 0.66), returnedFees: 0, refunds: 0, ...over,
  };
}
const replies = (asked: number, minutes: number): ReplyFigures => ({ asked, answered: Math.round(asked * 0.96), medianMs: minutes * MIN, averageMs: minutes * 3 * MIN, claude: { answered: Math.round(asked * 0.6), medianMs: 2 * MIN }, people: { answered: Math.round(asked * 0.36), medianMs: 24 * MIN } });

const row = (t: OverviewTotals | null, before: number | null, over: Partial<OverviewFigures> = {}): OverviewFigures => ({
  totals: t,
  previous: before === null ? null : totals(before, 100, 1, 1),
  completeFrom: null,
  readUntil: null,
  finance: t && money(t.revenue, t.orders, 0.24, { operating: 0, sharedLeftOut: 7_000_000 }),
  replies: null,
  ratings: null,
  ...over,
});
const stars = (average: number) => ({ count: 40, average, stars: [1, 1, 2, 6, 30] as [number, number, number, number, number], completeFrom: null });

const SP = totals(70_200_000, 161, 6, 5);
const SP2 = totals(34_000_000, 80, 3, 2);
const TT = totals(51_900_000, 128, 10, 7);
const LZ = totals(18_350_000, 31, 1, 0);
/** Sales over the counter, recorded since the 9th: nobody writes to it or rates it, and it pays no platform. */
const ST = totals(12_600_000, 38, 1, 0);
const STORE = row(ST, null, { completeFrom: '2026-12-08T17:00:00.000Z', finance: money(ST.revenue, 38, 0.34, { fees: 0, feeParts: {}, ads: null, received: null, sharedLeftOut: 7_000_000, goods: Math.round(ST.revenue * 0.66) }) });
const ALL = totals(187_050_000, 438, 21, 14);
const LONG = 'Chảo chống dính vân đá đáy từ cao cấp kèm nắp kính cường lực và xẻng gỗ';

export function fullReport(): OverviewReport {
  const wave = (i: number, n: number) => Math.round(n * (0.7 + 0.5 * Math.abs(Math.sin(i * 1.7))));
  const days = Array.from({ length: 31 }, (_, i) => i);
  const activity = (n: number): OverviewActivity[] => days.map((i) => (i > 28 ? { orders: null, messages: null } : { orders: wave(i, n), messages: wave(i + 3, n * 1.4) }));
  const board = { source: 'orders' as const, lost: 3, visitors: null, completeFrom: null, readUntil: null, staleSince: null };
  return {
    period: { kind: 'month' },
    from: iso(FROM),
    to: '2026-12-29T08:02:00.000Z',
    previousFrom: '2026-10-31T17:00:00.000Z',
    previousTo: '2026-11-29T08:02:00.000Z',
    generatedAt: '2026-12-29T08:02:00.000Z',
    totals: ALL,
    previous: totals(155_700_000, 371, 18, 12),
    completeFrom: null,
    readUntil: null,
    storeSince: '2026-12-08T17:00:00.000Z',
    finance: money(ALL.revenue, 438, 0.251, { operating: 7_000_000, feesEstimated: 4_000_000, ordersEstimated: 96, refunds: 2_100_000, returnedFees: 900_000, ordersWithoutCost: 14, salesWithoutCost: 3_200_000 }),
    previousFinance: money(155_700_000, 371, 0.258, { operating: 7_000_000 }),
    service: { replies: replies(318, 6), ratings: { count: 87, average: 4.7, stars: [2, 3, 1, 8, 73], completeFrom: null } },
    series: { unit: 'day', buckets: ['day', 'week'], points: days.map((i) => point(i, i > 28 ? null : totals(wave(i, 6_000_000), wave(i + 2, 14), i % 3, i % 7 === 2 ? 2 : 0), i > 29 ? null : totals(wave(i + 1, 5_400_000), wave(i, 12), i % 2, i % 9 === 4 ? 1 : 0))) },
    shops: [
      { ...board, shopId: 'sp', revenue: SP.revenue, previousRevenue: 61_000_000, orders: SP.orders, toShip: 7, needsReply: 2, activity: activity(5) },
      { ...board, shopId: 'sp2', revenue: SP2.revenue, previousRevenue: 29_600_000, orders: SP2.orders, toShip: 1, needsReply: 0, activity: activity(3) },
      { ...board, shopId: 'tt', revenue: TT.revenue, previousRevenue: 42_900_000, orders: TT.orders, toShip: 4, needsReply: 3, activity: activity(4) },
      { ...board, shopId: 'lz', revenue: LZ.revenue, previousRevenue: 19_700_000, orders: LZ.orders, toShip: 0, needsReply: 0, activity: activity(1).map((a) => ({ ...a, messages: null })) },
      { ...board, shopId: 'store', revenue: ST.revenue, previousRevenue: null, orders: ST.orders, toShip: 0, needsReply: 0, completeFrom: '2026-12-08T17:00:00.000Z', activity: activity(1).map((a, i) => ({ orders: i < 8 ? null : a.orders, messages: null })) },
    ],
    compare: {
      platforms: [
        { platform: 'shopee', shopIds: ['sp', 'sp2'], unread: [], ...row(totals(104_200_000, 241, 9, 7), 90_600_000, { replies: replies(200, 4), ratings: stars(4.8) }) },
        { platform: 'tiktok', shopIds: ['tt'], unread: [], ...row(TT, 42_900_000, { replies: replies(100, 41), ratings: stars(4.6) }) },
        { platform: 'lazada', shopIds: ['lz'], unread: [], ...row(LZ, 19_700_000, { finance: money(LZ.revenue, 31, 0.2, { ads: null, feesEstimated: 1, gaps: ['ads'], sharedLeftOut: 7_000_000 }) }) },
        { platform: 'store', shopIds: ['store'], unread: [], ...STORE },
      ],
      shops: [
        { shopId: 'sp', ...row(SP, 61_000_000, { replies: replies(150, 3), ratings: stars(4.9) }) },
        { shopId: 'sp2', ...row(SP2, 29_600_000, { replies: replies(50, 9), ratings: stars(4.7) }) },
        { shopId: 'tt', ...row(TT, 42_900_000, { replies: replies(100, 41), ratings: stars(4.6) }) },
        { shopId: 'lz', ...row(LZ, 19_700_000) },
        { shopId: 'store', ...STORE },
      ],
    },
    todo: { needsReply: 5, waitingOwner: 1, toShip: 12, toConfirm: 0, toShipOnPlatform: 0, toShipAt: null, cancelRequested: 0, unpaid: 3, unpaidOnPlatform: 0, shipping: 41, shippingOnPlatform: 0, unusualOrders: 3, waitingTooLong: 2, badlyRatedProducts: 1, business: { listingsToChange: 7, notFromStock: 2, returnsToReceive: 3, returnsToAnswer: 2, ordersToCheck: 4 }, alerts: { login: 0, loginAt: null, unread: 0, unreadAt: null, failed: 0, failedAt: null, claude: null, goodsLow: 0 } },
    topProducts: {
      units: [LONG, 'Nồi inox 3 đáy', 'Quánh inox có vung', 'Bộ nồi nhôm 5 món', 'Vung kính 26cm', 'Chảo gang 24cm', 'Xửng hấp 2 tầng', 'Ấm đun nước 2 lít', 'Dao thái bản to', 'Thớt gỗ nghiến'].map((name, i) => ({ name, units: 96 - i * 9, revenue: (96 - i * 9) * 240_000, returned: 0, shopIds: ['sp'] })),
      revenue: [],
      returned: [],
      revenueUnknown: 0,
      profit: [{ key: 'a', name: LONG, units: 96, profit: 8_900_000 }, { key: 'b', name: 'Nồi inox 3 đáy', units: 1087, profit: 5_100_000, unitsLeftOut: 1214 }, { key: 'c', name: 'Vung kính 26cm', units: 60, profit: -240_000 }],
      profitUnknown: 4,
      falling: [{ name: 'Nồi inox 3 đáy', units: 46, before: 71 }, { name: 'Quánh inox có vung', units: 18, before: 25 }, { name: LONG, units: 1096, before: 1412 }],
    },
    stock: {
      low: [{ shopId: 'sp', product: LONG, variant: '28cm', stock: 0 }, { shopId: 'tt', product: 'Nồi inox 3 đáy', variant: '', stock: 2 }, { shopId: 'sp2', product: 'Vung kính', variant: '26cm', stock: 4 }],
      lowTotal: 5,
      variants: 120,
      outOfStock: 9,
    },
  };
}

/** The same month at a loss, with ads nobody entered. */
export function lossReport(): OverviewReport {
  const r = fullReport();
  const f = r.finance!;
  return { ...r, finance: { ...f, ads: null, operating: 21_000_000, goods: f.sales - f.fees! - 21_000_000 + 8_300_000, net: -8_300_000, gaps: ['ads'], ordersWithoutFees: 5, salesWithoutFees: 1_400_000 } };
}
