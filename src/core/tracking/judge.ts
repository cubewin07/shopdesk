import type { OrderStatus, ReturnStage } from '../../connectors/types';
import { isReadKey, readKey } from '../finance/settlement-reads';
import type { SettlementLine, StoredCharge } from '../finance/settlements-store';
import { OWN_VOUCHER, type FeePart } from '../finance/types';
import type { MissingData, OrderCheck } from '../reconcile/order-check';
import type { UnusualFee, UsualFees } from '../reconcile/unusual-fees';
import { DAY_MS } from '../stats/vn-time';
import type { Receipt } from './receipts';
import type { StoredReturn } from './returns-store';

/** Where an order is on its way to the money (order-tracking design §3). `problem` stages are added by what the owner did about it. */
export const TRACK_STAGES = ['shipping', 'to_be_paid', 'coming_back', 'to_check', 'disputed', 'watching', 'done'] as const;
export type TrackStage = (typeof TRACK_STAGES)[number];

export const PROBLEM_KINDS = [
  /** The shop has to answer, or can still claim, until `by`. */
  'reply_due',
  /** The carrier says the shop has the goods, and nobody there has said so. */
  'goods_not_received',
  /** On their way back for so long that they may be lost. */
  'goods_late',
  /** The buyer has the money back, and the goods aren't on their way. */
  'refunded_no_goods',
  /** Somebody at the shop said that the goods didn't come, or came damaged. */
  'goods_missing',
  'goods_damaged',
  /** Everything came back, and this was charged all the same. */
  'kept_charge',
  /** Taken for more than the pieces that came back. */
  'refund_over',
  /** Taken back after the payment, though there is no return. */
  'later_charge',
  'compensation_missing',
  'claim_unanswered',
  'not_paid',
  'paid_wrong',
  'unusual_fee',
  'no_news',
] as const;
export type ProblemKind = (typeof PROBLEM_KINDS)[number];

export interface Problem {
  kind: ProblemKind;
  /** What it is about, in đồng. Null: not known. */
  amount: number | null;
  /** The platform's own name of the charge, and what its page calls it. */
  name?: string;
  label?: string;
  part?: FeePart | 'gross' | 'refund';
  /** The deadline, or since when. */
  by?: string;
  since?: string;
}

/** What is missing to decide. An order with one of these never counts as right. */
export type Undecided =
  | MissingData
  /** Its payment hasn't been read since the return changed. */
  | 'money_not_read'
  /** Whether this order has a return isn't known. */
  | 'returns_not_read'
  /** The goods came back before ShopDesk began to follow, so nobody was asked. */
  | 'back_before'
  /** The order says it was returned, and the shop's list of returns has nothing of it. */
  | 'return_unknown'
  /** What the returned pieces cost isn't known. */
  | 'piece_prices';

export interface Verdict {
  stage: TrackStage;
  problems: Problem[];
  undecided: Undecided[];
  /** The charge for PiShip that may stay. */
  allowed: number;
}

export interface TrackFacts {
  status: OrderStatus | null;
  createdAt: number | null;
  /** The goods in the order with the price of one, by the name the shop sells them under. */
  items: readonly { name: string; variant: string; quantity: number; price: number }[];
  returns: readonly StoredReturn[];
  /** When this shop's returns were first read. Null: never. */
  followedSince: number | null;
  lines: readonly SettlementLine[];
  charges: readonly StoredCharge[];
  /** When the platform was last asked what it paid for this order. */
  moneyAskedAt: number | null;
  receipt: Receipt | null;
  check: OrderCheck;
  unusual: readonly UnusualFee[];
  usual: UsualFees | null;
}

export interface JudgeRules {
  tolerance: number;
  overdueDays: number;
}

/** Open to change (design §3). */
export const NO_NEWS_DAYS = 10;
export const RECEIVE_DAYS = 2;
const ANSWER_DAYS = 7;
const WATCH_DAYS = 30;
/** A parcel needs its time to come back, but not for ever. */
const COMING_BACK_DAYS = 14;
/** The first read goes about two months back: a charge before that could belong to a return ShopDesk never saw. */
const RETURNS_KNOWN_DAYS = 60;
/** This many times what is usual for the pieces that stayed. */
const FAR_ABOVE = 1.5;

