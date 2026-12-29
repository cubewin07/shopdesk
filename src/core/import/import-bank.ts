import { BankStore } from '../finance/bank-store';
import type { BankEntryInput } from '../finance/types';
import { normalizeVi } from '../policy/normalize';
import type { SheetRow } from '../sheet/types';
import { DAY_MS } from '../stats/vn-time';
import { daysCovered, SAMPLES, type ImportJob, type Outcome } from './outcome';
import { isTotalRow, Skips, Unreadable, type Table } from './table';
import { textOf } from './values';

const IN = /^(c|co|ghi co|cr|credit|\+|tien vao|nhan)$/;
const OUT = /^(d|n|no|ghi no|dr|debit|-|tien ra|chuyen)$/;

/** From the cell itself: anywhere else a lone "-" is an empty cell, here it is money out. */
const wayOf = (t: Table, r: SheetRow): string => normalizeVi(textOf(t.cell(r, 'direction')));

/** A bank statement. Money in is positive, and nothing is guessed about which is which. */
export function importBank({ db, table: t, fileAt, now, importId }: ImportJob): Outcome {
  const skips = new Skips();
  if (!directionKnown(t)) return { added: 0, known: 0, updated: 0, skips, notes: [], samples: [], directionUnknown: true };

  const seen = new Map<string, number>();
  const entries: BankEntryInput[] = [];
  for (const r of t.rows) {
    if (isTotalRow(r)) {
      skips.add(r, 'total_row');
      continue;
    }
    const e = skips.read(r, (): BankEntryInput => {
      const when = t.date(r, 'day');
      if (Date.parse(when.iso) > now + DAY_MS) throw new Unreadable('future_date', t.cell(r, 'day'));
      t.onlyVnd(r);
      const amount = amountOf(t, r);
      const description = t.text(r, 'description').slice(0, 500);
      const reference = t.text(r, 'reference');
      const key = [when.iso, amount, normalizeVi(reference), normalizeVi(description)].join('|');
      // Two equal transfers in one statement are two transfers.
      const nth = seen.get(key) ?? 0;
      seen.set(key, nth + 1);
      return { bookedAt: when.iso, amount, description, ...(reference && { reference }), naturalKey: `${key}|${nth}` };
    });
    if (e) entries.push(e);
  }
  return {
    ...new BankStore(db).add(entries, importId),
    updated: 0,
    skips,
    notes: [],
    samples: entries.slice(0, SAMPLES).map((e) => ({ at: e.bookedAt, title: e.description || (e.reference ?? ''), detail: e.reference ?? '', amount: e.amount })),
    ...daysCovered(entries.map((e) => e.bookedAt), fileAt),
  };
}

/** Separate columns say it, a direction column says it, or a single column does with a minus somewhere. */
function directionKnown(t: Table): boolean {
  if (t.has('credit') || t.has('debit')) return t.has('credit') && t.has('debit');
  if (t.has('direction')) return t.rows.some((r) => IN.test(wayOf(t, r)) || OUT.test(wayOf(t, r)));
  return t.rows.some((r) => {
    const v = t.money(r, 'amount');
    return typeof v === 'number' && v < 0;
  });
}

function amountOf(t: Table, r: SheetRow): number {
  if (t.has('credit')) {
    const [credit, debit] = [t.amount(r, 'credit') ?? 0, Math.abs(t.amount(r, 'debit') ?? 0)];
    if (credit < 0) throw new Unreadable('negative', t.cell(r, 'credit'));
    if (credit !== 0 && debit !== 0) throw new Unreadable('both_ways');
    if (credit === 0 && debit === 0) throw new Unreadable('no_amount');
    return credit - debit;
  }
  const amount = t.amount(r, 'amount');
  if (!amount) throw new Unreadable('no_amount');
  if (!t.has('direction')) return amount;
  const way = wayOf(t, r);
  if (IN.test(way)) return Math.abs(amount);
  if (OUT.test(way)) return -Math.abs(amount);
  throw new Unreadable('bad_amount', t.cell(r, 'direction'));
}
