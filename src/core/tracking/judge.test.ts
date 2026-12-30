import { describe, expect, test } from 'vitest';
import type { OrderStatus } from '../../connectors/types';
import { readKey } from '../finance/settlement-reads';
import type { SettlementLine, StoredCharge } from '../finance/settlements-store';
import { FEE_PARTS, type Charge } from '../finance/types';
import { checkOrder } from '../reconcile/order-check';
import { usualFees, type UnusualFee } from '../reconcile/unusual-fees';
import { judge, type TrackFacts } from './judge';
import type { Receipt } from './receipts';
import type { StoredReturn } from './returns-store';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-30T05:00:00.000Z');
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
const RULES = { tolerance: 1_000, overdueDays: 14 };

const c = (part: Charge['part'], name: string, amount: number, label = name): Charge => ({ part, name, label, amount });
/** An order of 200.000 đ with its fees, as Shopee pays it. PiShip takes 2.700 đ. */
const PAYMENT = [c('gross', 'PRODUCT_PRICE', 200_000), c('shippingFee', 'SHIPPING_FEE_PAID_BY_BUYER', 20_000), c('shippingFee', 'ACTUAL_SHIPPING_FEE', -20_000), c('commission', 'COMMISSION_FEE', -20_000), c('paymentFee', 'TRANSACTION_FEE', -10_000), c('affiliate', 'AMS_COMMISSION_FEE', -12_000, 'Phí hoa hồng Tiếp thị liên kết'), c('tax', 'VAT_WHT_AMOUNT', -3_000), c('otherFee', 'SELLER_PROTECTION_FEE', -2_700)];
/** Everything given back; PiShip pays the way back. */
const TAKEN_BACK = [c('refund', 'REFUND_AMOUNT', -200_000), c('returnCost', 'REVERSE_SHIPPING_FEE', -40_000), c('returnCost', 'RSF_SELLER_PROTECTION_FEE_CLAIM_AMOUNT', 40_000), c('commission', 'COMMISSION_FEE', 20_000), c('paymentFee', 'TRANSACTION_FEE', 10_000), c('affiliate', 'AMS_COMMISSION_FEE', 12_000), c('tax', 'VAT_WHT_AMOUNT', 3_000)];
const without = (list: Charge[], name: string) => list.filter((x) => x.name !== name);

interface Given {
  status?: OrderStatus;
  /** What Shopee paid and then changed, oldest first, each some days ago. */
  money?: { at: number; charges: Charge[] }[];
  returns?: Partial<StoredReturn>[];
  receipt?: Receipt['outcome'];
  asked?: number | null;
  followed?: number | null;
  created?: number;
  unusual?: UnusualFee[];
  usual?: boolean;
}

function facts(g: Given): TrackFacts {
  const money = g.money ?? [];
  const charges: StoredCharge[] = money.flatMap((m, i) => m.charges.map((x) => ({ ...x, platformOrderId: 'A', settlementKey: i === 0 ? readKey('A') : readKey('A', `${i}|0`), settledAt: ago(m.at) })));
  const lines: SettlementLine[] = money.map((m) => {
    const of = (part: Charge['part']) => m.charges.filter((x) => x.part === part).reduce((n, x) => n + x.amount, 0);
    return { shopId: 's', platformOrderId: 'A', payoutRef: null, settledAt: ago(m.at), gross: of('gross') || null, refund: 0 - of('refund'), fees: Object.fromEntries(FEE_PARTS.map((p) => [p, 0 - of(p)])), net: m.charges.reduce((n, x) => n + x.amount, 0) };
  });
  const status = g.status ?? 'completed';
  const createdAt = NOW - (g.created ?? 12) * DAY;
  return {
    status,
    createdAt,
    items: [{ name: 'Nồi', variant: '20cm', quantity: 2, price: 100_000 }],
    returns: (g.returns ?? []).map((r, i): StoredReturn => ({
      shopId: 's', key: `return|${i}`, kind: 'return', platformOrderId: 'A', code: '', stage: 'refunded', stageRaw: '', hint: '', reason: 'Hàng lỗi', solution: '', refund: 200_000, compensation: null, delivered: true, goodsMoving: false, goodsBackAt: null, replyBy: null,
      items: [{ name: 'Nồi', variant: '20cm', quantity: 2, returned: 2 }], firstSeenAt: ago(5), changedAt: ago(3), history: [], ...r,
    })),
    followedSince: g.followed === undefined ? NOW - 20 * DAY : g.followed,
    lines,
    charges,
    moneyAskedAt: g.asked === undefined ? NOW - DAY : g.asked,
    receipt: g.receipt ? { outcome: g.receipt, note: '', at: ago(1) } : null,
    check: checkOrder({ status, total: 200_000, createdAt, deliveredAt: null }, lines, { rules: RULES, files: [{ from: 0, to: NOW }], now: NOW }),
    unusual: g.unusual ?? [],
    usual: g.usual ? usualFees(Array.from({ length: 30 }, () => ({ sales: 200_000, fees: { commission: 20_000, paymentFee: 10_000, affiliate: 12_000 } }))) : null,
  };
}
const run = (g: Given) => judge(facts(g), RULES, NOW);
const kinds = (g: Given) => run(g).problems.map((p) => p.kind);
const back = (over: Partial<StoredReturn> = {}): Partial<StoredReturn> => ({ goodsBackAt: ago(4), ...over });

