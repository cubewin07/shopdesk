import { beforeEach, expect, test } from 'vitest';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { CashBook } from './cash-book';

let now: number;
let db: Database;
let cash: CashBook;
const page = () => cash.page('2026-01-01', '2028-01-01');
const payout = (ref: string, amount: number, at: string, importedAt = at) => {
  const shop = new ShopsRepo(db).list()[0]!.id;
  db.prepare('INSERT INTO payouts (id, shop_id, ref, paid_at, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(ref, shop, ref, at, amount, importedAt);
};

beforeEach(() => {
  now = Date.parse('2027-01-02T03:00:00.000Z');
  db = openDb(':memory:');
  new ShopsRepo(db).create({ platform: 'shopee', displayName: 'Bếp Thử' });
  cash = new CashBook(db, () => new Date(now));
});

test('an account opens with what is counted, and a later count writes the difference', () => {
  expect(page().balances).toEqual({ cash: null, bank: null });
  cash.count('cash', 1_000_000);
  now += 1000;
  cash.add({ account: 'cash', amount: -50_000, note: 'mua băng keo' });
  now += 1000;
  expect(cash.count('cash', 940_000, 'thiếu')).toBe(-10_000);
  expect(page()).toMatchObject({ balances: { cash: 940_000 }, in: 0, out: 60_000 });
  expect(page().entries.map((e) => e.kind)).toEqual(['count', 'other', 'opening']);
  expect(cash.count('bank', 0)).toBe(0);
  expect(cash.balance('bank')).toBe(0);
});

test('payouts count from when the bank account was opened', () => {
  payout('cu', 9_000_000, '2027-01-01T00:00:00.000Z');
  payout('moi', 2_000_000, '2027-01-03T00:00:00.000Z');
  expect(cash.balance('bank')).toBeNull();
  cash.count('bank', 5_000_000);
  expect(cash.balance('bank')).toBe(7_000_000);
  expect(page().entries[0]).toMatchObject({ id: null, kind: 'payout', ref: 'moi', amount: 2_000_000, removable: false });
  expect(page().in).toBe(2_000_000);
});

test('a payout file imported after a count of the bank adds nothing the count had seen', () => {
  cash.count('bank', 5_000_000);
  now = Date.parse('2027-01-06T03:00:00.000Z');
  // Two payouts have arrived by now. The owner reads 8 million off the bank's app, and imports the file later.
  cash.count('bank', 8_000_000);
  payout('dau', 1_000_000, '2027-01-03T00:00:00.000Z', '2027-01-06T04:00:00.000Z');
  payout('hai', 2_000_000, '2027-01-05T00:00:00.000Z', '2027-01-06T04:00:00.000Z');
  expect(cash.balance('bank')).toBe(8_000_000);
  payout('ba', 500_000, '2027-01-07T00:00:00.000Z', '2027-01-08T04:00:00.000Z');
  expect(cash.balance('bank')).toBe(8_500_000);
});

test('so too when that count agreed with the book, and a count of the cash says nothing about it', () => {
  cash.count('bank', 5_000_000);
  now = Date.parse('2027-01-04T03:00:00.000Z');
  cash.count('cash', 100_000);
  payout('dau', 1_000_000, '2027-01-03T00:00:00.000Z', '2027-01-04T04:00:00.000Z');
  expect(cash.balance('bank')).toBe(6_000_000);
  now = Date.parse('2027-01-06T03:00:00.000Z');
  expect(cash.count('bank', 6_000_000)).toBe(0);
  payout('hai', 2_000_000, '2027-01-05T00:00:00.000Z', '2027-01-06T04:00:00.000Z');
  expect(cash.balance('bank')).toBe(6_000_000);
});

test('a line from before the first count doesn’t keep the payouts out', () => {
  cash.write({ account: 'bank', amount: 400_000, kind: 'sale', ref: 'CH0001' });
  cash.count('bank', 1_000_000);
  payout('moi', 2_000_000, '2027-01-03T00:00:00.000Z');
  expect(cash.balance('bank')).toBe(3_000_000);
});

test('money moved between accounts is neither earned nor spent', () => {
  cash.count('cash', 500_000);
  cash.move('cash', 300_000);
  expect(page()).toMatchObject({ balances: { cash: 200_000, bank: 300_000 }, in: 0, out: 0 });
  expect(() => cash.move('cash', -1)).toThrow();
});

test('a mistake is taken back once, and both lines stay', () => {
  cash.add({ account: 'cash', amount: -50_000, note: 'nhầm' });
  const { id } = page().entries[0]!;
  cash.undo(id!);
  expect(cash.balance('cash')).toBe(0);
  expect(page()).toMatchObject({ out: 0, in: 0, entries: [{ undone: true, removable: false }, { undone: true, removable: false }] });
  expect(() => cash.undo(id!)).toThrow();
});

test('a document’s money is brought to what it should be', () => {
  cash.settle('sale', 'CH0001', { cash: 100_000, bank: 0 });
  cash.settle('sale', 'CH0001', { cash: 0, bank: 90_000 });
  cash.settle('sale', 'CH0001', { cash: 0, bank: 90_000 });
  expect([cash.balance('cash'), cash.balance('bank'), page().entries.length]).toEqual([0, 90_000, 3]);
});
