import { isOnline, type Shop } from '../../core/domain';
import type { CostsQuery, CostsReport } from '../../core/finance/costs-report';
import type { OrderFilter, OrdersPage } from '../../core/orders/orders-store';
import { ORDER_RESULTS } from '../../core/reconcile/order-check';
import type { ReconciledOrder, ReconcileQuery, ReconcileReport } from '../../core/reconcile/reconcile';
import type { ReviewFilter, ReviewSummary, StoredReview } from '../../core/reviews/reviews-store';
import type { OutCell, OutColumn, OutSheet } from '../../core/sheet/write-xlsx';
import { ORDERS_STALE_MS, type OrderRead } from '../../core/stats/shop-sync-store';
import { formatCount, formatVnd } from '../../renderer/components/overview/format';
import { whyOf } from '../../renderer/components/money/reconcile/text';
import { orderStatusLabel } from '../../renderer/components/orders/format';
import { vi } from '../../renderer/i18n/vi';
import { platformName } from '../../shared/labels.vi';
import { unusualReason } from '../../shared/unusual.vi';
import { at, coverSheet, fullDay, fullDays, moment, scopeText, shopName, shopPlatform, type CoverLine } from './cover';

const t = vi.exports;
const cover = t.cover;

/** A list ready to be written: its sheets, how many rows it has, and what it covers in a few words without anybody's name in them. */
export interface ListFile {
  sheets: OutSheet[];
  rows: number;
  covers: string;
}
const text = (header: string, width?: number): OutColumn => ({ header, ...(width && { width }) });
const money = (header: string): OutColumn => ({ header, format: 'money' });
const count = (header: string): OutColumn => ({ header, format: 'number' });
const date = (header: string): OutColumn => ({ header, format: 'date' });
const dateTime = (header: string): OutColumn => ({ header, format: 'datetime' });
const names = (list: readonly Shop[]): string => list.map((s) => s.displayName).join(', ');
/** Đơn hàng filters by this computer's own days. */
const localDay = (iso: string): string => new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
const said = (parts: readonly (string | false | null | undefined)[]): string => parts.filter(Boolean).join(', ');

export function ordersFile(page: OrdersPage, f: OrderFilter, shops: Shop[], reads: readonly OrderRead[], now: Date): ListFile {
  const c = t.orders.columns;
  const i = t.orders.item;
  const { orders } = page;
  // Sources that give no total store 0, and nobody sells for 0 ₫.
  const total = (o: (typeof orders)[number]) => (o.total === 0 && shops.find((s) => s.id === o.shopId)?.platform !== 'store' ? null : o.total);
  const foreign = orders.some((o) => o.currency !== 'VND');
  const status = (o: (typeof orders)[number]): string => {
    const shop = shops.find((s) => s.id === o.shopId);
    return shop ? orderStatusLabel(shop.platform, o.status) : vi.orderStatus[o.status];
  };
  const [from, to] = [f.from && localDay(f.from), f.to && localDay(f.to)];
  const days = from && to ? (from === to ? from : `${from} đến ${to}`) : from ? `${cover.from.toLowerCase()} ${from}` : to ? `${cover.until.toLowerCase()} ${to}` : cover.anyDay;
  const statuses = f.unusual ? cover.unusual : f.statuses ? f.statuses.map((s) => vi.orderStatus[s]).join(', ') : vi.orders.allStatuses;
  const lines: CoverLine[] = [
    [cover.what, t.kinds.orders],
    [cover.rows, formatCount(orders.length)],
    [cover.period, days],
    [cover.scope, scopeText(shops, f)],
    [cover.status, statuses],
    ...(f.search ? [[cover.search, f.search] satisfies CoverLine] : []),
    [cover.sort, cover.sorts[f.sort?.by ?? 'date'][f.sort?.dir ?? 'desc']],
    [cover.madeAt, moment(now)],
  ];
  const mine = shops.filter((s) => isOnline(s) && (!f.shopId || s.id === f.shopId) && (!f.platform || s.platform === f.platform));
  const read = new Map(reads.map((r) => [r.shopId, r.syncedAt]));
  const never = mine.filter((s) => !read.has(s.id));
  const notes = [
    ...mine.flatMap((s) => (read.has(s.id) && now.getTime() - Date.parse(read.get(s.id)!) > ORDERS_STALE_MS ? [cover.stopped(s.displayName, fullDay(read.get(s.id)!))] : [])),
    ...(never.length > 0 ? [cover.neverRead(names(never))] : []),
    ...(orders.some((o) => total(o) === null) ? [t.orders.noTotal] : []),
  ];
  return {
    rows: orders.length,
    covers: said([days, scopeText(shops, f), (f.unusual || f.statuses) && statuses]),
    sheets: [
      coverSheet(lines, notes),
      {
        name: t.orders.sheet,
        columns: [text(c.shop), text(c.platform, 14), text(c.id), text(c.buyer), text(c.items, 60), count(c.units), money(c.total), ...(foreign ? [text(c.currency, 12)] : []), text(c.status, 20), text(c.flags, 40), text(c.tracking), dateTime(c.placedAt)],
        rows: orders.map((o) => [
          shopName(shops, o.shopId),
          shopPlatform(shops, o.shopId),
          o.platformOrderId,
          o.buyerName || o.buyerId || null,
          o.items.map((x) => (x.unnamed ? x.name : `${x.name}${x.variant ? ` (${x.variant})` : ''} ×${x.quantity}`)).join('; '),
          o.items.reduce((n, x) => n + x.quantity, 0),
          total(o),
          ...(foreign ? [o.currency] : []),
          status(o),
          o.flags.map((x) => `${unusualReason[x.reason]}: ${x.detail}`).join('; ') || null,
          o.trackingNo ?? null,
          at(o.createdAt),
        ]),
      },
      {
        name: t.orders.items,
        columns: [text(c.id), text(c.shop), text(i.name, 60), text(i.variant), text(i.sku), count(i.quantity), money(i.price), text(c.status, 20), dateTime(c.placedAt)],
        // A line's price is 0 where the source only gives the order's total.
        rows: orders.flatMap((o) => o.items.map((x): OutCell[] => [o.platformOrderId, shopName(shops, o.shopId), x.name, x.variant ?? null, x.sku ?? null, x.quantity, x.price || null, status(o), at(o.createdAt)])),
      },
    ],
  };
}