describe('sold, and nobody asked for anything back', () => {
  test('paid as stated: watched, because Shopee can still take it back', () => {
    expect(run({ money: [{ at: 5, charges: PAYMENT }] })).toEqual({ stage: 'watching', problems: [], undecided: [], allowed: 2_700 });
  });

  test('30 days after the payment it is done', () => {
    expect(run({ created: 60, money: [{ at: 31, charges: PAYMENT }] }).stage).toBe('done');
  });

  test('not paid: waits until the deadline, then is a problem', () => {
    expect(run({ created: 10 })).toMatchObject({ stage: 'to_be_paid', problems: [] });
    expect(run({ created: 15 }).problems).toEqual([{ kind: 'not_paid', amount: 200_000, since: ago(1) }]);
  });

  test('paid only in part before the deadline: the rest is still waited for', () => {
    const part = [c('gross', 'PRODUCT_PRICE', 120_000), c('commission', 'COMMISSION_FEE', -12_000)];
    expect(run({ created: 10, money: [{ at: 1, charges: part }] })).toMatchObject({ stage: 'to_be_paid', problems: [] });
  });

  test('a deduction that only a payout file tells of counts beside the charges that were read', () => {
    const f = facts({ money: [{ at: 8, charges: PAYMENT }] });
    const line: SettlementLine = { ...f.lines[0]!, settledAt: ago(2), gross: null, refund: 0, fees: { otherFee: 43_000 }, net: -43_000 };
    expect(judge({ ...f, lines: [...f.lines, line], returns: [], check: { ...f.check } }, RULES, NOW).problems).toMatchObject([{ kind: 'later_charge', amount: 43_000 }]);
  });

  test('on its way: a problem after 10 days without news', () => {
    expect(run({ status: 'shipping', created: 9 })).toMatchObject({ stage: 'shipping', problems: [] });
    expect(kinds({ status: 'shipping', created: 11 })).toEqual(['no_news']);
  });

  test('money taken back later without a return is named, with what Shopee calls it', () => {
    const r = run({ money: [{ at: 8, charges: PAYMENT }, { at: 2, charges: [c('otherFee', 'ADJUSTMENT', -43_000, 'Chương trình thử')] }] });
    expect(r.problems).toEqual([{ kind: 'later_charge', amount: 43_000, name: 'ADJUSTMENT', label: 'Chương trình thử', part: 'otherFee', since: ago(2) }]);
  });

  test("while returns can't be read, that is undecided, not right and not wrong", () => {
    const money = [{ at: 8, charges: PAYMENT }, { at: 2, charges: [c('refund', 'REFUND_AMOUNT', -50_000)] }];
    expect(run({ money, followed: null })).toMatchObject({ problems: [], undecided: ['returns_not_read'] });
  });

  test('taken back later and then given back again: nothing is missing', () => {
    const taken = [{ at: 8, charges: PAYMENT }, { at: 4, charges: [c('otherFee', 'ADJUSTMENT', -20_000)] }];
    expect(kinds({ money: [...taken, { at: 2, charges: [c('otherFee', 'ADJUSTMENT', 20_000)] }] })).toEqual([]);
    expect(run({ money: [...taken, { at: 2, charges: [c('otherFee', 'ADJUSTMENT', 15_000)] }] }).problems).toMatchObject([{ kind: 'later_charge', amount: 5_000, since: ago(4) }]);
  });

  test('a refund inside the payment itself, without a return: the sums add up, and the money is gone all the same', () => {
    const money = [{ at: 5, charges: [...PAYMENT, c('refund', 'REFUND_AMOUNT', -50_000)] }];
    expect(run({ money }).problems).toEqual([{ kind: 'refund_over', amount: 50_000 }]);
    expect(run({ money, returns: [{ stage: 'withdrawn' }] }).problems).toEqual([{ kind: 'refund_over', amount: 50_000 }]);
    expect(run({ money, followed: null })).toMatchObject({ problems: [], undecided: ['returns_not_read'] });
    expect(kinds({ money: [...money, { at: 2, charges: [c('refund', 'REFUND_AMOUNT', 50_000)] }] })).toEqual([]);
  });

  test('a fee the shop normally does not have', () => {
    const fee: UnusualFee = { kind: 'high', part: 'commission', charged: 60_000, usual: 20_000, carrying: 30, orders: 30 };
    expect(run({ money: [{ at: 5, charges: PAYMENT }], unusual: [fee] }).problems).toEqual([{ kind: 'unusual_fee', amount: 40_000, name: 'commission', part: 'commission' }]);
  });
});

