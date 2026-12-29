import type { Shop } from '../../core/domain';
import type { OutCell, OutColumn, OutSheet } from '../../core/sheet/write-xlsx';
import type { OverviewFigures, OverviewReport, OverviewTotals } from '../../core/stats/overview';
import { PRODUCT_RANKINGS } from '../../core/stats/product-ranks';
import type { FinanceFigures } from '../../core/stats/sources';
import { compareRows, COMPARE_VIEWS, compareViews, sharedLeftOut, type CompareRow, type CompareView } from '../../renderer/components/overview/compare-rows';
import { formatCount, vnDate } from '../../renderer/components/overview/format';
import { moneyPath } from '../../renderer/components/overview/money';
import { profitGap } from '../../renderer/components/overview/product-rows';
import { readsOrders, salesOf } from '../../renderer/components/overview/sales';
import { vi } from '../../renderer/i18n/vi';
import { platformName } from '../../shared/labels.vi';
import { coverSheet, fullDays, moment, periodText, shopName, shopPlatform } from './cover';

const t = vi.exports;
const o = vi.overview;
const minutes = (ms: number | null | undefined): number | null => (ms === null || ms === undefined ? null : Math.round(ms / 6_000) / 10);
const score = (n: number | null | undefined): number | null => (n === null || n === undefined ? null : Math.round(n * 100) / 100);

export interface ReportScope {
  /** "Tất cả sàn và shop", "Shopee". */
  name: string;
  everything: boolean;
}

/** Everything the page says about figures that are incomplete, estimated or left out. The PDF ends with it, the workbook starts with it. */
export function reportNotes(r: OverviewReport, shops: Shop[], { everything }: ReportScope): string[] {
  const money = moneyPath(r, everything);
  const { replies, ratings } = r.service;
  const without = (ids: readonly string[] | undefined, says: (names: string) => string) => {
    const names = (ids ?? []).map((id) => shopName(shops, id)).filter(Boolean);
    return names.length > 0 && says(names.join(', '));
  };
  const views = compareViews(r);
  const p = r.topProducts;
  return [
    salesOf(r, shops).missing,
    ...r.shops.map((s) => s.staleSince && t.cover.stopped(shopName(shops, s.shopId), vnDate(s.staleSince))),
    ...(money.kind === 'known' ? money.notes.map((n) => n.text) : [money.text]),
    ...views.map((v) => sharedLeftOut(v, compareRows(v, r, shops))),
    readsOrders(r) && p.revenueUnknown > 0 && o.products.revenueUnknown(formatCount(p.revenueUnknown)),
    readsOrders(r) && profitGap(r).note,
    replies ? replies.completeFrom && vi.care.since(vnDate(replies.completeFrom)) : o.service.noReplies,
    without(replies?.unread, (names) => vi.care.unreadShops(names)),
    ratings ? ratings.completeFrom && t.cover.ratingsFrom(vnDate(ratings.completeFrom)) : o.service.noRatings,
    without(ratings?.unread, (names) => t.cover.ratingsNever(names)),
    readsOrders(r) && o.sales.rule,
  ].filter((n): n is string => Boolean(n)).filter((n, i, all) => all.indexOf(n) === i);
}

/** Tổng quan as a workbook, a sheet for each part. */
export function reportSheets(r: OverviewReport, shops: Shop[], scope: ReportScope): OutSheet[] {
  const more = r.stock.lowTotal - r.stock.low.length;
  return [
    coverSheet(
      [
        [t.cover.what, t.kinds.report],
        [t.cover.period, periodText(r.period.kind, r.from, r.to)],
        [t.cover.comparedWith, [o.sales.before[r.period.kind], fullDays(r.previousFrom, r.previousTo)].filter(Boolean).join(', ')],
        [t.cover.scope, scope.name],
        [t.cover.madeAt, moment(new Date(r.generatedAt))],
      ],
      [...reportNotes(r, shops, scope), ...(readsOrders(r) ? [t.cover.moreInPart] : []), ...(more > 0 ? [o.stock.more(more)] : [])],
    ),
    figures(r, shops, scope),
    series(r),
    ...COMPARE_VIEWS.filter((v) => r.compare[v].length > 0).map((v) => compare(v, r, shops)),
    products(r),
    stock(r, shops),
    service(r),
  ];
}

