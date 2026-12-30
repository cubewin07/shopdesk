import type { OrderStatus } from '../../connectors/types';
import type { SettlementLine } from '../finance/settlements-store';
import { FEE_PARTS, type FeePart } from '../finance/types';
import { DAY_MS } from '../stats/vn-time';
import { covers, type Span } from './cover';
import type { ReconcileRules } from './rules';

/** khớp, lệch, chờ sàn trả, quá hạn chưa trả; `unknown`: the data can't decide, and `missing` says what it lacks. */
export const ORDER_RESULTS = ['differs', 'overdue', 'unknown', 'waiting', 'match'] as const;
export type OrderResult = (typeof ORDER_RESULTS)[number];

export type MissingData =
  /** No payout file of this shop. */
  | 'payout_file'
  /** ShopDesk reads this shop's payouts itself, and hasn't asked about this order since its deadline. */
  | 'not_read'
  /** The payout files don't reach from the order to its deadline. */
  | 'newer_file'
  /** Only a later refund or charge is in the files, not the payment itself. */
  | 'first_payment'
  /** Too little was paid, and the file doesn't state every deduction. */
  | 'fees'
  /** Returned or cancelled, and no file says what was refunded. */
  | 'refund'
  /** Paid too much by no more than what was refunded: the order's total may leave out the piece that came back. */
  | 'returned_part'
  /** ShopDesk doesn't have the order, or not its total. */
  | 'order'
  | 'order_total'
  /** The order is closed, but not known how: delivered or cancelled. */
  | 'outcome';

export interface OrderFacts {
  /** Null: ShopDesk doesn't have this order. */
  status: OrderStatus | null;
  total: number | null;
  createdAt: number | null;
  deliveredAt: number | null;
}

export interface OrderCheck {
  result: OrderResult;
  missing: MissingData | null;
  /** What it was sold for, and what was given back to the buyer. Null: not known. */
  sales: number | null;
  refund: number | null;
  /** The deductions the platform states, and those it doesn't. */
  fees: number;
  unstated: FeePart[];
  /** sales − refund − fees. */
  expected: number | null;
  /** Null: nothing was settled, which is not the same as settled at 0. */
  paid: number | null;
  /** paid − expected. Negative: the platform paid too little. */
  difference: number | null;
  /** Where the difference lies: the platform counted other sales, or took off more (or less) than it states. */
  part: 'sales' | 'deductions' | null;
  /** The last day the platform has to pay. Null while the order isn't delivered. */
  dueAt: number | null;
}

/** Sums what is stated; null when nothing is. */
export function sumKnown(values: readonly (number | null | undefined)[]): number | null {
  const known = values.filter((v): v is number => v !== null && v !== undefined);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

const BROUGHT_NOTHING: ReadonlySet<OrderStatus> = new Set(['cancelled', 'return_refund']);
/** Closed one way or another. In every other state the platform doesn't owe anything yet. */
const CLOSED: ReadonlySet<OrderStatus> = new Set(['delivered', 'completed', 'cancelled', 'return_refund', 'other']);

/** Compares what an order should bring in with what the platform paid for it. `files`: what the shop's payout files cover. */
export function checkOrder(o: OrderFacts, lines: readonly SettlementLine[], x: { rules: ReconcileRules; files: readonly Span[]; now: number }): OrderCheck {
  const { tolerance, overdueDays } = x.rules;
  const start = o.deliveredAt ?? o.createdAt;
  const dueAt = start === null || (o.status !== null && !CLOSED.has(o.status)) ? null : start + overdueDays * DAY_MS;
  const inTime = dueAt === null || x.now <= dueAt;
  const filesReachDeadline = start !== null && dueAt !== null && covers(x.files, start, dueAt);

  const gross = sumKnown(lines.map((l) => l.gross));
  const refund = sumKnown(lines.map((l) => l.refund));
  const stated = FEE_PARTS.map((p) => sumKnown(lines.map((l) => l.fees[p])));
  const fees = sumKnown(stated) ?? 0;
  const unstated = lines.length ? FEE_PARTS.filter((_, i) => stated[i] === null) : [];
  const paid = sumKnown(lines.map((l) => l.net));
  const refunded = (refund ?? 0) > 0;
  const base: OrderCheck = { result: 'unknown', missing: null, sales: o.total, refund, fees, unstated, expected: null, paid, difference: null, part: null, dueAt };
  const unknown = (missing: MissingData, more: Partial<OrderCheck> = {}): OrderCheck => ({ ...base, ...more, result: 'unknown', missing });

  if (o.status === null) return unknown('order', { sales: gross });

  if (paid === null) {
    if (o.status === 'cancelled') return x.files.length ? { ...base, result: 'match', sales: 0, expected: 0, difference: 0 } : unknown('payout_file');
    if (inTime) return { ...base, result: 'waiting' };
    if (!x.files.length) return unknown('payout_file');
    if (!filesReachDeadline) return unknown('newer_file');
    if (o.status === 'return_refund') return unknown('refund');
    if (o.status === 'other') return unknown('outcome');
    return { ...base, result: 'overdue' };
  }

  const nothingSold = BROUGHT_NOTHING.has(o.status);
  // A cancelled order may still be charged for: then only the platform's own lines count.
  const total = nothingSold ? (gross ?? (refunded ? o.total : 0)) : o.total;
  if (total === null) return unknown('order_total');
  // Some order files leave the pieces that came back out of the total (Lazada), while the platform pays for them first.
  const sentBack = !nothingSold && refunded && gross !== null ? Math.min(refund!, Math.max(0, gross - total)) : 0;
  const sales = total + sentBack;
  const expected = sales - (refund ?? 0) - fees;
  const difference = paid - expected;
  const known = { ...base, sales, expected, difference };
  if (nothingSold && !refunded && paid > tolerance) return unknown('refund', known);
  if (Math.abs(difference) <= tolerance) return { ...known, result: 'match' };
  if (!nothingSold && refunded && gross === null && difference > 0 && difference <= refund! + tolerance) return unknown('returned_part', known);

  // A charge on an order that brought nothing needs no sales line to be understood.
  const counted = gross ?? (nothingSold && !refunded ? 0 : null);
  const otherSales = counted === null ? null : counted - sales;
  /** What the platform's own lines don't account for. */
  const unexplained = counted === null ? null : paid - (counted - (refund ?? 0) - fees);
  const part = otherSales === null || unexplained === null ? null : Math.abs(otherSales) >= Math.abs(unexplained) ? 'sales' : 'deductions';
  if (difference > 0) return { ...known, result: 'differs', part };

  if (sales > 0 && !gross && (refunded || paid < 0)) return unknown('first_payment', known);
  // Paid nothing at all: no fee is that large, stated or not.
  if (sales > 0 && paid <= 0 && !refunded) return { ...known, result: 'differs', part: part ?? 'deductions' };
  if (unstated.length && (unexplained === null || unexplained < -tolerance)) return unknown('fees', known);
  if (otherSales === null || otherSales < -tolerance) {
    // Only part of the order was paid: the rest may follow until the deadline.
    if (inTime) return { ...known, result: 'waiting' };
    if (!filesReachDeadline) return unknown('newer_file', known);
  }
  return { ...known, result: 'differs', part };
}
