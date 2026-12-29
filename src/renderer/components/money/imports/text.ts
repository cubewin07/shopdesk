import type { ImportNote, ImportPreview, Span } from '../../../../core/import/types';
import { FIELDS } from '../../../../core/import/fields';
import type { ImportKind } from '../../../../core/import/types';
import { vnDate } from '../../../../core/stats/period';
import { vi } from '../../../i18n/vi';
import { formatCount } from '../../overview/format';

const t = vi.money.imports;

/** "2026-12-05" as 05/12/2026. */
export const dayText = (day: string): string => day.split('-').toReversed().join('/');
/** "09:30 05/12/2026" in Vietnam, as the file says it, whatever this computer's clock. */
export const timeText = (iso: string): string =>
  new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
/** Days are kept as a day or as a moment; the end of a stretch is the moment after its last day. */
const dayOf = (at: string, back = 0): string => dayText(at.length === 10 ? at : vnDate(Date.parse(at) - back));
export const spanText = (s: Span): { from: string; to: string } => ({ from: dayOf(s.from), to: dayOf(s.to, 1) });

export const fieldName = (field: string): string => t.fields[field] ?? field;
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
export const fieldsOf = (kind: ImportKind): string[] => FIELDS[kind].map((f) => f.id);
/** Several columns can be the same kind of fee; every other field is one column. */
export const isShared = (kind: ImportKind, field: string): boolean => FIELDS[kind].find((f) => f.id === field)?.many === true;

const listed = (values: { text: string; count: number }[]): string => values.slice(0, 5).map((v) => `${v.text} (${formatCount(v.count)})`).join(', ') + (values.length > 5 ? '…' : '');

export function noteText(n: ImportNote): string {
  switch (n.code) {
    case 'other_platform':
      return t.notes.otherPlatform(vi.platform[n.platform]);
    case 'unknown_status':
      return t.notes.unknownStatus(listed(n.values));
    case 'unknown_fee':
      return t.notes.unknownFee(listed(n.values));
    case 'unexplained':
      return t.notes.unexplained(formatCount(n.count));
    case 'gross_differs':
      return t.notes.grossDiffers;
    case 'dates_unsure': {
      const [, month, day] = n.day.split('-').map(Number);
      return t.notes.datesUnsure(n.text, String(day), String(month));
    }
    case 'one_status':
      return t.notes.oneStatus(vi.orderStatus[n.status]);
    case 'ads_overlap':
      return t.notes.adsOverlap(formatCount(n.days));
    case 'costs_differ':
      return t.notes.costsDiffer(formatCount(n.count));
  }
}

/** The one line that says what the file brings, before (`done` false) or after importing. */
export function headline(kind: ImportKind, { counts: c }: Pick<ImportPreview, 'counts'>, done: boolean): string {
  const unit = t.units[kind];
  if (c.added > 0) return done ? t.done(formatCount(c.added), unit) : t.willAdd(formatCount(c.added), unit);
  if (c.updated > 0) return done ? t.doneUpdated(formatCount(c.updated), unit) : t.willUpdate(formatCount(c.updated), unit);
  if (c.known === 0) return t.nothingReadable;
  return done ? t.doneNothing : t.nothingNew;
}

export function rest(kind: ImportKind, p: Pick<ImportPreview, 'counts' | 'costPrices' | 'payouts'>): string {
  const { known, updated, skipped, added } = p.counts;
  return [
    known > 0 && `${t.known(formatCount(known), t.units[kind])}${updated > 0 && added > 0 ? `, ${t.updated(formatCount(updated))}` : ''}`,
    p.costPrices > 0 && t.costPrices(formatCount(p.costPrices)),
    p.payouts > 0 && t.payouts(formatCount(p.payouts)),
    skipped > 0 && t.skipped(formatCount(skipped)),
  ]
    .filter(Boolean)
    .join(' · ');
}

export const isGone = (e: unknown): boolean => String(e).includes('import_file_gone');
