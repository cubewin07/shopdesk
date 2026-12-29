import type { Shop } from '../../../../core/domain';
import type { ReconciledOrder } from '../../../../core/reconcile/reconcile';
import { vi } from '../../../i18n/vi';
import { formatVnd, vnDate } from '../../overview/format';

const t = vi.money.reconcile;

/** "05/12", with the year once it isn't this one. */
export function shortDate(iso: string, now = Date.now()): string {
  const year = (v: number) => new Date(v + 7 * 3_600_000).getUTCFullYear();
  const y = year(Date.parse(iso));
  return y === year(now) ? vnDate(iso) : `${vnDate(iso)}/${y}`;
}
const dayOf = (ms: number) => shortDate(new Date(ms).toISOString());

/** What an order is about, in one amount. */
export function amountOf(o: ReconciledOrder): string {
  if (o.result === 'overdue') return o.sales === null ? t.unpaidUnknown : t.unpaid(formatVnd(o.sales));
  // Within the tolerance it is a match, whatever small difference is left.
  if (o.result !== 'match' && o.difference) return o.difference < 0 ? t.short(formatVnd(-o.difference)) : t.over(formatVnd(o.difference));
  const known = o.paid ?? o.sales;
  return known === null ? '–' : formatVnd(known);
}

export const paidOf = (o: ReconciledOrder): string | null =>
  o.paid === null ? null : o.expected === null || o.result === 'match' ? null : t.gotOf(formatVnd(o.paid), formatVnd(o.expected));

/** Why it got its result, in one sentence. */
export function whyOf(o: ReconciledOrder): string {
  const due = o.dueAt === null ? null : dayOf(o.dueAt);
  switch (o.result) {
    case 'unknown':
      return o.missing === 'fees' ? t.missingFees(o.unstated.map((p) => vi.money.feeParts[p].toLowerCase()).join(', ')) : t.missing[o.missing!];
    case 'overdue':
      return t.why.overdue(due ?? '');
    case 'waiting':
      return due === null ? t.why.notDelivered : o.paid === null ? t.why.waitingUntil(due) : t.why.partPaid(due);
    case 'match':
      return o.paid === null ? t.why.nothingDue : t.why.match;
    case 'differs':
      if (o.paid === 0) return t.why.settledAtZero;
      if (o.part === null) return t.why.unclear;
      if (o.part === 'sales') return o.difference! < 0 ? t.why.salesLess : t.why.salesMore;
      return o.difference! < 0 ? t.why.deductedMore : t.why.deductedLess;
  }
}

export const whenOf = (o: ReconciledOrder): string => (o.placedAt ? t.placed(shortDate(o.placedAt)) : o.settledAt ? t.settledOn(shortDate(o.settledAt)) : '');
export const shopById = (shops: readonly Shop[], id: string): Shop | undefined => shops.find((s) => s.id === id);
