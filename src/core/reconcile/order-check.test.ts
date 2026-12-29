import { describe, expect, test } from 'vitest';
import type { SettlementLine } from '../finance/settlements-store';
import { FEE_PARTS, type FeePart } from '../finance/types';
import { DAY_MS } from '../stats/vn-time';
import { checkOrder, type OrderFacts } from './order-check';
import { DEFAULT_RULES } from './rules';

const PLACED = Date.parse('2026-12-01T03:00:00.000Z');
const NOW = PLACED + 30 * DAY_MS;
const NO_FEES = Object.fromEntries(FEE_PARTS.map((p) => [p, 0])) as Record<FeePart, number>;
const files = [{ from: PLACED - 10 * DAY_MS, to: NOW }];

const order = (over: Partial<OrderFacts> = {}): OrderFacts => ({ status: 'completed', total: 500_000, createdAt: PLACED, deliveredAt: null, ...over });
const line = (over: Partial<SettlementLine> = {}): SettlementLine => ({ shopId: 's', platformOrderId: 'o1', payoutRef: 'P1', settledAt: '2026-12-10T00:00:00.000Z', gross: 500_000, refund: 0, fees: { ...NO_FEES, commission: 40_000, paymentFee: 20_000 }, net: 440_000, ...over });
const check = (o: OrderFacts, lines: SettlementLine[], over: Partial<Parameters<typeof checkOrder>[2]> = {}) => checkOrder(o, lines, { rules: DEFAULT_RULES, files, now: NOW, ...over });

describe('settled orders', () => {
  test('paid what it should bring in: khớp', () => {
    expect(check(order(), [line()])).toMatchObject({ result: 'match', sales: 500_000, fees: 60_000, expected: 440_000, paid: 440_000, difference: 0 });
  });

  test('a difference up to the tolerance is ignored, one đồng more is not', () => {
    expect(check(order(), [line({ net: 439_000 })]).result).toBe('match');
    expect(check(order(), [line({ net: 438_999 })])).toMatchObject({ result: 'differs', difference: -1_001, part: 'deductions' });
    expect(check(order(), [line({ net: 400_000 })], { rules: { ...DEFAULT_RULES, tolerance: 40_000 } }).result).toBe('match');
  });

  test('paid in two parts: both together', () => {
    const parts = [line({ gross: 300_000, fees: { ...NO_FEES, commission: 24_000 }, net: 276_000 }), line({ gross: 200_000, fees: { ...NO_FEES, commission: 16_000 }, net: 184_000, payoutRef: 'P2' })];
    expect(check(order(), parts)).toMatchObject({ result: 'match', paid: 460_000 });
    // With only the first part the rest may follow until the deadline.
    expect(check(order(), parts.slice(0, 1), { now: PLACED + 10 * DAY_MS })).toMatchObject({ result: 'waiting', difference: -200_000 });
    expect(check(order(), parts.slice(0, 1))).toMatchObject({ result: 'differs', part: 'sales', difference: -200_000 });
    expect(check(order(), parts.slice(0, 1), { files: [{ from: PLACED, to: PLACED + 9 * DAY_MS }] })).toMatchObject({ result: 'unknown', missing: 'newer_file' });
  });

  test('paid and later refunded: the refund and the fees given back count', () => {
    const later = line({ gross: null, refund: 500_000, fees: { commission: -40_000, returnCost: 30_000 }, net: -490_000 });
    expect(check(order(), [line(), later])).toMatchObject({ result: 'match', refund: 500_000, fees: 50_000, expected: -50_000, paid: -50_000 });
    expect(check(order({ status: 'return_refund' }), [line(), later]).result).toBe('match');
  });

  test('a refund whose first payment is in no file is not a difference', () => {
    for (const gross of [null, 0]) {
      expect(check(order(), [line({ gross, refund: 500_000, fees: { ...NO_FEES, commission: -40_000 }, net: -460_000 })])).toMatchObject({ result: 'unknown', missing: 'first_payment' });
    }
  });

  test('a piece sent back that the order total already leaves out is not missing twice', () => {
    // Lazada: pieces of 200.000 and 100.000, the second one returned. The order says 200.000, the payouts 300.000 − 100.000.
    const lines = (gross: number | null) => [
      line({ gross, fees: { ...NO_FEES, commission: 24_000 }, net: 276_000 }),
      line({ gross: null, refund: 100_000, fees: { ...NO_FEES, commission: -8_000 }, net: -92_000, payoutRef: 'P2' }),
    ];
    expect(check(order({ total: 200_000 }), lines(300_000))).toMatchObject({ result: 'match', sales: 300_000, refund: 100_000, fees: 16_000, expected: 184_000, paid: 184_000, difference: 0 });
    // Without the file's own sales nobody can tell this from 100.000 too much.
    expect(check(order({ total: 200_000 }), lines(null))).toMatchObject({ result: 'unknown', missing: 'returned_part', difference: 100_000 });
    // More than the refund explains is a difference.
    expect(check(order({ total: 200_000 }), [line({ gross: 300_000, refund: 50_000, fees: NO_FEES, net: 250_000 })])).toMatchObject({ result: 'differs', sales: 250_000, difference: 50_000, part: 'sales' });
  });

  test('settled at 0 is settled, and wrong unless the lines explain it', () => {
    expect(check(order(), [line({ net: 0, fees: NO_FEES })])).toMatchObject({ result: 'differs', paid: 0, difference: -500_000 });
    // Not blamed on a fee the file leaves out: no fee takes everything.
    expect(check(order(), [line({ gross: null, refund: null, net: 0, fees: {} })])).toMatchObject({ result: 'differs', paid: 0 });
    expect(check(order(), [line({ refund: 500_000, net: 0, fees: NO_FEES })]).result).toBe('match');
  });

  test('paid too much differs too', () => {
    expect(check(order(), [line({ net: 470_000 })])).toMatchObject({ result: 'differs', difference: 30_000, part: 'deductions' });
    expect(check(order(), [line({ gross: 550_000, net: 490_000 })])).toMatchObject({ result: 'differs', difference: 50_000, part: 'sales' });
  });
});