/** Refunds and the fees of orders that came back. Only the platforms' payouts say them, so before the first one 0 would be a guess. */
const returnsOf = (f: FinanceFigures, storeOnly: boolean): number | null => f.refunds + f.returnedFees || (f.received === null && !storeOnly ? null : 0);

function figures(r: OverviewReport, shops: Shop[], scope: ReportScope): OutSheet {
  const c = t.figures.columns;
  // Without orders there are no sales, which is not the same as sales of 0.
  const known = readsOrders(r);
  const now = known ? r.totals : null;
  const total = (label: string, key: keyof OverviewTotals): OutCell[] => [label, now?.[key] ?? null, r.previous?.[key] ?? null, now ? null : t.figures.unknown];
  const [f, before] = [r.finance, r.previousFinance];
  const path = moneyPath(r, scope.everything);
  const why = path.kind === 'unknown' ? path.text : null;
  const money = (label: string, of: (x: FinanceFigures) => number | null, note: string | null): OutCell[] => [label, f && of(f), before && of(before), note];
  const storeOnly = known && r.shops.every((s) => s.source !== 'orders' || shops.find((x) => x.id === s.shopId)?.platform === 'store');
  const returns = (f: FinanceFigures) => returnsOf(f, storeOnly);
  const cost = (label: string, key: 'ads' | 'operating') => money(label, (x) => x[key], !f ? t.figures.unknown : f[key] === null ? o.money.notEntered : null);
  return {
    name: t.figures.sheet,
    columns: [{ header: c.item, width: 34 }, { header: c.now, format: 'money', width: 18 }, { header: c.before, format: 'money', width: 18 }, { header: c.note, width: 80 }],
    rows: [
      [t.figures.revenue, now?.revenue ?? null, r.previous?.revenue ?? null, now ? (r.previous ? null : t.figures.noBefore) : t.figures.unknown],
      total(o.sales.figures.orders, 'orders'),
      total(o.sales.figures.units, 'units'),
      total(o.sales.figures.average, 'averageOrder'),
      total(o.sales.figures.cancelled, 'cancelled'),
      total(o.sales.figures.returned, 'returned'),
      money(t.figures.covered, (x) => x.coveredSales, null),
      money(o.money.parts.goods, (x) => x.goods, f && f.goods !== null ? null : (why ?? t.figures.unknown)),
      money(o.money.parts.fees, (x) => x.fees, !f || f.fees === null ? (why ?? t.figures.unknown) : f.ordersEstimated > 0 ? t.figures.estimated(formatCount(f.ordersEstimated)) : null),
      money(o.money.parts.returns, returns, f && returns(f) !== null ? null : t.figures.unknown),
      cost(o.money.parts.ads, 'ads'),
      cost(o.money.parts.operating, 'operating'),
      money(o.money.parts.net, (x) => x.net, why),
      money(t.figures.received, (x) => x.received, null),
    ],
  };
}

function series(r: OverviewReport): OutSheet {
  const { unit, points } = r.series;
  const c = t.series.columns;
  return {
    name: t.series.sheet[unit],
    columns: [{ header: c.from, format: unit === 'hour' ? 'datetime' : 'date' }, { header: c.revenue, format: 'money' }, { header: c.orders, format: 'number' }, { header: c.before, format: 'money' }, { header: c.note }],
    // Columns still to come are on the board for its shape only.
    rows: points.filter((p) => p.at <= r.generatedAt).map((p) => [new Date(p.at), p.revenue, p.orders, p.previousRevenue, p.revenue === null ? t.figures.unknown : null]),
  };
}

