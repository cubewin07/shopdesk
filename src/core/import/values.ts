import { isSheetTime, type Cell } from '../sheet/types';
import { normalizeVi } from '../policy/normalize';
import { vnDate, type VnDate } from '../stats/period';

/** The cell holds something that isn't what the column should hold. */
export const BAD: unique symbol = Symbol('bad');
export type Bad = typeof BAD;
/** Null: the cell says nothing. */
export type Parsed<T> = T | null | Bad;

const BLANK = new Set(['', '-', '--', '—', '–', '/', 'n/a', '#n/a', 'na', 'null', 'none']);
export const VN_OFFSET_MIN = 7 * 60;

export function textOf(c: Cell): string {
  if (c === null) return '';
  if (isSheetTime(c)) return c.wall.replace('T', ' ');
  return String(c).trim();
}
export const isBlank = (c: Cell): boolean => c === null || (typeof c === 'string' && BLANK.has(c.trim().toLowerCase()));
/** Accents, capitals and spaces don't matter. */
export const plainText = (c: Cell): string => (isBlank(c) ? '' : normalizeVi(textOf(c)));

/** Excel keeps 15 digits of a number and makes the rest 0, so a longer code in a number cell may be another one's. */
const EXACT_BELOW = 1e15;

/** A code: text, never a rounded number. */
export function codeOf(c: Cell): Parsed<string> {
  if (isBlank(c) || typeof c === 'boolean') return null;
  if (typeof c === 'number') return Number.isInteger(c) && Math.abs(c) < EXACT_BELOW ? String(c) : BAD;
  if (isSheetTime(c)) return BAD;
  const s = textOf(c).replace(/^['#]+/, '').trim();
  return /^\d+([.,]\d+)?e\+?\d+$/i.test(s) ? BAD : s || null;
}

/**
 * A number as Vietnamese and English sheets write it: 1.234.567 ₫, 1,234,567.50, (12.000), 12.000-, −5.
 * One separator before exactly three digits groups thousands ("1.234" is one thousand two hundred thirty-four),
 * because amounts in đồng have no decimals.
 */
export function numberOf(c: Cell): Parsed<number> {
  if (isBlank(c)) return null;
  if (typeof c === 'number') return c;
  if (typeof c === 'boolean' || isSheetTime(c)) return BAD;
  let s = String(c)
    .replace(/[\s\u00a0\u202f]/g, '')
    .replace(/[−–]/g, '-')
    .replace(/(vnđ|vnd|đồng|₫|đ)/gi, '');
  let sign = 1;
  if (/^\(.*\)$/.test(s)) [s, sign] = [s.slice(1, -1), -1];
  else if (/^\d.*-$/.test(s)) [s, sign] = [s.slice(0, -1), -1];
  if (/^[+-]/.test(s)) {
    if (s[0] === '-') sign = -sign;
    s = s.slice(1);
  }
  if (!/^\d[\d.,]*$/.test(s)) return BAD;
  const n = Number(plainDigits(s));
  return Number.isFinite(n) ? (n === 0 ? 0 : sign * n) : BAD;
}

function plainDigits(s: string): string {
  const [dot, comma] = [s.lastIndexOf('.'), s.lastIndexOf(',')];
  if (dot >= 0 && comma >= 0) {
    const [decimal, group] = dot > comma ? ['.', ','] : [',', '.'];
    const [whole, rest, more] = s.split(decimal);
    return more === undefined && isGrouped(whole!, group) ? `${whole!.replaceAll(group, '')}.${rest}` : 'x';
  }
  const sep = dot >= 0 ? '.' : ',';
  if (dot < 0 && comma < 0) return s;
  if (isGrouped(s, sep)) return s.replaceAll(sep, '');
  return s.split(sep).length === 2 ? s.replace(sep, '.') : 'x';
}
const isGrouped = (s: string, sep: string) => (sep === '.' ? /^[1-9]\d{0,2}(\.\d{3})+$/ : /^[1-9]\d{0,2}(,\d{3})+$/).test(s) || /^\d+$/.test(s);

/** Whole đồng. */
export function moneyOf(c: Cell): Parsed<number> {
  const n = numberOf(c);
  return typeof n === 'number' ? Math.round(n) || 0 : n;
}

export interface When {
  iso: string;
  /** The day in Vietnam. */
  day: VnDate;
}
/** `dmy`: 05/12 is 5 December, as in Vietnam. */
export type DateOrder = 'dmy' | 'mdy';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TIME = String.raw`(?:[T\s,]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(am|pm|sa|ch)?)?`;
const SLASHED = new RegExp(String.raw`^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})${TIME}$`, 'i');
const TIME_FIRST = /^(\d{1,2}):(\d{2})(?::(\d{2}))?[\s,]+(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;
const YEAR_FIRST = new RegExp(String.raw`^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})${TIME}\s*(z|[+-]\d{2}:?\d{2})?$`, 'i');
const COMPACT = /^(20\d{2})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})?)?$/;
const DAY_NAMED = new RegExp(String.raw`^(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s,-]+(\d{4})${TIME}$`, 'i');
const MONTH_NAMED = new RegExp(String.raw`^([a-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})${TIME}$`, 'i');

