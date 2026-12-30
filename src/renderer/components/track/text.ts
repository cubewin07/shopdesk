import type { Problem, ProblemKind, Undecided } from '../../../core/tracking/judge';
import type { TrackDetail, TrackedOrder } from '../../../core/tracking/tracking';
import { vi } from '../../i18n/vi';
import { shortDate } from '../money/reconcile/text';
import { formatVnd, formatWait, vnTime } from '../overview/format';

const t = vi.track;

export type Group = keyof typeof t.groups;
export const GROUPS = ['answer', 'goods', 'money', 'other'] as const satisfies readonly Group[];
const GROUP_OF: Record<ProblemKind, Group> = {
  reply_due: 'answer',
  goods_not_received: 'goods', goods_late: 'goods', refunded_no_goods: 'goods', goods_missing: 'goods', goods_damaged: 'goods',
  kept_charge: 'money', refund_over: 'money', later_charge: 'money', compensation_missing: 'money', claim_unanswered: 'money', not_paid: 'money', paid_wrong: 'money', unusual_fee: 'money',
  no_news: 'other',
};
/** One order stands in one group: the most pressing of what is wrong with it. */
export const groupOf = (o: TrackedOrder): Group => GROUPS.find((g) => o.problems.some((p) => GROUP_OF[p.kind] === g)) ?? 'other';
export const firstOf = (o: TrackedOrder): Problem => o.problems.find((p) => GROUP_OF[p.kind] === groupOf(o))!;

/** What the platform's page calls a charge, or else what kind it is. */
export function chargeName(c: { label?: string; part?: string }): string {
  if (c.label) return c.label;
  if (c.part === 'gross') return vi.money.reconcile.sheet.sales;
  if (c.part === 'refund') return vi.money.reconcile.sheet.refund;
  return vi.money.feeParts[(c.part ?? 'otherFee') as keyof typeof vi.money.feeParts];
}

const NAMED: ReadonlySet<ProblemKind> = new Set(['kept_charge', 'later_charge', 'unusual_fee']);
export function problemText(p: Problem): string {
  const says = t.problems[p.kind];
  if (NAMED.has(p.kind) && (p.label || p.part)) return t.named(says, chargeName(p));
  return p.kind === 'refunded_no_goods' && p.label ? t.because(says, p.label) : says;
}

export const undecidedText = (u: Undecided): string => (u in t.undecided ? t.undecided[u as keyof typeof t.undecided] : u in vi.money.reconcile.missing ? vi.money.reconcile.missing[u as keyof typeof vi.money.reconcile.missing] : t.undecided.other);

export const moment = (iso: string): string => `${vnTime(iso)} ${shortDate(iso)}`;
export const leftUntil = (iso: string, now: number): string => (Date.parse(iso) > now ? t.left(formatWait(Date.parse(iso) - now)) : t.passed);

/** Facts only, for the owner to paste: what was charged, what came back, and what they ask. */
export function claimText(o: TrackDetail): string {
  const about = [...o.problems, ...o.settled];
  const codes = o.returns.map((r) => r.code).filter(Boolean);
  const reason = o.returns.find((r) => r.reason)?.reason;
  const goods = about.some((p) => GROUP_OF[p.kind] === 'goods');
  const charges = about.filter((p) => GROUP_OF[p.kind] === 'money' && p.amount !== null);
  const s = t.claimText;
  return [
    s.open(o.platformOrderId),
    codes.length > 0 && s.codes(codes.join(', ')),
    reason && s.reason(reason),
    o.receipt && s.received(shortDate(o.receipt.at), t.sheet.outcomes[o.receipt.outcome]),
    ...about.filter((p) => GROUP_OF[p.kind] === 'goods' && p.kind !== 'goods_not_received').map((p) => `${t.problems[p.kind]}.`),
    ...charges.map((p) => s.charge(problemText(p), formatVnd(Math.abs(p.amount!)))),
    o.paid !== null && s.paid(formatVnd(o.paid)),
    charges.length > 0 && s.ask,
    goods && s.askGoods,
  ]
    .filter(Boolean)
    .join('\n');
}