describe('everything came back', () => {
  const inOne = [{ at: 3, charges: [...PAYMENT, ...TAKEN_BACK] }];
  const later = [{ at: 9, charges: PAYMENT }, { at: 3, charges: TAKEN_BACK }];

  test.each([['before the payment', inOne], ['after it, on another day', later], ['both on one day', [{ at: 3, charges: PAYMENT }, { at: 3, charges: TAKEN_BACK }]]])("taken off %s: only PiShip's fee stays, and that is right", (_n, money) => {
    expect(run({ money, returns: [back()], receipt: 'good' })).toEqual({ stage: 'watching', problems: [], undecided: [], allowed: 2_700 });
  });

  test('a commission that was not given back is named with its amount', () => {
    for (const charges of [without(TAKEN_BACK, 'AMS_COMMISSION_FEE')]) {
      expect(run({ money: [{ at: 9, charges: PAYMENT }, { at: 3, charges }], returns: [back()], receipt: 'good' }).problems).toEqual([{ kind: 'kept_charge', amount: 12_000, name: 'AMS_COMMISSION_FEE', label: 'Phí hoa hồng Tiếp thị liên kết', part: 'affiliate' }]);
    }
  });

  test('so is a charge that only has a description', () => {
    const r = run({ money: [...later, { at: 1, charges: [c('otherFee', 'ADJUSTMENT', -43_000, 'Chương trình thử')] }], returns: [back()], receipt: 'good', asked: NOW });
    expect(r.problems).toEqual([{ kind: 'kept_charge', amount: 43_000, name: 'ADJUSTMENT', label: 'Chương trình thử', part: 'otherFee' }]);
  });

  test('the way back charged to the shop', () => {
    const r = run({ money: [{ at: 3, charges: [...PAYMENT, ...without(TAKEN_BACK, 'RSF_SELLER_PROTECTION_FEE_CLAIM_AMOUNT')] }], returns: [back()], receipt: 'good' });
    expect(r.problems).toMatchObject([{ kind: 'kept_charge', amount: 40_000, name: 'REVERSE_SHIPPING_FEE' }]);
  });

  test('more taken than was paid', () => {
    const more = [...without(TAKEN_BACK, 'REFUND_AMOUNT'), c('refund', 'REFUND_AMOUNT', -230_000)];
    expect(run({ money: [{ at: 9, charges: PAYMENT }, { at: 3, charges: more }], returns: [back()], receipt: 'good' }).problems).toMatchObject([{ kind: 'kept_charge', amount: 30_000, name: 'REFUND_AMOUNT' }]);
  });

  test("the shop's own voucher is part of the price", () => {
    const voucher = [...PAYMENT, c('otherFee', 'VOUCHER_DISCOUNT_FROM_SELLER', -15_000)];
    const money = [{ at: 3, charges: [...voucher, ...without(TAKEN_BACK, 'REFUND_AMOUNT'), c('refund', 'REFUND_AMOUNT', -185_000)] }];
    expect(run({ money, returns: [back()], receipt: 'good' }).problems).toEqual([]);
  });

  test('a few đồng are no problem', () => {
    expect(kinds({ money: [{ at: 3, charges: [...PAYMENT, ...TAKEN_BACK, c('tax', 'PIT_WHT_AMOUNT', -900)] }], returns: [back()], receipt: 'good' })).toEqual([]);
  });

  test('not asked about since the return changed: undecided, and it does not close', () => {
    expect(run({ money: later, returns: [back({ changedAt: ago(0.5) })], receipt: 'good' })).toMatchObject({ stage: 'coming_back', problems: [], undecided: ['money_not_read'] });
  });

  test('marked returned, and Shopee was never asked what it paid: open, never done', () => {
    expect(judge(facts({ status: 'return_refund', asked: null }), RULES, NOW)).toMatchObject({ stage: 'to_be_paid', problems: [], undecided: ['return_unknown', 'not_read'] });
  });

  test('marked returned without a return to be found: it says so', () => {
    expect(judge(facts({ status: 'return_refund' }), RULES, NOW).undecided).toEqual(['return_unknown']);
  });

  test("a cancelled order that was still charged for, without any return", () => {
    expect(run({ status: 'cancelled', money: [{ at: 3, charges: [c('commission', 'COMMISSION_FEE', -5_000)] }] }).problems).toMatchObject([{ kind: 'kept_charge', amount: 5_000 }]);
  });
});