export function costsFile(r: CostsReport, q: CostsQuery, shops: Shop[], now: Date): ListFile {
  const c = t.costs.columns;
  const period = `${vi.overview.periods[q.period.kind]}, ${fullDays(r.from, r.to)}`;
  const scope = scopeText(shops, q);
  const owner = (i: CostsReport['items'][number]) => (i.shopId ? shopName(shops, i.shopId) : i.platform ? platformName[i.platform] : vi.money.costs.shared);
  return {
    rows: r.items.length,
    covers: said([period, scope]),
    sheets: [
      coverSheet(
        [[cover.what, t.kinds.costs], [cover.rows, formatCount(r.items.length)], [cover.period, period], [cover.scope, scope], [cover.madeAt, moment(now)]],
        r.sharedLeftOut > 0 ? [cover.sharedCosts(formatVnd(r.sharedLeftOut))] : [],
      ),
      {
        name: t.costs.sheet,
        columns: [date(c.day), text(c.month, 12), text(c.kind, 16), money(c.amount), { ...money(c.share), width: 22 }, text(c.owner), text(c.note, 50), text(c.source, 14)],
        // A cost of a whole month is stored on its first day; the column beside it says which month.
        rows: r.items.map((i) => [i.spread === 'month' ? null : i.onDay, i.spread === 'month' ? i.onDay.slice(0, 7).split('-').toReversed().join('/') : null, vi.money.costKinds[i.kind], i.amount, i.share, owner(i), i.note || null, t.costs.sources[i.source]]),
      },
    ],
  };
}

