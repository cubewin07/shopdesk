import { beforeEach, expect, test } from 'vitest';
import { ProductsStore } from '../orders/products-store';
import { costItems, type CostItem } from './cost-items';
import { financeFixture } from './test-helpers';

const PAN = 'Chảo vân đá';
const POT = 'Nồi inox';
let f: ReturnType<typeof financeFixture>;
let a: string;
const list = (days = 90) => costItems(f.db, f.finance, days, f.now().getTime());
const brief = (i: CostItem) => [i.name, i.variant, i.sold, i.heldOrders, i.heldSales, i.costs];
const stock = (shopId: string, name: string, variants: { name: string; sku?: string; stock: number }[]) =>
  new ProductsStore(f.db, f.now).upsert(shopId, { platformProductId: `${shopId}-${name}`, name, variants: variants.map((v) => ({ price: 1, ...v })) });

beforeEach(() => {
  f = financeFixture();
  a = f.shop('shopee', 'A');
});

test('sold without a cost first, by the sales they hold back; then the rest', () => {
  f.prices.add([{ name: 'Quánh', cost: 50_000, appliesFrom: '2026-01-01' }], 'manual');
  f.order(a, '2026-12-10', 100_000, [{ name: 'Quánh' }]);
  f.order(a, '2026-12-10', 200_000, [{ name: PAN, variant: '24cm' }]);
  // One order can be held back by two products; it is still one order.
  f.order(a, '2026-12-11', 700_000, [{ name: PAN, variant: '24cm', quantity: 2, price: 100_000 }, { name: POT, price: 500_000 }]);
  f.order(a, '2026-12-11', 900_000, [{ name: POT }], { status: 'cancelled' });
  stock(a, 'Ấm', [{ name: 'Mặc định', stock: 4 }]);
  const r = list();
  expect(r.items.map(brief)).toEqual([
    [PAN, '24cm', 3, 2, 900_000, []],
    [POT, '', 1, 1, 700_000, []],
    ['Ấm', '', 0, 0, 0, []],
    ['Quánh', '', 1, 0, 0, [50_000]],
  ]);
  expect(r).toMatchObject({ heldOrders: 2, heldSales: 900_000, unnamedOrders: 0 });
});

test('one product under every way it is written, in every shop', () => {
  const b = f.shop('tiktok', 'B');
  stock(a, PAN, [{ name: '24cm', sku: 'CVD24', stock: 4 }]);
  stock(b, PAN, [{ name: '24cm', sku: '600012', stock: 3 }]);
  f.order(a, '2026-12-10', 200_000, [{ name: `${PAN} (24cm)` }]);
  f.order(b, '2026-12-10', 200_000, [{ name: 'CHẢO VÂN ĐÁ', variant: '24cm' }]);
  const { items } = list();
  expect(items).toHaveLength(1);
  // Two codes: a price for it must not hang on one of them.
  expect(items[0]).toMatchObject({ name: PAN, variant: '24cm', sku: null, sold: 2, stock: 7, shopIds: [a, b] });
});

test('two codes under one name in one shop are two things to price', () => {
  stock(a, PAN, [{ name: PAN, sku: 'A24', stock: 1 }]);
  new ProductsStore(f.db, f.now).upsert(a, { platformProductId: 'other', name: PAN, variants: [{ name: PAN, sku: 'A28', price: 1, stock: 2 }] });
  expect(list().items.map((i) => i.sku).toSorted()).toEqual(['A24', 'A28']);
});

test('a price typed for an item makes its cost known, for the orders it held back too', () => {
  f.order(a, '2026-12-10', 200_000, [{ name: PAN, variant: '24cm', sku: 'CVD24' }]);
  const [item] = list().items;
  f.prices.add([{ name: item!.name, variant: item!.variant, sku: item!.sku ?? undefined, cost: 80_000, appliesFrom: '2000-01-01' }], 'manual');
  expect(list().items[0]).toMatchObject({ heldOrders: 0, costs: [80_000], prices: [{ cost: 80_000, appliesFrom: '2000-01-01' }] });
  expect(list().heldOrders).toBe(0);
});

test('a price that starts later still leaves the orders before it held back', () => {
  f.order(a, '2026-12-10', 200_000, [{ name: PAN }]);
  f.prices.add([{ name: PAN, cost: 80_000, appliesFrom: '2026-12-15' }], 'manual');
  expect(list().items[0]).toMatchObject({ heldOrders: 1, costs: [80_000] });
});

test('two prices that both fit are said, not chosen from', () => {
  f.prices.add([{ name: PAN, variant: '24cm', cost: 80_000, appliesFrom: '2026-01-01' }, { name: PAN, variant: '28cm', cost: 95_000, appliesFrom: '2026-01-01' }], 'manual');
  f.order(a, '2026-12-10', 200_000, [{ name: PAN }]);
  const item = list().items.find((i) => i.variant === '')!;
  expect(item).toMatchObject({ costs: [], several: true, heldOrders: 1 });
});

test('a price of one shop shows beside the others’', () => {
  const b = f.shop('tiktok', 'B');
  for (const s of [a, b]) f.order(s, '2026-12-10', 200_000, [{ name: PAN }]);
  f.prices.add([{ name: PAN, cost: 80_000, appliesFrom: '2026-01-01' }, { name: PAN, shopId: b, cost: 76_000, appliesFrom: '2026-01-01' }], 'manual');
  expect(list().items[0]!.costs.toSorted()).toEqual([76_000, 80_000]);
});

test('variants of a product share its key, so one price can be given to several', () => {
  stock(a, PAN, [{ name: '24cm', stock: 1 }, { name: '28cm', stock: 1 }]);
  f.order(a, '2026-12-10', 200_000, [{ name: `${PAN} (30cm)` }]);
  expect(new Set(list().items.map((i) => i.product)).size).toBe(1);
});

test('orders whose goods the platform doesn’t name can’t be fixed with a price', () => {
  f.order(a, '2026-12-10', 200_000, []);
  f.order(a, '2026-12-10', 200_000, [{ name: PAN, price: 100_000 }, { name: '+1 món khác', unnamed: true }]);
  expect(list()).toMatchObject({ unnamedOrders: 2, heldOrders: 2 });
  expect(list().items).toHaveLength(1);
});

test('only the days asked for', () => {
  f.order(a, '2026-06-10', 200_000, [{ name: PAN }]);
  expect(list(90).items).toHaveLength(0);
  expect(list(365).items).toHaveLength(1);
});
