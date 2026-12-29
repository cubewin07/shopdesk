import { ONLINE_PLATFORMS, type Platform } from '../domain';
import { normalizeVi } from '../policy/normalize';
import type { Sheet, SheetRow } from '../sheet/types';
import { FIELDS, missingFields, MONEY_FIELDS, type Field } from './fields';
import type { ColumnMatch, ImportKind } from './types';
import { textOf, VN_OFFSET_MIN } from './values';

/** How far down a header may be: exports and bank statements start with a few lines about themselves. */
const HEADER_WITHIN = 40;

/** A header as it is compared: "Order/adjustment ID" = "orderAdjustmentId". */
export const headerKey = (header: string): string => normalizeVi(header).replace(/[^a-z0-9]+/g, '');
const BRACKETS = /\(([^)]*)\)/g;
const withoutBrackets = (header: string) => header.replace(BRACKETS, ' ');
/** What brackets behind an amount may say without changing it. Anything else (USD, nghìn đồng) may be a unit, so the name isn't taken as known. */
const HARMLESS = new Set(['', 'VND', 'đ', 'đồng', 'đơn vị: VND', 'đơn vị: đồng', 'đơn vị: đ', 'ĐVT: VND', 'ĐVT: đồng', 'ĐVT: đ', 'đơn vị tính: VND', 'đơn vị tính: đồng', 'sản phẩm', 'Include Tax', 'Including Tax', 'đã gồm thuế', 'đã bao gồm thuế', 'đã gồm VAT', 'đã bao gồm VAT'].map(headerKey));
const saysNoUnit = (header: string) => [...header.matchAll(BRACKETS)].every((m) => HARMLESS.has(headerKey(m[1]!)));

/** How each column is remembered: by its name, and by which one it is when several have that name. */
export function rememberKeys(headers: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((h) => {
    const key = headerKey(h);
    const nth = (seen.get(key) ?? 0) + 1;
    seen.set(key, nth);
    return key && nth > 1 ? `${key}#${nth}` : key;
  });
}

/** Names by priority: the shop's own platform, then general ones, then the other platforms'. */
function namesOf(f: Field, platform: Platform | null): string[] {
  const others = ONLINE_PLATFORMS.filter((p) => p !== platform);
  return [platform, 'any' as const, ...others].flatMap((p) => (p ? (f.names[p] ?? []) : [])).map(headerKey);
}

/** Matches columns to fields by name: the whole name first, then without what is in brackets, which for money must not be a unit. */
export function matchByName(kind: ImportKind, headers: readonly string[], platform: Platform | null): (string | null)[] {
  const out: (string | null)[] = headers.map(() => null);
  const whole = headers.map(headerKey);
  const short = headers.map((h) => headerKey(withoutBrackets(h)));
  const shortMoney = short.map((key, i) => (saysNoUnit(headers[i]!) ? key : ''));
  for (const f of FIELDS[kind]) {
    const keys = [whole, MONEY_FIELDS.has(f.id) ? shortMoney : short];
    const names = namesOf(f, platform);
    const free = (i: number) => out[i] === null;
    if (f.many) {
      for (const k of keys) k.forEach((key, i) => void (key && free(i) && names.includes(key) && (out[i] = f.id)));
      continue;
    }
    const at = keys.flatMap((k) => names.map((n) => k.findIndex((key, i) => key === n && free(i)))).find((i) => i >= 0);
    if (at !== undefined) out[at] = f.id;
  }
  return out;
}

const width = (rows: readonly SheetRow[]) => rows.reduce((n, r) => Math.max(n, r.cells.length), 0);
const headersOf = (r: SheetRow, columns: number): string[] => Array.from({ length: columns }, (_, i) => textOf(r.cells[i] ?? null).replace(/\s+/g, ' '));

export interface Header {
  /** Where it is in `sheet.rows`. */
  at: number;
  headers: string[];
  /** How many different fields its names match. */
  score: number;
  complete: boolean;
}