/** `r` with every order, not only those the page lists. */
export function reconcileFile(r: ReconcileReport, q: ReconcileQuery, shops: Shop[], span: { from: string; to: string }, now: Date): ListFile {
  const c = t.reconcile.columns;
  const words = vi.money.reconcile;
  const period = `${vi.overview.periods[q.period.kind]}, ${fullDays(span.from, span.to)}`;
  const scope = scopeText(shops, q);
  const orders = ORDER_RESULTS.flatMap((result) => r.orders[result]);
  const who = (shopId: string): OutCell[] => [shopName(shops, shopId), shopPlatform(shops, shopId)];
  const whose = [text(c.shop), text(c.platform, 14)];
  const order = (o: ReconciledOrder): OutCell[] => [...who(o.shopId), o.platformOrderId, words.results[o.result], whyOf(o), at(o.placedAt), at(o.settledAt), o.sales, o.expected, o.paid, o.difference];
  const without = shops.filter((s) => r.shopsWithoutFile.includes(s.id));
  return {
    rows: orders.length,
    covers: said([period, scope]),
    sheets: [
      coverSheet(
        [[cover.what, t.kinds.reconcile], [cover.rows, formatCount(orders.length)], [cover.period, period], [cover.scope, scope], [cover.madeAt, moment(now)]],
        [cover.tolerance(formatVnd(r.rules.tolerance)), ...(without.length > 0 ? [cover.noPayoutFile(names(without))] : []), ...(r.hasStatement ? [] : [cover.noStatement]), ...(r.earlierProblems > 0 ? [words.earlier(formatCount(r.earlierProblems))] : [])],
      ),
      {
        name: t.reconcile.sheets.orders,
        columns: [...whose, text(c.id), text(c.result, 20), text(c.why, 60), date(c.placedAt), date(c.settledAt), money(c.sales), money(c.expected), money(c.paid), money(c.difference)],
        rows: orders.map(order),
      },
      {
        name: t.reconcile.sheets.fees,
        columns: [...whose, text(c.id), text(c.fee), money(c.usual), money(c.charged)],
        rows: r.fees.map((f) => [...who(f.order.shopId), f.order.platformOrderId, vi.money.feeParts[f.part], f.usual, f.charged]),
      },
      {
        name: t.reconcile.sheets.payouts,
        columns: [...whose, text(c.ref), date(c.settledAt), money(c.amount), count(c.orders), money(c.lines), text(c.state, 34), date(c.bankAt), text(c.bankText, 60)],
        rows: r.payouts.map((p) => [...who(p.shopId), p.ref, at(p.paidAt), p.amount, p.orders || null, p.linesNet, words.payouts.states[p.state], at(p.bank?.bookedAt), p.bank?.description ?? null]),
      },
      {
        name: t.reconcile.sheets.adjustments,
        columns: [...whose, date(c.settledAt), text(c.ref), money(c.amount)],
        rows: r.adjustments.map((l) => [...who(l.shopId), at(l.settledAt), l.payoutRef, l.net]),
      },
      {
        name: t.reconcile.sheets.bank,
        columns: [date(c.bookedAt), money(c.amount), text(c.description, 80)],
        rows: r.moneyIn.entries.map((e) => [at(e.bookedAt), e.amount, e.description]),
      },
    ],
  };
}

export function reviewsFile(list: readonly StoredReview[], f: ReviewFilter, shops: Shop[], reads: ReviewSummary['reads'], now: Date): ListFile {
  const c = t.reviews.columns;
  const mine = shops.filter((s) => isOnline(s) && (!f.shopIds || f.shopIds.includes(s.id)));
  const scope = f.shopIds ? names(mine) : cover.everything;
  const days = f.from ? fullDays(f.from, f.to ?? now.toISOString()) : cover.anyDay;
  const read = new Map(reads.map((r) => [r.shopId, r]));
  const never = mine.filter((s) => !read.has(s.id));
  const lines: CoverLine[] = [
    [cover.what, t.kinds.reviews],
    [cover.rows, formatCount(list.length)],
    [cover.period, days],
    [cover.scope, scope],
    ...(f.ratings ? [[cover.stars, f.ratings.toSorted((a, b) => b - a).join(', ')] satisfies CoverLine] : []),
    ...(f.replied === undefined ? [] : [[cover.answered, f.replied ? t.reviews.yes : t.reviews.no] satisfies CoverLine]),
    ...(f.complaint ? [[cover.about, vi.reviews.complaints.kinds[f.complaint]] satisfies CoverLine] : []),
    ...(f.product && list[0] ? [[cover.product, list[0].productName] satisfies CoverLine] : []),
    [cover.madeAt, moment(now)],
  ];
  return {
    rows: list.length,
    covers: said([days, scope]),
    sheets: [
      coverSheet(lines, [
        ...mine.flatMap((s) => (f.from && (read.get(s.id)?.completeFrom ?? '') > f.from ? [cover.ratingsSince(s.displayName, fullDay(read.get(s.id)!.completeFrom))] : [])),
        ...(never.length > 0 ? [cover.ratingsNever(names(never))] : []),
      ]),
      {
        name: t.reviews.sheet,
        columns: [dateTime(c.at), text(c.shop), text(c.platform, 14), count(c.stars), text(c.product, 60), text(c.comment, 80), text(c.answered, 14), text(c.order)],
        rows: list.map((r) => [at(r.createdAt), shopName(shops, r.shopId), shopPlatform(shops, r.shopId), r.rating, r.productName || null, r.comment || null, r.replied ? t.reviews.yes : t.reviews.no, r.platformOrderId || null]),
      },
    ],
  };
}
