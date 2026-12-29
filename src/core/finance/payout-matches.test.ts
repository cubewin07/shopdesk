import { beforeEach, expect, test } from 'vitest';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { BankStore } from './bank-store';
import { SettlementsStore } from './settlements-store';

let db: Database;
let store: SettlementsStore;
let bank: BankStore;
let shop: string;
const AT = '2026-12-10T03:00:00.000Z';
const idOf = (ref: string) => store.payouts().find((p) => p.ref === ref)!.id;
const entryOf = (description: string) => bank.moneyIn().find((e) => e.description === description)!.id;
const matches = () => Object.fromEntries(store.payouts().map((p) => [p.ref, p.matchedBy]));

beforeEach(() => {
  db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'A' }).id;
  store = new SettlementsStore(db);
  bank = new BankStore(db);
  store.addPayouts(shop, ['P1', 'P2'].map((ref) => ({ ref, paidAt: AT, amount: 440_000 })));
  bank.add([
    { bookedAt: AT, amount: 440_000, description: 'CK 1', naturalKey: 'b1' },
    { bookedAt: AT, amount: 440_000, description: 'CK 2', naturalKey: 'b2' },
    { bookedAt: AT, amount: -90_000, description: 'TIEN DIEN', naturalKey: 'b3' },
  ]);
});

test('money in leaves out what was paid', () => {
  expect(bank.moneyIn().map((e) => e.description).toSorted()).toEqual(['CK 1', 'CK 2']);
});

test('a bank entry belongs to one payout at most, and a payout to one entry', () => {
  expect(store.matchByHand(idOf('P1'), entryOf('CK 1'))).toBeNull();
  expect(store.matchByHand(idOf('P2'), entryOf('CK 1'))).toBe('entry_taken');
  expect(store.matchByHand(idOf('P1'), entryOf('CK 2'))).toBe('already_matched');
  expect(store.matchByHand('nope', entryOf('CK 2'))).toBe('unknown_payout');
  const out = (db.prepare('SELECT id FROM bank_entries WHERE amount < 0').get() as { id: string }).id;
  expect(store.matchByHand(idOf('P2'), out)).toBe('unknown_entry');
  expect(matches()).toEqual({ P1: 'manual', P2: null });
});

test('automatic matches never replace one made by hand', () => {
  store.matchByHand(idOf('P1'), entryOf('CK 1'));
  store.setAutoMatches(new Map([[idOf('P1'), entryOf('CK 2')]]));
  expect(store.payouts().find((p) => p.ref === 'P1')).toMatchObject({ bankEntryId: entryOf('CK 1'), matchedBy: 'manual' });
});

test('automatic matches that no longer hold are taken back, and entries can change places', () => {
  store.setAutoMatches(new Map([[idOf('P1'), entryOf('CK 1')], [idOf('P2'), entryOf('CK 2')]]));
  store.setAutoMatches(new Map([[idOf('P1'), entryOf('CK 2')], [idOf('P2'), entryOf('CK 1')]]));
  expect(store.payouts().find((p) => p.ref === 'P2')!.bankEntryId).toBe(entryOf('CK 1'));
  store.setAutoMatches(new Map());
  expect(matches()).toEqual({ P1: null, P2: null });
});

test('undoing remembers the pair until the owner picks it again', () => {
  expect(store.undoMatch(idOf('P1'))).toBeNull();
  store.setAutoMatches(new Map([[idOf('P1'), entryOf('CK 1')]]));
  expect(store.undoMatch(idOf('P1'))).toBe(entryOf('CK 1'));
  expect(store.payouts().find((p) => p.ref === 'P1')).toMatchObject({ bankEntryId: null, matchedBy: null, refused: [entryOf('CK 1')] });
  store.matchByHand(idOf('P1'), entryOf('CK 1'));
  expect(store.payouts().find((p) => p.ref === 'P1')).toMatchObject({ matchedBy: 'manual', refused: [] });
});

test('lines are read back as stored, what the file left out still missing', () => {
  store.add(shop, [
    { platformOrderId: 'o1', payoutRef: 'P1', settledAt: AT, gross: 500_000, commission: 60_000, net: 440_000, naturalKey: 'k1' },
    { payoutRef: 'P1', settledAt: AT, net: -15_000, naturalKey: 'k2' },
  ]);
  expect(store.lines({ shopId: shop, platformOrderId: 'o1' })).toEqual([{ shopId: shop, platformOrderId: 'o1', payoutRef: 'P1', settledAt: AT, gross: 500_000, refund: null, fees: { commission: 60_000 }, net: 440_000 }]);
  expect(store.lines({ shopId: shop, payoutRef: 'P1' })).toHaveLength(2);
  expect(store.lines({ shopId: shop, payoutRef: 'P9' })).toEqual([]);
});
