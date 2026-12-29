import { FEE_PARTS, type PayoutInput, type SettlementInput } from '../finance/types';
import type { SheetRow } from '../sheet/types';
import { DAY_MS } from '../stats/vn-time';
import { linePartOf, type LinePart } from './fee-names';
import { Skips, startsLikeTotal, Tally, Unreadable, type Table } from './table';
import { BAD } from './values';

/** One line of a file that gives every fee its own line. `amount` as in the file: what was taken off is negative. */
export interface FeeLine {
  key: string;
  part: LinePart;
  amount: number;
  settledAt: string;
}
export interface FileSettlement extends SettlementInput {
  /** Only from files with a line per fee. */
  lines?: FeeLine[];
}
export interface PayoutsRead {
  settlements: FileSettlement[];
  /** Payouts the file lists by themselves, without orders. */
  payouts: PayoutInput[];
  skips: Skips;
  unknown: Tally;
  /** Fee lines without a sign: what was paid and what was taken off look the same. */
  directionUnknown: boolean;
  /** Payouts with a line that couldn't be read; null when it isn't known which. They can't be added up. */
  broken: (string | null)[];
}

/** An order row carries the order's own number; an adjustment carries one of its own. */
const ORDER_ROW = /^(order|don hang|refund|hoan tien)/;
/** Differences up to this are rounding. */
export const ROUNDING = 1000;
const NOT_PAID = /^(not paid|unpaid|chua thanh toan|no|chua)$/;

interface Row {
  r: SheetRow;
  settledAt: string;
  day: string;
  orderId: string | null;
  payoutRef: string | null;
}

export function readPayouts(t: Table, now: number): PayoutsRead {
  const skips = new Skips();
  const unknown = new Tally();
  const out: PayoutsRead = { settlements: [], payouts: [], skips, unknown, directionUnknown: false, broken: [] };
  const byFee = t.has('feeName') && t.has('amount');
  const listOnly = !t.has('orderId');
  const groups = new Map<string, Row[]>();
  const bad = new Set<string>();

  t.rows.forEach((r, i) => {
    // Shopee can list the products of an order under the order: the order's own row has the sums.
    if (/^(sku|product|san pham)/.test(t.plain(r, 'level'))) return;
    const when = t.when(r, 'settledAt');
    if (i === 0 && when === BAD && /\s/.test(t.text(r, 'settledAt')) && t.money(r, byFee ? 'amount' : 'net') === BAD) return; // explains the columns
    if ((when === null || when === BAD) && startsLikeTotal(r)) return skips.add(r, 'total_row');
    const before = skips.lines.length;
    const row = skips.read(r, (): Row => {
      if (NOT_PAID.test(t.plain(r, 'paid'))) throw new Unreadable('not_paid', t.cell(r, 'paid'));
      const at = t.date(r, 'settledAt');
      if (Date.parse(at.iso) > now + DAY_MS) throw new Unreadable('future_date', t.cell(r, 'settledAt'));
      t.onlyVnd(r);
      t.amount(r, byFee || !t.has('net') ? 'amount' : 'net');
      const orderId = listOnly ? null : t.id(r, 'orderId');
      const payoutRef = t.id(r, 'payoutRef');
      if (listOnly ? payoutRef === null : orderId === null && !byFee) throw new Unreadable('no_id');
      return { r, settledAt: at.iso, day: at.day, orderId, payoutRef };
    });
    if (row) {
      const key = keyOf(t, row);
      groups.set(key, [...(groups.get(key) ?? []), row]);
    } else if (skips.lines[before]!.reason !== 'not_paid') {
      const order = t.code(r, 'orderId');
      const ref = t.code(r, 'payoutRef');
      out.broken.push(typeof ref === 'string' ? ref : null);
      // The rest of that order in that payout would be a part shown as the whole.
      if (order !== BAD && (typeof ref === 'string' || (when !== null && when !== BAD))) bad.add(keyOf(t, { r, settledAt: '', day: when && when !== BAD ? when.day : '', orderId: order, payoutRef: ref === BAD ? null : ref }));
    }
  });

  const flip = byFee ? -1 : flipOf(t);
  if (flip === null || (byFee && !linesHaveSigns(t))) return { ...out, directionUnknown: true };

  for (const [key, rows] of groups) {
    const spoil = (reason?: Unreadable) => {
      for (const { r } of rows) skips.add(r, reason?.reason ?? 'other_line_bad', reason?.value ?? key.split('|')[0]);
      out.broken.push(rows[0]!.payoutRef);
    };
    if (bad.has(key)) {
      spoil();
      continue;
    }
    try {
      if (listOnly) out.payouts.push(...rows.map(({ r, payoutRef, settledAt }) => ({ ref: payoutRef!, paidAt: settledAt, amount: must(t.amount(r, t.has('net') ? 'net' : 'amount')) })));
      else out.settlements.push(byFee ? fromFeeLines(t, key, rows, unknown) : fromColumns(t, key, rows, flip));
    } catch (e) {
      if (!(e instanceof Unreadable)) throw e;
      spoil(e);
    }
  }
  skips.lines.sort((a, b) => a.line - b.line);
  return out;
}

const must = (v: number | null): number => {
  if (v === null) throw new Unreadable('no_amount');
  return v;
};

const isAdjustment = (t: Table, r: SheetRow): boolean => t.has('relatedOrderId') && t.plain(r, 'type') !== '' && !ORDER_ROW.test(t.plain(r, 'type'));

/** One settlement: an order in a payout, or on a day when the file doesn't name the payout. */
const keyOf = (t: Table, { r, orderId, payoutRef, day }: Row): string => `${isAdjustment(t, r) ? 'adj:' : ''}${orderId ?? ''}|${payoutRef ?? day}`;