describe('some of it came back', () => {
  const some = (refund: number, returned = 1): Partial<StoredReturn> => back({ refund: 90_000, items: [{ name: 'Nồi', variant: '20cm', quantity: 2, returned }], changedAt: ago(refund ? 3 : 3) });
  const halfBack = [c('refund', 'REFUND_AMOUNT', -100_000), c('commission', 'COMMISSION_FEE', 10_000), c('paymentFee', 'TRANSACTION_FEE', 5_000), c('affiliate', 'AMS_COMMISSION_FEE', 6_000)];

  test("the price of the pieces that came back, though the buyer got less: Shopee takes its voucher's share too", () => {
    expect(run({ money: [{ at: 3, charges: [...PAYMENT, ...halfBack] }], returns: [some(1)], receipt: 'good', usual: true })).toMatchObject({ stage: 'watching', problems: [], undecided: [] });
  });

  test('taken for more than those pieces', () => {
    const more = [...without(halfBack, 'REFUND_AMOUNT'), c('refund', 'REFUND_AMOUNT', -140_000)];
    expect(run({ money: [{ at: 3, charges: [...PAYMENT, ...more] }], returns: [some(1)], receipt: 'good' }).problems).toEqual([{ kind: 'refund_over', amount: 40_000 }]);
  });

  test('fees that were not lowered with the sale', () => {
    const r = run({ money: [{ at: 3, charges: [...PAYMENT, ...without(halfBack, 'AMS_COMMISSION_FEE')] }], returns: [some(1)], receipt: 'good', usual: true });
    expect(r.problems).toMatchObject([{ kind: 'kept_charge', amount: 6_000, part: 'affiliate' }]);
  });

  test('without the price of a piece it says so', () => {
    const r = run({ money: [{ at: 3, charges: [...PAYMENT, ...halfBack] }], returns: [back({ items: [{ name: 'Khác', variant: '', quantity: 1, returned: 1 }] })], receipt: 'good' });
    expect(r).toMatchObject({ problems: [], undecided: ['piece_prices'] });
  });

  test('one piece came back, and the whole price was taken', () => {
    const money = [{ at: 3, charges: [...PAYMENT, ...TAKEN_BACK] }];
    expect(run({ money, returns: [some(1)], receipt: 'good' }).problems).toEqual([{ kind: 'refund_over', amount: 100_000 }]);
    const unknown = run({ money, returns: [back({ items: [{ name: 'Khác', variant: '', quantity: 2, returned: 1 }] })], receipt: 'good' });
    expect(unknown).toMatchObject({ problems: [], undecided: ['piece_prices'] });
  });
});

