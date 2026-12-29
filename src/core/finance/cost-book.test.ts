import { expect, test } from 'vitest';
import type { OrderItem } from '../../connectors/types';
import { CostBook, type CostRow } from './cost-book';

const PAN = 'Chảo vân đá';
let n = 0;
const row = (over: Partial<CostRow>): CostRow => ({ id: `c${++n}`, shopId: null, sku: null, name: PAN, variant: '', cost: 90_000, appliesFrom: '2026-01-01', ...over });
const line = (over: Partial<OrderItem> = {}): OrderItem => ({ name: PAN, quantity: 1, price: 200_000, ...over });
const cost = (rows: CostRow[], item: OrderItem, day = '2026-12-10', shop = 'A', products: { name: string; variants: string[] }[] = []) => new CostBook(rows, products).costOf(shop, item, day);

test('the price of the day of the order, not today’s', () => {
  const rows = [row({ cost: 90_000 }), row({ cost: 99_000, appliesFrom: '2026-12-15' })];
  expect(cost(rows, line(), '2026-12-14')).toEqual({ cost: 90_000 });
  expect(cost(rows, line(), '2026-12-15')).toEqual({ cost: 99_000 });
  expect(cost(rows, line(), '2025-12-31')).toEqual({ cost: null, why: 'none' });
});

test('by SKU first, in every shop that sells it, whatever each calls it', () => {
  const rows = [row({ sku: 'CVD28', name: 'Chảo 28', cost: 95_000 }), row({ cost: 80_000 })];
  expect(cost(rows, line({ sku: ' cvd28 ' }), '2026-12-10', 'B')).toEqual({ cost: 95_000 });
});

test('a SKU with a newer price takes it, even when it was typed under another shop’s name for it', () => {
  const rows = [row({ sku: 'CVD28', cost: 95_000 }), row({ sku: 'CVD28', name: 'Chảo chống dính 28', cost: 105_000, appliesFrom: '2026-12-01' })];
  expect(cost(rows, line({ sku: 'CVD28' }))).toEqual({ cost: 105_000 });
});

test('one SKU used for two different products: the name decides, and without it the cost is unknown', () => {
  const rows = [row({ sku: '28', cost: 95_000 }), row({ sku: '28', name: 'Nồi inox', cost: 140_000 }), row({ sku: '28', name: 'Nồi inox', cost: 150_000, appliesFrom: '2026-12-01' })];
  expect(cost(rows, line({ sku: '28' }))).toEqual({ cost: 95_000 });
  expect(cost(rows, line({ sku: '28', name: 'Nồi inox' }))).toEqual({ cost: 150_000 });
  expect(cost(rows, line({ sku: '28', name: 'Quánh' }))).toEqual({ cost: null, why: 'several' });
});

test('a price of one shop wins there and means nothing elsewhere', () => {
  const rows = [row({ variant: '24cm', cost: 80_000 }), row({ variant: '24cm', cost: 76_000, shopId: 'A' })];
  expect(cost(rows, line({ variant: '24cm' }))).toEqual({ cost: 76_000 });
  expect(cost(rows, line({ variant: '24cm' }), '2026-12-10', 'B')).toEqual({ cost: 80_000 });
  expect(cost(rows.slice(1), line({ variant: '24cm' }), '2026-12-10', 'B')).toEqual({ cost: null, why: 'none' });
});

test('a variant written into the name is the same variant', () => {
  const apart = [row({ variant: '24cm', cost: 80_000 }), row({ variant: '28cm', cost: 95_000 })];
  expect(cost(apart, line({ name: 'CHẢO VÂN ĐÁ (24cm)' }))).toEqual({ cost: 80_000 });
  expect(cost([row({ name: `${PAN} (28cm)`, cost: 95_000 })], line({ variant: '28cm' }))).toEqual({ cost: 95_000 });
});

test('one variant’s price is never another’s', () => {
  const rows = [row({ variant: '24cm', cost: 80_000 })];
  expect(cost(rows, line({ variant: '28cm' }))).toEqual({ cost: null, why: 'none' });
  expect(cost(rows, line({ name: `${PAN} (28cm)` }))).toEqual({ cost: null, why: 'none' });
});

test('a price for the product as a whole holds for its variants while it is the only one', () => {
  const whole = row({ cost: 90_000 });
  expect(cost([whole], line({ variant: '28cm' }))).toEqual({ cost: 90_000 });
  expect(cost([whole], line({ name: `${PAN} (28cm)` }))).toEqual({ cost: 90_000 });
  const rows = [whole, row({ variant: '24cm', cost: 80_000 })];
  expect(cost(rows, line({ variant: '24cm' }))).toEqual({ cost: 80_000 });
  expect(cost(rows, line({ variant: '28cm' }))).toEqual({ cost: null, why: 'several' });
});

test('a line that does not say which variant: known only when every variant costs the same', () => {
  const same = [row({ variant: '24cm' }), row({ variant: '28cm' })];
  const products = [{ name: PAN, variants: ['24cm', '28cm'] }];
  expect(cost(same, line(), '2026-12-10', 'A', products)).toEqual({ cost: 90_000 });
  expect(cost([same[0]!, row({ variant: '28cm', cost: 95_000 })], line(), '2026-12-10', 'A', products)).toEqual({ cost: null, why: 'several' });
  // 28cm has no price yet, and the line may be one.
  expect(cost(same.slice(0, 1), line(), '2026-12-10', 'A', products)).toEqual({ cost: null, why: 'none' });
});

test('the same name under another SKU may be another variant, so it is not used', () => {
  expect(cost([row({ sku: 'A24' })], line({ sku: 'A28' }))).toEqual({ cost: null, why: 'none' });
  // Both say which variant it is: the same goods under two shops' codes.
  expect(cost([row({ sku: 'A24', variant: '24cm' })], line({ sku: 'T24', variant: '24cm' }))).toEqual({ cost: 90_000 });
});

test('two SKUs with one name and two prices: a line without a SKU has no known cost', () => {
  const rows = [row({ sku: 'A24', cost: 80_000 }), row({ sku: 'A28', cost: 95_000, appliesFrom: '2026-12-01' })];
  expect(cost(rows, line())).toEqual({ cost: null, why: 'several' });
  // Until the owner gives such lines a price of their own.
  expect(cost([...rows, row({ cost: 88_000 })], line())).toEqual({ cost: 88_000 });
});

test('the default variant is no variant', () => {
  expect(cost([row({ variant: 'Mặc định' })], line())).toEqual({ cost: 90_000 });
  expect(cost([row({})], line({ variant: 'Mặc định' }))).toEqual({ cost: 90_000 });
  expect(cost([row({ variant: PAN })], line())).toEqual({ cost: 90_000 });
});

test('brackets that belong to a product’s own name are not a variant', () => {
  const products = [
    { name: 'Nồi inox', variants: [] },
    { name: 'Nồi inox (có vung)', variants: [] },
  ];
  expect(cost([row({ name: 'Nồi inox' })], line({ name: 'Nồi inox (có vung)' }), '2026-12-10', 'A', products)).toEqual({ cost: null, why: 'none' });
});

test('"+2 món khác" is not a product', () => {
  expect(cost([row({ name: '+2 món khác' })], line({ name: '+2 món khác', unnamed: true }))).toEqual({ cost: null, why: 'none' });
});

test('a cost of 0 is known', () => {
  expect(cost([row({ cost: 0 })], line())).toEqual({ cost: 0 });
});