function compare(view: CompareView, r: OverviewReport, shops: Shop[]): OutSheet {
  const c = t.compare.columns;
  const money = (header: string): OutColumn => ({ header, format: 'money' });
  const count = (header: string): OutColumn => ({ header, format: 'number' });
  const cells = ({ f, note, platform }: CompareRow): OutCell[] => {
    const { totals, finance, replies, ratings }: OverviewFigures = f;
    const says = [note, !totals && o.compare.unread, finance && finance.ads === null && `${c.ads}: ${o.compare.notEntered.toLowerCase()}`, finance && finance.net === null && `${c.net}: ${o.compare.unknown.toLowerCase()}`];
    return [
      totals?.revenue ?? null, f.previous?.revenue ?? null, totals?.orders ?? null, totals?.units ?? null, totals?.cancelled ?? null, totals?.returned ?? null,
      finance?.coveredSales ?? null, finance?.goods ?? null, finance?.fees ?? null, finance?.ordersEstimated ?? null, finance && returnsOf(finance, platform === 'store'), finance?.ads ?? null, finance?.operating ?? null, finance?.net ?? null,
      replies?.asked ?? null, replies?.answered ?? null, minutes(replies?.medianMs), ratings?.count ?? null, score(ratings?.average),
      says.filter(Boolean).join('. ') || null,
    ];
  };
  return {
    name: t.compare.sheets[view],
    columns: [
      ...(view === 'shops' ? [{ header: c.shop }] : []),
      { header: c.platform, width: 16 },
      money(c.revenue), money(c.before), count(c.orders), count(c.units), count(c.cancelled), count(c.returned),
      money(c.covered), money(c.goods), money(c.fees), count(c.estimated), money(c.returns), money(c.ads), money(c.operating), money(c.net),
      count(c.asked), count(c.answered), count(c.wait), count(c.ratings), count(c.average),
      { header: c.note, width: 60 },
    ],
    rows: compareRows(view, r, shops).map((row) => [...(view === 'shops' ? [row.name] : []), platformName[row.platform], ...cells(row)]),
  };
}

function products(r: OverviewReport): OutSheet {
  const p = r.topProducts;
  const c = t.products.columns;
  const sold = (x: OverviewReport['topProducts']['units'][number]): OutCell[] => [x.name, x.units, null, x.revenue, null, null, x.returned];
  const rows: Record<(typeof PRODUCT_RANKINGS)[number], OutCell[][]> = {
    units: p.units.map(sold),
    revenue: p.revenue.map(sold),
    profit: p.profit.map((x) => [x.name, x.units + (x.unitsLeftOut ?? 0), null, null, x.profit, x.units, null]),
    returned: p.returned.map(sold),
    falling: (p.falling ?? []).map((x) => [x.name, x.units, x.before, null, null, null, null]),
  };
  return {
    name: t.products.sheet,
    columns: [
      { header: c.rank, width: 14 }, { header: c.place, format: 'number', width: 8 }, { header: c.name, width: 60 }, { header: c.units, format: 'number' },
      { header: c.before, format: 'number' }, { header: c.revenue, format: 'money' }, { header: c.profit, format: 'money' }, { header: c.profitUnits, format: 'number' }, { header: c.returned, format: 'number' },
    ],
    rows: PRODUCT_RANKINGS.flatMap((rank) => rows[rank].map((cells, i) => [o.products.ranks[rank], i + 1, ...cells])),
  };
}

function stock(r: OverviewReport, shops: Shop[]): OutSheet {
  const c = t.stock.columns;
  return {
    name: t.stock.sheet,
    columns: [{ header: c.shop }, { header: c.platform, width: 16 }, { header: c.name, width: 60 }, { header: c.variant }, { header: c.left, format: 'number' }],
    rows: r.stock.low.map((v) => [shopName(shops, v.shopId), shopPlatform(shops, v.shopId), v.product, v.variant || null, v.stock]),
  };
}

function service(r: OverviewReport): OutSheet {
  const s = t.service;
  const { replies, ratings } = r.service;
  const reply = (label: string, value: number | null | undefined): OutCell[] => [label, value ?? null, replies ? null : o.service.noReplies];
  const rating = (label: string, value: number | null | undefined): OutCell[] => [label, value ?? null, ratings ? null : o.service.noRatings];
  return {
    name: s.sheet,
    columns: [{ header: s.columns.item, width: 34 }, { header: s.columns.value, format: 'number' }, { header: s.columns.note, width: 70 }],
    rows: [
      reply(s.asked, replies?.asked),
      reply(s.answered, replies?.answered),
      reply(s.median, minutes(replies?.medianMs)),
      reply(s.average, minutes(replies?.averageMs)),
      reply(s.claude, replies?.claude.answered),
      reply(s.claudeMedian, minutes(replies?.claude.medianMs)),
      reply(s.people, replies?.people.answered),
      reply(s.peopleMedian, minutes(replies?.people.medianMs)),
      rating(s.ratings, ratings?.count),
      rating(s.score, score(ratings?.average)),
      ...([5, 4, 3, 2, 1] as const).map((n) => rating(s.star(n), ratings?.stars[n - 1])),
    ],
  };
}
