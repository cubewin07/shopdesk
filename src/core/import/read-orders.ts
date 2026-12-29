import type { Order, OrderItem, OrderStatus } from '../../connectors/types';
import type { Platform } from '../domain';
import type { SheetRow } from '../sheet/types';
import { NOT_SOLD } from '../orders/sold';
import { vnDate, vnDateStart, type VnDate } from '../stats/period';
import { DAY_MS } from '../stats/vn-time';
import { orderStatusOf, returnOf, slowest } from './order-status';
import { Skips, startsLikeTotal, Tally, Unreadable, type Table } from './table';
import type { ImportNote, Span } from './types';
import { BAD, numberOf, type When } from './values';

export type FileOrder = Omit<Order, 'updatedAt'>;

export interface OrdersRead {
  orders: FileOrder[];
  skips: Skips;
  notes: ImportNote[];
  /** Days with an order that couldn't be read; null when even its day is unknown. The file can't be complete there. */
  broken: (VnDate | null)[];
}

interface Line {
  status: OrderStatus;
  platformStatus: string;
  createdAt: string;
  deliveredAt: string | null;
  orderTotal: number | null;
  item: (OrderItem & { sum: number | null }) | null;
}

const MAX_QUANTITY = 100_000;

/** One order may take several rows. An order with one row that can't be read is left out as a whole: half an order is wrong. */
export function readOrders(t: Table, now: number, platform: Platform | null): OrdersRead {
  const skips = new Skips();
  const unknown = new Tally();
  const broken: (VnDate | null)[] = [];
  const groups = new Map<string, SheetRow[]>();
  t.rows.forEach((r, i) => {
    const id = t.code(r, 'orderId');
    const when = t.when(r, 'createdAt');
    // TikTok Shop explains its columns in the row under the header.
    if (i === 0 && when === BAD && typeof id === 'string' && /\s/.test(id)) return;
    if ((when === null || when === BAD) && startsLikeTotal(r)) return skips.add(r, 'total_row');
    if (id === BAD || id === null) {
      skips.add(r, id === BAD ? 'rounded_id' : 'no_id', t.cell(r, 'orderId'));
      // A line with neither code nor day is a remark, not an order that is missing.
      if (id === BAD || when !== null) broken.push(when === BAD || when === null ? null : when.day);
      return;
    }
    groups.set(id, [...(groups.get(id) ?? []), r]);
  });

  const orders: FileOrder[] = [];
  for (const [id, rows] of groups) {
    const before = skips.lines.length;
    const seen = new Set<string>();
    const lines: Line[] = [];
    for (const r of rows) {
      const lineId = t.code(r, 'lineId');
      if (typeof lineId === 'string') {
        if (seen.has(lineId)) continue;
        seen.add(lineId);
      }
      const line = skips.read(r, () => readLine(t, r, now, platform, unknown));
      if (line) lines.push(line);
    }
    const order = skips.lines.length === before ? skips.read(rows[0]!, () => toOrder(id, lines, t, rows[0]!)) : null;
    if (order) {
      orders.push(order);
      continue;
    }
    const bad = new Set(skips.lines.slice(before).map((l) => l.line));
    for (const r of rows) if (!bad.has(r.line)) skips.add(r, 'other_line_bad', id);
    const when = rows.map((r) => t.when(r, 'createdAt')).find((w) => w !== BAD && w !== null) as When | undefined;
    broken.push(when?.day ?? null);
  }
  skips.lines.sort((a, b) => a.line - b.line);

  const notes: ImportNote[] = [];
  if (unknown.values().length > 0) notes.push({ code: 'unknown_status', values: unknown.values() });
  if (orders.length > 1 && new Set(orders.map((o) => o.status)).size === 1) notes.push({ code: 'one_status', status: orders[0]!.status });
  return { orders, skips, notes, broken };
}