/** PiShip's own fee is the one charge that stays when everything comes back. */
const ALLOWED = 'SELLER_PROTECTION_FEE';
/** The buyer gets no money back: they kept the goods, or never sent them. */
const NO_REFUND: ReadonlySet<ReturnStage> = new Set(['withdrawn', 'rejected', 'ended', 'won']);
const UNDER_WAY: ReadonlySet<ReturnStage> = new Set(['coming', 'check', 'review', 'shopee', 'disputed', 'unknown']);
const WITH_THE_PLATFORM: ReadonlySet<ReturnStage> = new Set(['shopee', 'disputed', 'claiming']);

type Group = 'goods' | 'shipping' | 'commission' | 'paymentFee' | 'affiliate' | 'tax' | 'other';
const GROUP: Record<StoredCharge['part'], Group> = { gross: 'goods', refund: 'goods', shippingFee: 'shipping', returnCost: 'shipping', commission: 'commission', paymentFee: 'paymentFee', affiliate: 'affiliate', tax: 'tax', otherFee: 'other' };

/** What Shopee states as compensation. After a lost claim, the amount is only what was asked for. */
const promised = (x: StoredReturn): number => (x.stage === 'claim_lost' ? 0 : (x.compensation ?? 0));

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);
const time = (iso: string): number => Date.parse(iso);

interface Kept {
  amount: number;
  name: string;
  label: string;
  part: StoredCharge['part'];
}

/** What stays of an order's charges once those that belong together are set against each other. Negative was taken. */
function leftOver(charges: readonly StoredCharge[]): Map<string, Kept> {
  const groups = Map.groupBy(charges, (c) => (c.name === OWN_VOUCHER ? 'goods' : c.part === 'otherFee' ? `other|${c.name}|${c.label}` : GROUP[c.part]));
  return new Map(
    [...groups].map(([key, all]) => {
      // Named after its largest charge.
      const main = all.toSorted((a, b) => a.amount - b.amount)[0]!;
      return [key, { amount: sum(all.map((c) => c.amount)), name: main.name, label: main.label, part: main.part }];
    }),
  );
}

/** The charges behind the lines. Lines read before names were kept, or from a file, have only their kind. */
function chargesOf(f: TrackFacts): StoredCharge[] {
  const named = new Set(f.charges.map((c) => c.settledAt));
  const first = f.charges[0]?.settledAt;
  const others = f.lines.filter((l) => !named.has(l.settledAt)).flatMap((l, i) => {
    const id = l.platformOrderId ?? '';
    const base = { platformOrderId: id, settlementKey: first === undefined ? `line|${i}` : readKey(id, l.settledAt > first ? `line|${i}` : undefined), settledAt: l.settledAt, name: '', label: '' };
    return [
      ...(l.gross ? [{ ...base, part: 'gross' as const, amount: l.gross }] : []),
      ...(l.refund ? [{ ...base, part: 'refund' as const, amount: -l.refund }] : []),
      ...Object.entries(l.fees).map(([part, amount]) => ({ ...base, part: part as FeePart, amount: -amount })),
    ].filter((c) => c.amount !== 0);
  });
  return [...f.charges, ...others];
}