type Parts = [year: string, month: string | number, day: string, h?: string, m?: string, s?: string, half?: string, zone?: string];

function partsOf(s: string, order: DateOrder): Parts | null {
  let m = SLASHED.exec(s);
  if (m) return [m[3]!, order === 'dmy' ? m[2]! : m[1]!, order === 'dmy' ? m[1]! : m[2]!, m[4], m[5], m[6], m[7]];
  if ((m = TIME_FIRST.exec(s))) return [m[6]!, order === 'dmy' ? m[5]! : m[4]!, order === 'dmy' ? m[4]! : m[5]!, m[1], m[2], m[3]];
  if ((m = YEAR_FIRST.exec(s))) return [m[1]!, m[2]!, m[3]!, m[4], m[5], m[6], m[7], m[8]];
  if ((m = COMPACT.exec(s))) return [m[1]!, m[2]!, m[3]!, m[4], m[5], m[6]];
  if ((m = DAY_NAMED.exec(s))) return [m[3]!, MONTHS.indexOf(m[2]!.toLowerCase()) + 1, m[1]!, m[4], m[5], m[6], m[7]];
  if ((m = MONTH_NAMED.exec(s))) return [m[3]!, MONTHS.indexOf(m[1]!.toLowerCase()) + 1, m[2]!, m[4], m[5], m[6], m[7]];
  return null;
}

/** A moment, read in Vietnam time unless the value or its column (`offsetMin`) says otherwise. */
export function whenOf(c: Cell, order: DateOrder = 'dmy', offsetMin = VN_OFFSET_MIN): Parsed<When> {
  if (isBlank(c)) return null;
  const s = isSheetTime(c) ? c.wall : typeof c === 'boolean' ? '' : String(c).trim();
  const p = partsOf(s, order);
  if (!p) return BAD;
  const [year, month, day, , minute, second] = p.map((v) => Number(v ?? 0)) as [number, number, number, number, number, number];
  let hour = Number(p[3] ?? 0);
  const half = p[6]?.toLowerCase();
  if (half) {
    if (hour < 1 || hour > 12) return BAD;
    hour = (hour % 12) + (half === 'pm' || half === 'ch' ? 12 : 0);
  }
  const t = Date.UTC(year, month - 1, day, hour, minute, second);
  const d = new Date(t);
  if (year < 2010 || year > 2100 || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return BAD;
  const at = t - zoneOf(p[7], offsetMin) * 60_000;
  return { iso: new Date(at).toISOString(), day: vnDate(at) };
}

function zoneOf(z: string | undefined, fallback: number): number {
  if (!z) return fallback;
  if (z.toLowerCase() === 'z') return 0;
  const n = Number(z.slice(1, 3)) * 60 + Number(z.slice(-2));
  return z[0] === '-' ? -n : n;
}

/** The first two numbers of a date that starts with its day or its month. */
function dayAndMonth(c: Cell): [number, number] | null {
  if (typeof c !== 'string') return null;
  const s = c.trim();
  const m = SLASHED.exec(s) ?? TIME_FIRST.exec(s)?.slice(3);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** 05/12/2026 is 5 December or 12 May. */
export function worksBothWays(c: Cell): boolean {
  const d = dayAndMonth(c);
  return d !== null && d[0] <= 12 && d[1] <= 12 && d[0] !== d[1];
}

/**
 * Which way round these dates are written. One that only works as month/day settles it for all of them; two that
 * disagree leave day/month, and the impossible ones are then skipped by name. Null: every date works both ways.
 */
export function dateOrderOf(cells: Iterable<Cell>): DateOrder | null {
  let monthFirst = false;
  for (const c of cells) {
    const d = dayAndMonth(c);
    if (!d) continue;
    if (d[0] > 12) return 'dmy';
    if (d[1] > 12) monthFirst = true;
  }
  return monthFirst ? 'mdy' : null;
}

/** "11/2026", "Tháng 11/2026", "2026-11": a whole month, as its first day. */
export function monthOf(c: Cell): VnDate | null {
  const s = plainText(c).replace(/^(thang|month)\s*/, '');
  const m = /^(\d{1,2})\s*[/.-]\s*(\d{4})$/.exec(s) ?? /^(\d{4})\s*[/.-]\s*(\d{1,2})$/.exec(s);
  if (!m) return null;
  const [year, month] = m[1]!.length === 4 ? [m[1]!, m[2]!] : [m[2]!, m[1]!];
  return Number(month) >= 1 && Number(month) <= 12 ? `${year}-${month.padStart(2, '0')}-01` : null;
}