/** The row whose names match the most fields; with no match at all, the first row that is mostly text. */
export function findHeader(kind: ImportKind, sheet: Sheet, platform: Platform | null): Header | null {
  let best: Header | null = null;
  const columns = width(sheet.rows);
  sheet.rows.slice(0, HEADER_WITHIN).forEach((r, at) => {
    const headers = headersOf(r, columns);
    const fields = new Set(matchByName(kind, headers, platform).filter((f) => f !== null));
    const found: Header = { at, headers, score: fields.size, complete: missingFields(kind, fields).length === 0 };
    if (!best || found.score > best.score) best = found;
  });
  if (best !== null && (best as Header).score >= 2) return best;
  const words = (r: SheetRow) => r.cells.filter((c) => typeof c === 'string').length;
  const at = sheet.rows.slice(0, HEADER_WITHIN).reduce((b, r, i) => (words(r) > words(sheet.rows[b]!) ? i : b), 0);
  return sheet.rows[at] ? { at, headers: headersOf(sheet.rows[at], columns), score: 0, complete: false } : null;
}

/** The platform whose own names are in the file and no other's, if it is another one than the shop's. */
export function otherPlatform(kind: ImportKind, headers: readonly string[], shop: Platform | null): Platform | null {
  if (!shop || shop === 'fake') return null;
  const keys = new Set(headers.flatMap((h) => [headerKey(h), headerKey(withoutBrackets(h))]));
  const owners = new Map<string, Set<Platform | 'any'>>();
  for (const f of FIELDS[kind]) for (const [p, names] of Object.entries(f.names)) for (const n of names) owners.set(headerKey(n), (owners.get(headerKey(n)) ?? new Set()).add(p as Platform | 'any'));
  const count = (p: Platform) => [...keys].filter((k) => owners.get(k)?.size === 1 && owners.get(k)!.has(p)).length;
  const likely = ONLINE_PLATFORMS.map((p) => ({ p, n: count(p) })).toSorted((a, b) => b.n - a.n)[0]!;
  return likely.p !== shop && likely.n >= 2 && count(shop) === 0 ? likely.p : null;
}

/** Applies what was remembered and what the owner chose on top of the names. */
export function matchColumns(kind: ImportKind, headers: readonly string[], platform: Platform | null, remembered: ReadonlyMap<string, string | null>, owner: Record<number, string | null> = {}): Omit<ColumnMatch, 'sample'>[] {
  const byName = matchByName(kind, headers, platform);
  const single = new Set(FIELDS[kind].filter((f) => !f.many).map((f) => f.id));
  const known = new Set(FIELDS[kind].map((f) => f.id));
  const keys = rememberKeys(headers);
  const out = headers.map((header, index): Omit<ColumnMatch, 'sample'> => {
    const chosen = owner[index];
    if (chosen !== undefined && (chosen === null || known.has(chosen))) return { index, header, field: chosen, by: 'owner' };
    const kept = remembered.get(keys[index]!);
    if (kept !== undefined && (kept === null || known.has(kept))) return { index, header, field: kept, by: 'remembered' };
    return { index, header, field: byName[index] ?? null, by: byName[index] ? 'name' : null };
  });
  // A field that holds one column goes to whoever decided last: the owner, then memory, then the name.
  const rank = { owner: 3, remembered: 2, name: 1 };
  for (const f of single) {
    const mine = out.filter((c) => c.field === f).toSorted((a, b) => rank[b.by!] - rank[a.by!]);
    for (const c of mine.slice(1)) Object.assign(c, { field: null, by: null });
  }
  return out;
}

/** "Order settled time(UTC)" is not Vietnam time. */
export function offsetOf(header: string): number {
  const m = /\b(?:UTC|GMT)\s*(?:([+-])\s*(\d{1,2})(?::?(\d{2}))?)?/i.exec(header);
  if (!m) return VN_OFFSET_MIN;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0));
}