describe('the goods', () => {
  const money = [{ at: 3, charges: [...PAYMENT, ...TAKEN_BACK] }];

  test('delivered back, and nobody has received them two days later', () => {
    expect(run({ money, returns: [back({ goodsBackAt: ago(1) })] })).toMatchObject({ stage: 'to_check', problems: [] });
    expect(run({ money, returns: [back()] })).toMatchObject({ stage: 'to_check', problems: [{ kind: 'goods_not_received', amount: 200_000, since: ago(4) }] });
  });

  test('refunded and not on their way: a problem at once, with the reason', () => {
    expect(run({ money, returns: [{}] }).problems).toEqual([{ kind: 'refunded_no_goods', amount: 200_000, label: 'Hàng lỗi' }]);
    expect(kinds({ money, returns: [{ goodsMoving: true }] })).toEqual([]);
  });

  test('on their way back, but not for ever', () => {
    expect(run({ money, returns: [{ goodsMoving: true, changedAt: ago(15) }] })).toMatchObject({ stage: 'coming_back', problems: [{ kind: 'goods_late', amount: 200_000, since: ago(15) }] });
    expect(kinds({ status: 'cancelled', returns: [{ kind: 'failed_delivery', refund: 0, delivered: false, goodsMoving: true, firstSeenAt: ago(20), changedAt: ago(15) }] })).toEqual(['goods_late']);
    // While the buyer has no money back, nothing can be lost.
    expect(kinds({ money: [{ at: 9, charges: PAYMENT }], returns: [{ stage: 'coming', goodsMoving: true, changedAt: ago(15) }] })).toEqual([]);
  });

  test('back before ShopDesk began to follow: not asked about, and not called right', () => {
    expect(run({ money, returns: [back({ goodsBackAt: ago(25) })] })).toMatchObject({ stage: 'watching', problems: [], undecided: ['back_before'] });
  });

  test('nor when Shopee never closed the case, but names no day to answer by', () => {
    const old = back({ kind: 'failed_delivery', stage: 'check', goodsBackAt: ago(300), firstSeenAt: ago(20), changedAt: ago(20) });
    expect(run({ created: 310, asked: null, returns: [old] })).toMatchObject({ problems: [], undecided: expect.arrayContaining(['back_before']) });
    expect(run({ created: 310, asked: null, returns: [old] }).stage).not.toBe('to_check');
    expect(run({ created: 60, money, returns: [{ ...old, kind: 'return' }] })).toMatchObject({ stage: 'watching', problems: [], undecided: ['back_before'] });
    // Back since ShopDesk follows the shop: somebody has to say whether they are here.
    expect(kinds({ money, returns: [{ ...old, goodsBackAt: ago(4) }] })).toEqual(['goods_not_received']);
  });

  test('but asked about while Shopee still waits for the shop', () => {
    expect(kinds({ money: [{ at: 9, charges: PAYMENT }], returns: [back({ goodsBackAt: ago(25), stage: 'check', replyBy: ago(-1) })] })).toEqual(['goods_not_received', 'reply_due']);
  });

  test('damaged or not there, as the shop says', () => {
    expect(kinds({ money, returns: [back()], receipt: 'damaged' })).toEqual(['goods_damaged']);
    expect(kinds({ money, returns: [back()], receipt: 'missing' })).toEqual(['goods_missing']);
  });

  test('two cases of one order are asked about once', () => {
    expect(kinds({ money, returns: [back(), back({ kind: 'failed_delivery', refund: 0 })] })).toEqual(['goods_not_received']);
  });
});

describe('a parcel that was never delivered', () => {
  const failed = (over: Partial<StoredReturn> = {}): Partial<StoredReturn> => ({ kind: 'failed_delivery', refund: 0, delivered: false, ...over });

  test('is never paid: right once the goods are back', () => {
    expect(run({ status: 'other', returns: [failed(back())], receipt: 'good' })).toMatchObject({ stage: 'watching', problems: [], undecided: [] });
  });

  test('needs time to come back, but not forever', () => {
    expect(run({ status: 'cancelled', returns: [failed()] })).toMatchObject({ stage: 'coming_back', problems: [] });
    expect(kinds({ status: 'cancelled', returns: [failed({ firstSeenAt: ago(15) })] })).toEqual(['goods_late']);
  });

  test('charged for its way back', () => {
    const money = [{ at: 1, charges: [c('returnCost', 'RETURN_TO_SELLER_SHIPPING_FEE', -25_000), c('otherFee', 'SELLER_PROTECTION_FEE', -2_700)] }];
    expect(run({ status: 'cancelled', money, returns: [failed(back())], receipt: 'good', asked: NOW }).problems).toMatchObject([{ kind: 'kept_charge', amount: 25_000 }]);
  });
});