describe('deductions the file leaves out', () => {
  test('too little was paid: which fee took it is not known', () => {
    const c = check(order(), [line({ fees: { commission: 40_000 }, net: 440_000 })]);
    expect(c).toMatchObject({ result: 'unknown', missing: 'fees', difference: -20_000 });
    expect(c.unstated).toContain('paymentFee');
    expect(check(order(), [line({ gross: null, fees: { commission: 40_000 }, net: 440_000 })])).toMatchObject({ result: 'unknown', missing: 'fees' });
  });

  test('when the lines add up without them, nothing is missing', () => {
    expect(check(order(), [line({ fees: { commission: 60_000 } })]).result).toBe('match');
    // The platform counted fewer sales, whatever fees it leaves out.
    expect(check(order(), [line({ gross: 450_000, fees: { commission: 60_000 }, net: 390_000 })])).toMatchObject({ result: 'differs', part: 'sales', difference: -50_000 });
  });

  test('a deduction can never explain being paid too much', () => {
    expect(check(order(), [line({ fees: { commission: 60_000 }, net: 460_000 })]).result).toBe('differs');
  });
});

describe('cancelled and returned orders', () => {
  test('cancelled and never settled: nothing due, nothing paid', () => {
    expect(check(order({ status: 'cancelled' }), [])).toMatchObject({ result: 'match', expected: 0, difference: 0 });
  });

  test('cancelled but charged a fee: what the platform states adds up', () => {
    const fee = { ...NO_FEES, returnCost: 15_000 };
    expect(check(order({ status: 'cancelled', total: null }), [line({ gross: null, refund: null, fees: fee, net: -15_000 })])).toMatchObject({ result: 'match', expected: -15_000, paid: -15_000 });
    expect(check(order({ status: 'cancelled' }), [line({ refund: 500_000, fees: fee, net: -15_000 })]).result).toBe('match');
  });

  test('cancelled and charged without saying what for', () => {
    expect(check(order({ status: 'cancelled' }), [line({ gross: null, refund: null, fees: {}, net: -15_000 })])).toMatchObject({ result: 'unknown', missing: 'fees' });
    expect(check(order({ status: 'cancelled' }), [line({ gross: null, refund: null, fees: NO_FEES, net: -15_000 })])).toMatchObject({ result: 'differs', part: 'deductions' });
  });

  test('returned or cancelled, yet paid in full with no refund in the files', () => {
    for (const status of ['return_refund', 'cancelled'] as const) expect(check(order({ status }), [line({ refund: null })])).toMatchObject({ result: 'unknown', missing: 'refund' });
  });

  test('returned and never settled: how much was refunded is not known', () => {
    expect(check(order({ status: 'return_refund' }), [])).toMatchObject({ result: 'unknown', missing: 'refund' });
  });
});

describe('not settled yet', () => {
  test('waiting until the deadline, overdue after it', () => {
    expect(check(order(), [], { now: PLACED + 14 * DAY_MS })).toMatchObject({ result: 'waiting', paid: null });
    expect(check(order(), [], { now: PLACED + 14 * DAY_MS + 1 })).toMatchObject({ result: 'overdue', paid: null, sales: 500_000 });
  });

  test('counts from delivery when that date is known', () => {
    const o = order({ deliveredAt: PLACED + 5 * DAY_MS });
    expect(check(o, [], { now: PLACED + 16 * DAY_MS }).result).toBe('waiting');
    expect(check(o, [], { now: PLACED + 20 * DAY_MS }).result).toBe('overdue');
  });

  test('an order the buyer does not have yet is never overdue', () => {
    for (const status of ['unpaid', 'to_ship', 'shipping', 'cancel_requested'] as const) expect(check(order({ status }), []).result).toBe('waiting');
  });

  test('not overdue where the payout files do not reach', () => {
    expect(check(order(), [], { files: [] })).toMatchObject({ result: 'unknown', missing: 'payout_file' });
    expect(check(order(), [], { files: [{ from: PLACED - DAY_MS, to: PLACED + 9 * DAY_MS }] })).toMatchObject({ result: 'unknown', missing: 'newer_file' });
    // Two files with weeks between them: it may have been paid in between.
    expect(check(order(), [], { files: [{ from: PLACED - DAY_MS, to: PLACED + 2 * DAY_MS }, { from: PLACED + 12 * DAY_MS, to: NOW }] }).missing).toBe('newer_file');
  });

  test('closed, but not known how', () => {
    expect(check(order({ status: 'other' }), [])).toMatchObject({ result: 'unknown', missing: 'outcome' });
  });
});

test('an order ShopDesk does not have, or whose total it does not know, is no match', () => {
  expect(check({ status: null, total: null, createdAt: null, deliveredAt: null }, [line()])).toMatchObject({ result: 'unknown', missing: 'order', sales: 500_000, paid: 440_000 });
  expect(check(order({ total: null }), [line()])).toMatchObject({ result: 'unknown', missing: 'order_total', paid: 440_000 });
});