/** Files write a fee as −12.000 (then −1) or as 12.000 (1). Whichever this one does, it does throughout. Null: nothing in it says which. */
function flipOf(t: Table): 1 | -1 | null {
  const signs = (fields: readonly string[]): number => t.rows.reduce((n, r) => n + fields.reduce((m, f) => m + t.amounts(r, f).reduce((k: number, v) => k + (typeof v === 'number' ? Math.sign(v) : 0), 0), 0), 0);
  // First the parts that are always taken off, then whether sales less fees come to what was paid, then the other fees.
  for (const n of [signs(['commission', 'paymentFee', 'tax']), sumsSay(t), signs(['affiliate', 'returnCost', 'otherFee'])]) if (n !== 0) return n > 0 ? 1 : -1;
  const anyFee = t.rows.some((r) => FEE_PARTS.some((f) => t.amounts(r, f).some((v) => typeof v === 'number' && v !== 0)));
  return anyFee ? null : 1;
}

/** Above 0: more rows add up when their fees are read as written above zero; below 0: as written below zero. */
function sumsSay(t: Table): number {
  const sum = (r: SheetRow, fields: readonly string[]): number => fields.flatMap((f) => t.amounts(r, f)).reduce((n: number, v) => n + (typeof v === 'number' ? v : 0), 0);
  return t.rows.reduce((n, r) => {
    const [gross, net, fees] = [sum(r, ['gross']), t.money(r, t.has('net') ? 'net' : 'amount'), sum(r, FEE_PARTS)];
    if (gross === 0 || typeof net !== 'number' || Math.abs(fees) <= ROUNDING) return n;
    const left = gross - Math.abs(sum(r, ['refund'])) - net;
    return n + Number(Math.abs(left - fees) <= ROUNDING) - Number(Math.abs(left + fees) <= ROUNDING);
  }, 0);
}

/** One row per fee: whether what was taken off is written with a minus. */
function linesHaveSigns(t: Table): boolean {
  let [sure, minus, others] = [0, false, false];
  for (const r of t.rows) {
    const v = t.money(r, 'amount');
    if (typeof v !== 'number' || v === 0) continue;
    const name = t.plain(r, 'feeName');
    const part = linePartOf(name);
    if (['commission', 'paymentFee', 'tax'].includes(part ?? '') && !name.startsWith('reversal')) sure += Math.sign(v);
    if (v < 0) minus = true;
    if (part !== 'gross') others = true;
  }
  if (sure !== 0) return sure < 0;
  // Only sales, or a minus somewhere: nothing to mistake.
  return minus || !others;
}

const common = (t: Table, key: string, rows: readonly Row[]) => {
  const { r, orderId, payoutRef } = rows[0]!;
  const order = isAdjustment(t, r) ? t.id(r, 'relatedOrderId') : orderId;
  return { ...(order && { platformOrderId: order }), ...(payoutRef && { payoutRef }), settledAt: rows.map((x) => x.settledAt).toSorted().at(-1)!, naturalKey: key };
};

function fromColumns(t: Table, key: string, rows: readonly Row[], flip: 1 | -1): FileSettlement {
  /** Null: no cell of these says anything, so it isn't known. */
  const sum = (field: string): number | null => {
    const all = rows.flatMap(({ r }) =>
      t.amounts(r, field).map((v, i) => {
        if (v === BAD) throw new Unreadable('bad_amount', t.cells(r, field)[i]);
        return v;
      }),
    ).filter((v) => v !== null);
    return all.length === 0 ? null : all.reduce((a, b) => a + b, 0);
  };
  const s: FileSettlement = { ...common(t, key, rows), net: rows.reduce((n, { r }) => n + must(t.amount(r, t.has('net') ? 'net' : 'amount')), 0) };
  const gross = sum('gross');
  if (gross) s.gross = gross;
  const refund = sum('refund');
  if (refund !== null) s.refund = Math.abs(refund);
  for (const p of FEE_PARTS) {
    const v = sum(p);
    if (v !== null) s[p] = v * flip || 0;
  }
  return s;
}

function fromFeeLines(t: Table, key: string, rows: readonly Row[], unknown: Tally): FileSettlement {
  const seen = new Map<string, number>();
  const lines = rows.map(({ r, settledAt, day }): FeeLine => {
    const name = t.text(r, 'feeName');
    const amount = must(t.amount(r, 'amount'));
    const part = linePartOf(name);
    if (part === null) unknown.add(name || '—');
    const same = [day, t.plain(r, 'feeName'), t.plain(r, 'lineId'), amount].join('|');
    const nth = seen.get(same) ?? 0;
    seen.set(same, nth + 1);
    return { key: `${same}|${nth}`, part: part ?? 'otherFee', amount, settledAt };
  });
  return { ...common(t, key, rows), ...addUp(lines), lines };
}

/** What the lines of one settlement come to. A part no line mentions stays unknown. */
export function addUp(lines: readonly Pick<FeeLine, 'part' | 'amount'>[]): Pick<SettlementInput, LinePart | 'net'> {
  const of = (part: LinePart) => {
    const mine = lines.filter((l) => l.part === part);
    return mine.length === 0 ? null : mine.reduce((n, l) => n + l.amount, 0);
  };
  const out: Pick<SettlementInput, LinePart | 'net'> = { net: lines.reduce((n, l) => n + l.amount, 0) };
  const gross = of('gross');
  if (gross) out.gross = gross;
  for (const part of ['refund', ...FEE_PARTS] as const) {
    const v = of(part);
    if (v !== null) out[part] = -v || 0;
  }
  return out;
}