describe('what Shopee and the shop still have to do', () => {
  test('a deadline, also one that has passed while the return is open', () => {
    expect(run({ money: [{ at: 9, charges: PAYMENT }], returns: [{ stage: 'review', replyBy: ago(-1) }] }).problems).toEqual([{ kind: 'reply_due', amount: 200_000, by: ago(-1) }]);
    expect(kinds({ money: [{ at: 9, charges: PAYMENT }], returns: [{ stage: 'review', replyBy: ago(1) }] })).toEqual(['reply_due']);
  });

  test('a deadline to claim is nothing once the goods are here and good', () => {
    const returns = [back({ replyBy: ago(-2) })];
    const money = [{ at: 3, charges: [...PAYMENT, ...TAKEN_BACK] }];
    expect(kinds({ money, returns })).toEqual(['goods_not_received', 'reply_due']);
    expect(kinds({ money, returns, receipt: 'good' })).toEqual([]);
  });

  test('a withdrawn return leaves the sale as it was', () => {
    expect(run({ money: [{ at: 5, charges: PAYMENT }], returns: [{ stage: 'withdrawn' }] })).toMatchObject({ stage: 'watching', problems: [], undecided: [] });
  });

  test('money taken for a withdrawn return is a problem', () => {
    expect(kinds({ money: [{ at: 9, charges: PAYMENT }, { at: 2, charges: TAKEN_BACK }], returns: [{ stage: 'withdrawn' }] })).toEqual(['later_charge']);
  });

  const since = (stage: StoredReturn['stage'], days: number, over: Partial<StoredReturn> = {}): Partial<StoredReturn> => back({ stage, changedAt: ago(days), history: [{ stage, stageRaw: '', refund: null, compensation: null, goodsBackAt: null, replyBy: null, seenAt: ago(days) }], ...over });

  test('a claim without an answer for 7 days', () => {
    expect(run({ money: [{ at: 9, charges: PAYMENT }], returns: [since('claiming', 6)], receipt: 'damaged' })).toMatchObject({ stage: 'disputed', problems: [{ kind: 'goods_damaged' }] });
    expect(kinds({ money: [{ at: 9, charges: PAYMENT }], returns: [since('claiming', 8)], receipt: 'damaged' })).toContain('claim_unanswered');
  });

  test('a compensation that Shopee promised and never paid', () => {
    const money = [{ at: 9, charges: [...PAYMENT, ...TAKEN_BACK] }];
    const won = since('claim_won', 8, { compensation: 150_000 });
    expect(kinds({ money, returns: [won] })).toEqual(['compensation_missing']);
    expect(kinds({ money: [...money, { at: 2, charges: [c('otherFee', 'COMPENSATION', 150_000)] }], returns: [won] })).toEqual([]);
  });

  test('whatever stage the promise stands in, also when it does not say how much', () => {
    const money = [{ at: 9, charges: [...PAYMENT, ...TAKEN_BACK] }];
    const paid = [...money, { at: 2, charges: [c('otherFee', 'COMPENSATION', 150_000)] }];
    const refunded = since('refunded', 8, { compensation: 150_000 });
    expect(run({ money, returns: [refunded], receipt: 'missing' }).problems).toEqual([{ kind: 'compensation_missing', amount: 150_000, since: ago(8) }]);
    expect(kinds({ money: paid, returns: [refunded], receipt: 'missing' })).toEqual([]);
    const unsaid = since('claim_won', 8, { compensation: null });
    expect(kinds({ money, returns: [unsaid], receipt: 'good' })).toEqual(['compensation_missing']);
    expect(kinds({ money: paid, returns: [unsaid], receipt: 'good' })).toEqual([]);
  });

  test('a claim that was lost pays for nothing, whatever amount stands there', () => {
    const money = [{ at: 9, charges: [...PAYMENT, ...TAKEN_BACK] }];
    expect(kinds({ money, returns: [since('claim_lost', 8, { compensation: 150_000 })], receipt: 'missing' })).toEqual(['goods_missing']);
  });

  test('a compensation does not hide a charge that stayed', () => {
    const money = [{ at: 9, charges: [...PAYMENT, ...without(TAKEN_BACK, 'AMS_COMMISSION_FEE')] }, { at: 2, charges: [c('otherFee', 'COMPENSATION', 150_000)] }];
    expect(run({ money, returns: [since('compensated', 8, { compensation: 150_000 })] }).problems).toMatchObject([{ kind: 'kept_charge', amount: 12_000 }]);
  });

  test('a stage ShopDesk does not know keeps the order open', () => {
    expect(run({ money: [{ at: 9, charges: PAYMENT }], returns: [{ stage: 'unknown' }] }).stage).toBe('coming_back');
  });
});
