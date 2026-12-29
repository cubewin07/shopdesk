import type { Cell, SheetRow } from '../sheet/types';
import type { VnDate } from '../stats/period';
import { offsetOf } from './columns';
import type { ColumnMatch, SkippedLine, SkipReason } from './types';
import { BAD, codeOf, dateOrderOf, moneyOf, plainText, textOf, whenOf, worksBothWays, type DateOrder, type Parsed, type When } from './values';

/** Fields that hold a date. */
const DATE_FIELDS = ['createdAt', 'deliveredAt', 'settledAt', 'day', 'appliesFrom'];

/** The rows under the header, read by field instead of by column. */
export class Table {
  private readonly columns = new Map<string, number[]>();
  private readonly headers = new Map<string, string>();
  private readonly dates = new Map<string, { order?: DateOrder; offset: number }>();
  /** A date that was read as day/month only because nothing in the file says otherwise. */
  unsure: { text: string; day: VnDate } | null = null;

  constructor(
    readonly rows: readonly SheetRow[],
    match: readonly Pick<ColumnMatch, 'index' | 'header' | 'field'>[],
  ) {
    for (const c of match) {
      if (!c.field) continue;
      this.columns.set(c.field, [...(this.columns.get(c.field) ?? []), c.index]);
      if (!this.headers.has(c.field)) this.headers.set(c.field, c.header);
      if (!this.dates.has(c.field)) this.dates.set(c.field, { offset: offsetOf(c.header) });
    }
  }

  has(field: string): boolean {
    return this.columns.has(field);
  }
  /** What the file calls it. */
  header(field: string): string {
    return this.headers.get(field) ?? '';
  }
  cells(r: SheetRow, field: string): Cell[] {
    return (this.columns.get(field) ?? []).map((i) => r.cells[i] ?? null);
  }
  cell(r: SheetRow, field: string): Cell {
    return this.cells(r, field)[0] ?? null;
  }
  text(r: SheetRow, field: string): string {
    const c = this.cell(r, field);
    return plainText(c) === '' ? '' : textOf(c).replace(/\s+/g, ' ');
  }
  plain(r: SheetRow, field: string): string {
    return plainText(this.cell(r, field));
  }
  code(r: SheetRow, field: string): Parsed<string> {
    return codeOf(this.cell(r, field));
  }
  money(r: SheetRow, field: string): Parsed<number> {
    return moneyOf(this.cell(r, field));
  }
  /** Every column of a field that adds up. */
  amounts(r: SheetRow, field: string): Parsed<number>[] {
    return this.cells(r, field).map(moneyOf);
  }
  when(r: SheetRow, field: string): Parsed<When> {
    const d = this.dates.get(field);
    if (!d) return null;
    d.order ??= this.orderOf(field);
    return whenOf(this.cell(r, field), d.order, d.offset);
  }
  /** A column whose own dates settle it goes by them. Otherwise the other date columns of the file do; in the end it is day/month, as in Vietnam. */
  private orderOf(field: string): DateOrder {
    const cells = (f: string) => this.rows.map((r) => this.cell(r, f));
    const own = dateOrderOf(cells(field));
    if (own) return own;
    const others = new Set(DATE_FIELDS.filter((f) => f !== field && this.has(f)).map((f) => dateOrderOf(cells(f))).filter((o) => o !== null));
    if (others.size === 1) return [...others][0]!;
    const cell = cells(field).find(worksBothWays);
    const when = cell === undefined ? null : whenOf(cell, 'dmy', this.dates.get(field)!.offset);
    if (when !== null && when !== BAD) this.unsure ??= { text: textOf(cell!), day: when.day };
    return 'dmy';
  }

  /** As above, but a value that makes no sense is a reason to leave the line out. */
  amount(r: SheetRow, field: string): number | null {
    const v = this.money(r, field);
    if (v === BAD) throw new Unreadable('bad_amount', this.cell(r, field));
    return v;
  }
  id(r: SheetRow, field: string): string | null {
    const v = this.code(r, field);
    if (v === BAD) throw new Unreadable('rounded_id', this.cell(r, field));
    return v;
  }
  date(r: SheetRow, field: string): When {
    const v = this.when(r, field);
    if (v === BAD) throw new Unreadable('bad_date', this.cell(r, field));
    if (v === null) throw new Unreadable('no_date');
    return v;
  }
  onlyVnd(r: SheetRow): void {
    const currency = this.text(r, 'currency');
    if (currency && !/^(vnd|vnđ|đ|₫)$/i.test(currency)) throw new Unreadable('foreign_currency', currency);
  }
}

/** Why one line can't be used. */
export class Unreadable extends Error {
  constructor(
    readonly reason: SkipReason,
    readonly value?: Cell,
  ) {
    super(reason);
  }
}

const firstText = (r: SheetRow): string => {
  const first = r.cells.find((c) => plainText(c) !== '') ?? null;
  // "Công" (labour) is "Cộng" (a sum) once the accents are gone.
  return /^công(?!\p{L})/iu.test(textOf(first).normalize('NFC')) ? '' : plainText(first);
};
const TOTAL = /^((grand )?total|sum|tong|cong)( (cong|so|tien|chi|chi phi|phat sinh|thang|quy|nam|vnd|\d+([/.-]\d+)*))*\s*[:.]*$|^so du (dau|cuoi) ky\b/;
/** "Tổng cộng", "Tổng chi phí tháng 12": a sum of the rows above, not a row of its own. "Tổng vệ sinh kho" is one. */
export const isTotalRow = (r: SheetRow): boolean => TOTAL.test(firstText(r));

const TOTAL_START = /^(tong|cong|total|grand total|sum|so du (dau|cuoi) ky)\b/;
/** For files in which every row that counts has a day: a row without one that only starts like a total is one. */
export const startsLikeTotal = (r: SheetRow): boolean => TOTAL_START.test(firstText(r));

/** Collects the lines that are left out, each with its number and reason. */
export class Skips {
  readonly lines: SkippedLine[] = [];
  add(r: SheetRow, reason: SkipReason, value?: Cell): void {
    const text = value === undefined ? '' : textOf(value).slice(0, 80);
    this.lines.push({ line: r.line, reason, ...(text && { value: text }) });
  }
  /** Reads one line. Null: it can't be used, and is listed here with the reason. */
  read<T>(r: SheetRow, read: () => T): T | null {
    try {
      return read();
    } catch (e) {
      if (!(e instanceof Unreadable)) throw e;
      this.add(r, e.reason, e.value);
      return null;
    }
  }
}

/** Counts how often each text comes up, most often first. */
export class Tally {
  private readonly counts = new Map<string, number>();
  add(text: string): void {
    const t = text.slice(0, 80);
    this.counts.set(t, (this.counts.get(t) ?? 0) + 1);
  }
  values(): { text: string; count: number }[] {
    return [...this.counts].map(([text, count]) => ({ text, count })).toSorted((a, b) => b.count - a.count);
  }
}
