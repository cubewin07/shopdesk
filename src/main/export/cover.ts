import { platformName } from '../../shared/labels.vi';
import type { Platform, Shop } from '../../core/domain';
import type { OutSheet } from '../../core/sheet/write-xlsx';
import { vnDate as vnDay, type PeriodSpec } from '../../core/stats/period';
import { vi } from '../../renderer/i18n/vi';

const t = vi.exports.cover;

/** One line of the first sheet. All words, to be read from the left; the other sheets have the numbers and dates. */
export type CoverLine = [label: string, value: string];

/** The first sheet of every file: what it holds, and what to know before using it. */
export function coverSheet(lines: readonly CoverLine[], notes: readonly string[]): OutSheet {
  return {
    name: t.sheet,
    columns: [{ header: t.sheet, width: 24 }, { header: '', width: 90 }],
    rows: [...lines, ...[...notes, t.times, t.emptyCells].map((n): CoverLine => [t.note, n])],
  };
}

/** "29/12/2026" in Vietnam: a file is read long after this year. */
export const fullDay = (at: number | string): string => vnDay(typeof at === 'string' ? Date.parse(at) : at).split('-').toReversed().join('/');
/** The days from `from` until `to`, which is not included. */
export function fullDays(from: string, to: string): string {
  const [a, b] = [fullDay(from), fullDay(Date.parse(to) - 1)];
  return a === b ? a : `${a} đến ${b}`;
}

/** "Tháng này, 01/12/2026 đến 29/12/2026"; days the owner chose have no name of their own. */
export const periodText = (kind: PeriodSpec['kind'], from: string, to: string): string => (kind === 'custom' ? fullDays(from, to) : `${vi.overview.periods[kind]}, ${fullDays(from, to)}`);

export const shopName = (shops: readonly Shop[], id: string | null | undefined): string => shops.find((s) => s.id === id)?.displayName ?? '';
export const shopPlatform = (shops: readonly Shop[], id: string): string => {
  const platform = shops.find((s) => s.id === id)?.platform;
  return platform ? platformName[platform] : '';
};
/** "15:02 29/12/2026" in Vietnam. */
export const moment = (at: Date): string => at.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

/** "Bếp Xinh", "Shopee", or everything. */
export const scopeText = (shops: readonly Shop[], q: { shopId?: string; platform?: Platform }): string => (q.shopId ? shopName(shops, q.shopId) : q.platform ? platformName[q.platform] : t.everything);
/** For a cell that shows a moment; one that isn't known stays empty. */
export const at = (iso: string | null | undefined): Date | null => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso) : null);
