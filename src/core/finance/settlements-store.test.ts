import { beforeEach, expect, test } from 'vitest';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { SettlementsStore } from './settlements-store';
import type { SettlementInput } from './types';

let db: Database;
let store: SettlementsStore;
let a: string;
let b: string;
const line = (over: Partial<SettlementInput> = {}): SettlementInput => ({ platformOrderId: 'o1', payoutRef: 'P1', settledAt: '2026-12-10T00:00:00.000Z', gross: 500_000, commission: 40_000, paymentFee: 20_000, net: 440_000, naturalKey: 'k1', ...over });

beforeEach(() => {
  db = openDb(':memory:');
  const repo = new ShopsRepo(db);
  a = repo.create({ platform: 'shopee', displayName: 'A' }).id;
  b = repo.create({ platform: 'tiktok', displayName: 'B' }).id;
  store = new SettlementsStore(db);
});

test('the same line read twice counts once', () => {
  expect(store.add(a, [line()])).toEqual({ added: 1, known: 0 });
  expect(store.add(a, [line(), line({ platformOrderId: 'o2', naturalKey: 'k2' })])).toEqual({ added: 1, known: 1 });
  expect(store.feesByOrder(a).get('o1')).toEqual({ parts: { commission: 40_000, paymentFee: 20_000 }, total: 60_000, net: 440_000, gross: 500_000, refund: 0 });
});

test('a refund later adds to the same order', () => {
  store.add(a, [line(), line({ naturalKey: 'k2', settledAt: '2026-12-20T00:00:00.000Z', gross: undefined, refund: 500_000, commission: -40_000, paymentFee: undefined, returnCost: 30_000, net: -490_000 })]);
  expect(store.feesByOrder(a).get('o1')).toEqual({ parts: { commission: 0, paymentFee: 20_000, returnCost: 30_000 }, total: 50_000, net: -50_000, gross: 500_000, refund: 500_000 });
});

test('a deduction the file does not mention stays unknown, not 0', () => {
  store.add(a, [line({ commission: undefined })]);
  expect(store.feesByOrder(a).get('o1')!.parts).toEqual({ paymentFee: 20_000 });
});

test('each shop has its own', () => {
  store.add(a, [line()]);
  expect(store.add(b, [line()])).toEqual({ added: 1, known: 0 });
  expect(store.feesByOrder(b).size).toBe(1);
});

test('an adjustment without an order is kept, and belongs to no order', () => {
  store.add(a, [line({ platformOrderId: undefined, naturalKey: 'adj', net: -15_000 })]);
  expect(store.feesByOrder(a).size).toBe(0);
  expect(db.prepare('SELECT COUNT(*) AS n FROM settlements').get()).toEqual({ n: 1 });
});

test('a payout is kept once, and a newer file corrects its amount', () => {
  expect(store.addPayouts(a, [{ ref: 'P1', paidAt: '2026-12-11T00:00:00.000Z', amount: 440_000 }])).toEqual({ added: 1, known: 0 });
  expect(store.addPayouts(a, [{ ref: 'P1', paidAt: '2026-12-11T00:00:00.000Z', amount: 450_000 }])).toEqual({ added: 0, known: 1 });
  expect(db.prepare('SELECT ref, amount FROM payouts').all()).toEqual([{ ref: 'P1', amount: 450_000 }]);
});