/** Whether an order went as it should, from what the platform says, what it paid and took, and what the shop has in hand (design §4). */
export function judge(f: TrackFacts, r: JudgeRules, now: number): Verdict {
  const problems: Problem[] = [];
  const undecided = new Set<Undecided>();
  const refunds = f.returns.filter((x) => !NO_REFUND.has(x.stage));
  const charges = chargesOf(f);
  const allowed = 0 - sum(charges.filter((c) => c.name === ALLOWED).map((c) => c.amount));

  if (refunds.length > 0) goods(refunds);
  replies();
  const money = refunds.length > 0 || f.status === 'cancelled' || f.status === 'return_refund' ? takenBack() : sold();
  return { stage: stageOf(money), problems, undecided: [...undecided], allowed };

  /** Shopee never closes some failed deliveries: one from before ShopDesk followed, with no day to answer by, waits for nobody. */
  function isOpen(x: StoredReturn): boolean {
    const forgotten = x.stage === 'check' && !x.replyBy && x.goodsBackAt !== null && f.followedSince !== null && time(x.goodsBackAt) < f.followedSince;
    return UNDER_WAY.has(x.stage) && !forgotten;
  }

  /** What the shop has to answer in time. */
  function replies(): void {
    for (const x of f.returns) {
      if (!x.replyBy) continue;
      const open = UNDER_WAY.has(x.stage);
      // Good goods in hand: letting the refund go through is the right answer, and there is nothing to claim.
      if (f.receipt?.outcome === 'good' && (x.stage === 'check' || !open)) continue;
      if (NO_REFUND.has(x.stage) || (!open && time(x.replyBy) < now)) continue;
      problems.push({ kind: 'reply_due', amount: x.refund, by: x.replyBy });
    }
  }

  /** Are the goods back? One parcel for the order, however many cases the platform made of it. */
  function goods(all: readonly StoredReturn[]): void {
    const worth = Math.max(0, ...all.map((x) => x.refund ?? 0)) || f.check.sales;
    // Whether the money came is `compensation`'s question.
    const paidFor = all.some((x) => promised(x) > 0);
    if (f.receipt && !paidFor) {
      if (f.receipt.outcome === 'missing') problems.push({ kind: 'goods_missing', amount: worth, since: f.receipt.at });
      if (f.receipt.outcome === 'damaged') problems.push({ kind: 'goods_damaged', amount: worth, since: f.receipt.at });
    }
    for (const x of all) {
      const since = stageSince(x);
      if ((x.stage === 'disputed' || x.stage === 'claiming') && now - time(since) > ANSWER_DAYS * DAY_MS) problems.push({ kind: 'claim_unanswered', amount: x.refund, since });
    }
    compensation(all);
    if (f.receipt || paidFor) return;
    const back = all.flatMap((x) => (x.goodsBackAt ? [x.goodsBackAt] : [])).toSorted()[0];
    if (back) {
      const settled = !all.some(isOpen);
      if (settled && f.followedSince !== null && time(back) < f.followedSince) undecided.add('back_before');
      else if (now - time(back) > RECEIVE_DAYS * DAY_MS) problems.push({ kind: 'goods_not_received', amount: worth, since: back });
      return;
    }
    const moving = all.filter((x) => x.goodsMoving);
    if (moving.length > 0) {
      const lost = moving.find((x) => (x.kind === 'failed_delivery' || !UNDER_WAY.has(x.stage)) && now - time(x.changedAt) > COMING_BACK_DAYS * DAY_MS);
      if (lost) problems.push({ kind: 'goods_late', amount: worth, since: lost.changedAt });
      return;
    }
    const failed = all.find((x) => x.kind === 'failed_delivery');
    if (failed) {
      if (now - time(failed.firstSeenAt) > COMING_BACK_DAYS * DAY_MS) problems.push({ kind: 'goods_late', amount: worth, since: failed.firstSeenAt });
    } else if (all.some((x) => !UNDER_WAY.has(x.stage))) problems.push({ kind: 'refunded_no_goods', amount: worth, label: all[0]!.reason });
  }

  /** Since when a return has stood where it stands. */
  function stageSince(x: StoredReturn): string {
    return x.history.findLast((h, i, all) => h.stage === x.stage && all[i - 1]?.stage !== x.stage)?.seenAt ?? x.changedAt;
  }

  /** What the platform paid that is no part of the sale. */
  function paidExtra(): number {
    return sum(charges.filter((c) => c.part === 'otherFee' && c.name !== ALLOWED && c.name !== OWN_VOUCHER && c.amount > 0).map((c) => c.amount));
  }

  /** A promise counts for nothing until its money is among the charges. */
  function compensation(all: readonly StoredReturn[]): void {
    const due = all.filter((x) => !UNDER_WAY.has(x.stage) && x.stage !== 'claiming' && (promised(x) > 0 || x.stage === 'claim_won' || x.stage === 'compensated'));
    if (due.length === 0) return;
    const amount = sum(due.map((x) => promised(x) || (x.refund ?? 0)));
    // Without a stated amount, any payment may be it.
    const enough = due.every((x) => promised(x) > 0) ? paidExtra() >= amount - r.tolerance : paidExtra() > r.tolerance;
    const since = due.map(stageSince).toSorted().at(-1)!;
    if (!enough && now - time(since) > ANSWER_DAYS * DAY_MS) problems.push({ kind: 'compensation_missing', amount: amount || null, since });
  }

  /** Something was given back to the buyer, or nothing was sold. Says whether the money side is final. */
  function takenBack(): 'final' | 'open' {
    const changed = Math.max(0, ...f.returns.map((x) => time(x.changedAt)));
    const underWay = refunds.some(isOpen);
    if (f.returns.length > 0 && (f.moneyAskedAt === null || f.moneyAskedAt < changed) && !fromFile()) {
      undecided.add('money_not_read');
      return 'open';
    }
    if (f.returns.length === 0 && f.status === 'return_refund') undecided.add('return_unknown');
    // No lines prove nothing as long as nobody asked.
    if (f.lines.length === 0 && f.moneyAskedAt === null) {
      undecided.add('not_read');
      return 'open';
    }
    if (f.lines.length === 0) return underWay ? 'open' : 'final'; // nothing was paid, and nothing taken
    const left = leftOver(charges);
    const sale = left.get('goods')?.amount ?? 0;
    const refund = 0 - sum(charges.filter((c) => c.part === 'refund').map((c) => c.amount));
    // The payment is there, and the refund still to come off.
    if (underWay && refund === 0) return 'open';
    if (sale > r.tolerance) return partly(left, sale, refund) ? 'final' : 'open';

    // Nothing of the sale is left, so nothing but PiShip's fee may be.
    if (refunds.length > 0 && bought() > pieces().reduce((n, i) => n + i.returned, 0)) overRefund(refund);
    // A compensation pays for the goods, not for a fee that stayed.
    const net = sum(charges.map((c) => c.amount)) - Math.min(paidExtra(), sum(refunds.map(promised)));
    if (net + allowed < -r.tolerance) {
      const kept = [...left.values()].filter((k) => k.name !== ALLOWED && k.amount < 0).toSorted((a, b) => a.amount - b.amount);
      const large = kept.filter((k) => k.amount < -r.tolerance);
      for (const k of large.length > 0 ? large : kept.slice(0, 1)) problems.push({ kind: 'kept_charge', amount: -k.amount, name: k.name, label: k.label, part: k.part });
    }
    return 'final';
  }

  /** Some of the pieces came back, or some of the price was given back. False: it can't be decided yet. */
  function partly(left: Map<string, Kept>, sale: number, refund: number): boolean {
    if (refund === 0) {
      // A refund Shopee calls done that isn't taken off is money the shop may still lose.
      sold();
      return refunds.every((x) => !x.refund);
    }
    if (refunds.length > 0) overRefund(refund);

    const shipping = left.get('shipping');
    if (shipping && shipping.amount < -r.tolerance) problems.push({ kind: 'kept_charge', amount: -shipping.amount, name: shipping.name, label: shipping.label, part: shipping.part });
    // The fees belong to the pieces that stayed.
    for (const part of ['commission', 'paymentFee', 'affiliate'] as const) {
      const charged = left.get(part);
      const usual = f.usual?.[part];
      if (!charged || !usual) continue;
      const over = -charged.amount - usual.on(sale);
      if (over > r.tolerance && -charged.amount > FAR_ABOVE * usual.on(sale)) problems.push({ kind: 'kept_charge', amount: over, name: charged.name, label: charged.label, part });
    }
    return true;
  }

  function bought(): number {
    return pieces().length > 0 ? sum(f.items.map((i) => i.quantity)) : 0;
  }

  /** The pieces that buyers sent back. */
  function pieces(): StoredReturn['items'] {
    return refunds.filter((x) => x.kind === 'return').flatMap((x) => x.items.filter((i) => i.returned > 0));
  }

  /** Was more taken off than the returned pieces were sold for? */
  function overRefund(refund: number): void {
    const prices = new Map(f.items.map((i) => [`${i.name}|${i.variant}`, i.price]));
    const priced = pieces().map((i) => ({ returned: i.returned, price: prices.get(`${i.name}|${i.variant}`) ?? 0 }));
    if (priced.length === 0 || priced.some((i) => i.price <= 0)) {
      undecided.add('piece_prices');
      return;
    }
    const over = refund - sum(priced.map((i) => i.returned * i.price));
    if (over > r.tolerance) problems.push({ kind: 'refund_over', amount: over });
  }

  /** Whether the returns ShopDesk knows reach back to this day, so that none means none. */
  function returnsKnown(at: string): boolean {
    return f.returns.length > 0 || (f.followedSince !== null && time(at) >= f.followedSince - RETURNS_KNOWN_DAYS * DAY_MS);
  }

  /** Nobody asked for anything back. */
  function sold(): 'final' | 'open' {
    const c = f.check;
    if (f.status === 'shipping' && f.createdAt !== null && now - f.createdAt > NO_NEWS_DAYS * DAY_MS) problems.push({ kind: 'no_news', amount: c.sales, since: new Date(f.createdAt).toISOString() });
    const isLater = (x: StoredCharge) => isReadKey(x.settlementKey) && x.settlementKey.split('|').length > 2;
    const net = (all: readonly StoredCharge[]) => sum(all.map((x) => x.amount));
    // A refund inside the payment: the sums add up, but nobody sent anything back.
    const givenBack = charges.filter((x) => x.part === 'refund');
    const refunded = -Math.max(net(givenBack), net(givenBack.filter((x) => !isLater(x))));
    if (refunds.length === 0 && refunded > r.tolerance) {
      if (returnsKnown(givenBack[0]!.settledAt)) problems.push({ kind: 'refund_over', amount: refunded });
      else undecided.add('returns_not_read');
    }
    // Deductions after the payment without a return behind them, the newest first, as far as they weren't given back.
    const later = charges.filter(isLater);
    let missing = -net(later);
    for (const change of [...Map.groupBy(later, (x) => x.settlementKey).values()].toSorted((x, y) => y[0]!.settledAt.localeCompare(x[0]!.settledAt))) {
      const taken = Math.min(-net(change), missing);
      if (taken <= r.tolerance) continue;
      missing -= taken;
      const at = change[0]!.settledAt;
      if (!returnsKnown(at)) {
        undecided.add('returns_not_read');
        continue;
      }
      const main = change.toSorted((x, y) => x.amount - y.amount)[0]!;
      problems.push({ kind: 'later_charge', amount: taken, name: main.name, label: main.label, part: main.part, since: at });
    }
    if (c.result === 'overdue') problems.push({ kind: 'not_paid', amount: c.sales, ...(c.dueAt !== null ? { since: new Date(c.dueAt).toISOString() } : {}) });
    if (c.result === 'differs' && !problems.some((p) => p.kind === 'later_charge')) problems.push({ kind: 'paid_wrong', amount: c.difference });
    if (c.result === 'unknown' && c.missing) undecided.add(c.missing);
    // Before its deadline too: it may have been paid long ago.
    if (f.status === 'completed' && f.lines.length === 0 && f.moneyAskedAt === null) undecided.add('not_read');
    for (const u of f.unusual) problems.push({ kind: 'unusual_fee', amount: u.charged - u.usual, name: u.part, part: u.part });
    return c.paid === null || c.result === 'waiting' ? 'open' : 'final';
  }

  /** Files tell of payouts by themselves: nobody has to ask. */
  function fromFile(): boolean {
    return f.lines.length > 0 && f.charges.length === 0 && f.moneyAskedAt === null;
  }

  function stageOf(moneyIs: 'final' | 'open'): TrackStage {
    if (refunds.length > 0) {
      if (refunds.some((x) => WITH_THE_PLATFORM.has(x.stage))) return 'disputed';
      const here = f.receipt && f.receipt.outcome !== 'missing';
      if (!here && refunds.some((x) => x.goodsBackAt) && !undecided.has('back_before')) return 'to_check';
      const settled = !refunds.some(isOpen);
      const waiting = !here && refunds.some((x) => x.goodsMoving || x.kind === 'failed_delivery') && !undecided.has('back_before');
      if (!settled || waiting || moneyIs === 'open') return 'coming_back';
    } else if (moneyIs === 'open') return f.status === 'shipping' || f.status === 'to_ship' || f.status === 'to_confirm' || f.status === 'unpaid' || f.status === 'cancel_requested' ? 'shipping' : 'to_be_paid';
    const last = Math.max(0, ...f.lines.map((l) => time(l.settledAt)), ...f.returns.map((x) => time(x.changedAt)));
    return now - last < WATCH_DAYS * DAY_MS ? 'watching' : 'done';
  }
}