function readLine(t: Table, r: SheetRow, now: number, platform: Platform | null, unknown: Tally): Line {
  const when = t.date(r, 'createdAt');
  if (Date.parse(when.iso) > now + DAY_MS) throw new Unreadable('future_date', t.cell(r, 'createdAt'));
  t.onlyVnd(r);

  const platformStatus = t.text(r, 'status');
  // A finer status may be one ShopDesk knows.
  let status = orderStatusOf(platformStatus, platform) ?? orderStatusOf(t.text(r, 'substatus'), platform);
  const back = returnOf(t.text(r, 'returnStatus'));
  if (back === 'returned' && status !== 'cancelled') status = 'return_refund';

  const [orderTotal, lineTotal, unitPrice] = ['orderTotal', 'lineTotal', 'unitPrice'].map((f) => {
    const v = t.amount(r, f);
    if (v !== null && v < 0) throw new Unreadable('negative', t.cell(r, f));
    return v;
  }) as [number | null, number | null, number | null];
  const n = t.has('quantity') ? (numberOf(t.cell(r, 'quantity')) ?? 1) : 1;
  if (n === BAD || !Number.isInteger(n) || n < 0 || n > MAX_QUANTITY) throw new Unreadable('bad_quantity', t.cell(r, 'quantity'));

  if (status === null) unknown.add(platformStatus || '—');
  if (back === null) unknown.add(t.text(r, 'returnStatus'));
  const delivered = t.when(r, 'deliveredAt');
  const name = t.text(r, 'name');
  const variant = t.text(r, 'variant');
  const sku = [t.code(r, 'sku'), t.code(r, 'productSku')].find((c) => typeof c === 'string') as string | undefined;
  const sum = lineTotal ?? (unitPrice === null ? null : unitPrice * n);
  const item = { name: name || sku!, ...(variant && { variant }), ...(sku && { sku }), quantity: n, price: sum === null || n === 0 ? 0 : Math.round(sum / n), sum };
  return {
    status: status ?? 'other',
    platformStatus,
    createdAt: when.iso,
    deliveredAt: delivered === BAD ? null : (delivered?.iso ?? null),
    orderTotal,
    item: (name || sku) && n > 0 ? item : null,
  };
}

function toOrder(id: string, lines: Line[], t: Table, first: SheetRow): FileOrder {
  // Lazada gives every piece its own row and status: the pieces that were cancelled or sent back aren't part of the sale.
  const alive = lines.filter((l) => l.status !== 'cancelled' && l.status !== 'return_refund');
  const status = alive.length > 0 ? slowest(alive.map((l) => l.status)) : lines.some((l) => l.status === 'return_refund') ? 'return_refund' : 'cancelled';
  const counted = alive.length > 0 ? alive : lines;

  const totals = [...new Set(lines.map((l) => l.orderTotal).filter((v) => v !== null && v !== 0))];
  if (totals.length > 1) throw new Unreadable('amounts_differ', id);
  const sums = counted.map((l) => l.item?.sum ?? null);
  const summed = sums.length > 0 && sums.every((v) => v !== null) ? sums.reduce((a: number, b) => a + b!, 0) : null;
  const stated = totals[0] ?? (lines.some((l) => l.orderTotal === 0) ? 0 : null);
  const total = stated ?? summed;
  // An order that brings in no money may come without an amount. One that was sold may not: it is never taken as 0.
  if (total === null && !NOT_SOLD.has(status)) throw new Unreadable('no_amount', id);

  const items: OrderItem[] = [];
  for (const l of counted) {
    if (!l.item) continue;
    const { sum: _sum, ...item } = l.item;
    const same = items.find((i) => i.name === item.name && i.variant === item.variant && i.sku === item.sku && i.price === item.price);
    if (same) same.quantity += item.quantity;
    else items.push(item);
  }
  const tracking = t.code(first, 'trackingNo');
  const buyerName = t.text(first, 'buyerName');
  const deliveredAt = counted.map((l) => l.deliveredAt).filter((d) => d !== null).toSorted().at(-1);
  return {
    platformOrderId: id,
    buyerId: '', // the file's buyer name is not the id their chats use
    ...(buyerName && { buyerName }),
    status,
    platformStatus: counted[0]!.platformStatus,
    total: total ?? 0,
    currency: 'VND',
    items,
    ...(typeof tracking === 'string' && { trackingNo: tracking }),
    createdAt: lines.map((l) => l.createdAt).toSorted()[0]!,
    ...(deliveredAt && !NOT_SOLD.has(status) && { deliveredAt }),
  };
}

export const daysOf = (orders: readonly FileOrder[]): { from: VnDate; to: VnDate } | null => {
  if (orders.length === 0) return null;
  const at = orders.map((o) => o.createdAt).toSorted();
  return { from: vnDate(Date.parse(at[0]!)), to: vnDate(Date.parse(at.at(-1)!)) };
};

/**
 * The stretches ShopDesk will hold every order of. Exports are made for whole days, so the first day counts from
 * midnight; the last one only until the file was made. A day with an order that couldn't be read is not covered.
 */
export function coversOf(days: { from: VnDate; to: VnDate }, broken: readonly (VnDate | null)[], madeAt: number): Span[] {
  if (broken.includes(null)) return [];
  const end = Math.min(vnDateStart(days.to) + DAY_MS, madeAt);
  const out: Span[] = [];
  let from = vnDateStart(days.from);
  const add = (to: number) => void (from < to && out.push({ from: new Date(from).toISOString(), to: new Date(to).toISOString() }));
  for (const day of [...new Set(broken as VnDate[])].toSorted()) {
    const start = vnDateStart(day);
    if (start + DAY_MS <= from || start >= end) continue;
    add(start);
    from = start + DAY_MS;
  }
  add(end);
  return out;
}
