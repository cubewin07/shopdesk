import { beforeEach, expect, test } from 'vitest';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { BankStore } from './bank-store';
import { CostPricesStore } from './cost-prices-store';
import { CostsStore } from './costs-store';

let db: Database;
let shop: string;
beforeEach(() => {
  db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'A' }).id;
});

test('a cost from a file counts once; the same cost typed twice is two costs', () => {
  const costs = new CostsStore(db);
  const ads = { kind: 'ads', amount: 200_000, spread: 'day', onDay: '2026-12-10', shopId: shop } as const;
  expect(costs.addFromFile([{ ...ads, naturalKey: 'ads|2026-12-10' }])).toEqual({ added: 1, known: 0 });
  expect(costs.addFromFile([{ ...ads, naturalKey: 'ads|2026-12-10' }])).toEqual({ added: 0, known: 1 });
  expect(costs.add(ads)).not.toBe(costs.add(ads));
  expect(db.prepare('SELECT source, COUNT(*) AS n FROM costs GROUP BY source ORDER BY source').all()).toEqual([
    { source: 'file', n: 1 },
    { source: 'manual', n: 2 },
  ]);
});

test('a cost price is one per product and day; saying it again corrects it', () => {
  const prices = new CostPricesStore(db);
  const pan = { name: 'Chảo vân đá', variant: '28cm', cost: 95_000, appliesFrom: '2026-12-01' };
  expect(prices.add([pan], 'manual')).toEqual({ added: 1, known: 0 });
  expect(prices.add([{ ...pan, name: 'CHẢO  VÂN ĐÁ', cost: 99_000 }], 'file')).toEqual({ added: 0, known: 1 });
  expect(prices.add([{ ...pan, cost: 105_000, appliesFrom: '2026-12-15' }], 'manual')).toEqual({ added: 1, known: 0 });
  expect(db.prepare('SELECT cost, applies_from FROM cost_prices ORDER BY applies_from').all()).toEqual([
    { cost: 99_000, applies_from: '2026-12-01' },
    { cost: 105_000, applies_from: '2026-12-15' },
  ]);
});

test('a bank line counts once', () => {
  const bank = new BankStore(db);
  const entry = { bookedAt: '2026-12-11T02:00:00.000Z', amount: 440_000, description: 'SHOPEE CK', naturalKey: 'b1' };
  expect(bank.add([entry, entry])).toEqual({ added: 1, known: 1 });
});

test('a cost can be corrected and removed; reading its file again keeps the correction', () => {
  const costs = new CostsStore(db);
  const rent = { kind: 'rent', amount: 7_000_000, spread: 'month', onDay: '2026-12-01', naturalKey: 'r12' } as const;
  costs.addFromFile([rent]);
  const [row] = costs.touching('2026-12-20', '2026-12-26');
  expect(row).toMatchObject({ kind: 'rent', amount: 7_000_000, shopId: null, platform: null, note: '', source: 'file' });
  costs.change(row!.id, { ...rent, amount: 6_500_000, note: 'Kho' });
  costs.addFromFile([rent]);
  expect(costs.touching('2026-12-31', '2027-01-06')).toEqual([{ ...row, amount: 6_500_000, note: 'Kho' }]);
  expect(costs.touching('2027-01-01', '2027-01-06')).toEqual([]);
  costs.remove(row!.id);
  expect(costs.get(row!.id)).toBeNull();
});

test('a daily cost touches only its own day', () => {
  const costs = new CostsStore(db);
  costs.add({ kind: 'ads', amount: 1, spread: 'day', onDay: '2026-12-10' });
  expect(costs.touching('2026-12-10', '2026-12-10')).toHaveLength(1);
  expect(costs.touching('2026-12-11', '2026-12-31')).toHaveLength(0);
});

test('a cost price can be found, corrected and removed', () => {
  const prices = new CostPricesStore(db);
  const pan = { name: 'Chảo vân đá', variant: '28cm', sku: 'CVD28', cost: 9_500, appliesFrom: '2026-12-01' };
  prices.add([pan], 'manual');
  const row = prices.same({ ...pan, name: 'chảo vân đá', cost: 1 })!;
  expect(prices.same({ ...pan, appliesFrom: '2026-12-02' })).toBeNull();
  prices.correct(row.id, 95_000);
  expect(prices.all()).toEqual([{ id: row.id, shopId: null, sku: 'CVD28', name: 'Chảo vân đá', variant: '28cm', cost: 95_000, appliesFrom: '2026-12-01' }]);
  prices.remove(row.id);
  expect(prices.get(row.id)).toBeNull();
});
