import { beforeEach, describe, expect, test } from 'vitest';
import { CostPricesStore } from '../finance/cost-prices-store';
import { ProductsStore } from '../orders/products-store';
import { importFixture } from './test-helpers';

const P = { kind: 'products' } as const;
const HEAD = 'Mã Sản phẩm;Tên Sản phẩm;Tên phân loại;SKU;Giá;Số lượng;Giá vốn\n';
let f: ReturnType<typeof importFixture>;
beforeEach(() => void (f = importFixture()));
const costs = () => f.db.prepare('SELECT shop_id, sku, name, variant, cost, applies_from, source FROM cost_prices ORDER BY name, applies_from').raw().all();

test('one row per variant becomes one product with its prices, stock and costs', () => {
  const csv = `${HEAD}101;Chảo vân đá;24cm;CVD-24;199.000;12;95.000\n101;;28cm;CVD-28;249.000;0;\n102;Nồi inox;;;289.000;3;150.000\n`;
  const p = f.run(csv, { ...P, appliesFrom: '2026-12-01' }, '2026-12-20T00:00:00Z');
  expect(p).toMatchObject({ counts: { added: 2, known: 0, updated: 0, skipped: 0 }, costPrices: 2 });
  expect(new ProductsStore(f.db).get(f.shop.id, '101')).toEqual({
    shopId: f.shop.id, platformProductId: '101', name: 'Chảo vân đá', updatedAt: '2026-12-20T00:00:00.000Z',
    variants: [{ name: '24cm', sku: 'CVD-24', price: 199000, stock: 12 }, { name: '28cm', sku: 'CVD-28', price: 249000, stock: 0 }],
  });
  expect(costs()).toEqual([[null, 'CVD-24', 'Chảo vân đá', '24cm', 95000, '2026-12-01', 'file'], [f.shop.id, null, 'Nồi inox', '', 150000, '2026-12-01', 'file']]);
  expect(f.run(csv, { ...P, appliesFrom: '2026-12-10' }, '2026-12-20T00:00:00Z')).toMatchObject({ counts: { added: 0, known: 2, updated: 0 }, costPrices: 0 });
});

test('a missing price or stock is never 0: the whole product is left out', () => {
  const p = f.run(`${HEAD}101;Chảo;24cm;A;199.000;12;\n101;Chảo;28cm;B;;5;\n102;Nồi;;C;289.000;;\n103;Muỗng;;D;9.000;7;\n`, P);
  expect(p.skipped.map((s) => [s.line, s.reason])).toEqual([[2, 'other_line_bad'], [3, 'no_price_or_stock'], [4, 'no_price_or_stock']]);
  expect(f.db.prepare('SELECT platform_product_id FROM products').pluck().all()).toEqual(['103']);
});

test('what the shop’s connection read later stays; a product that isn’t in the file is not removed', () => {
  const store = new ProductsStore(f.db, () => new Date('2026-12-28T00:00:00Z'));
  store.upsert(f.shop.id, { platformProductId: '101', name: 'Chảo', variants: [{ name: '', price: 210000, stock: 1 }] });
  store.upsert(f.shop.id, { platformProductId: '999', name: 'Vung', variants: [] });
  expect(f.run(`${HEAD}101;Chảo;;A;199.000;12;\n`, P, '2026-12-20T00:00:00Z').counts).toEqual({ added: 0, known: 1, updated: 0, skipped: 0 });
  expect(store.get(f.shop.id, '101')!.variants[0]!.price).toBe(210000);
  expect(store.get(f.shop.id, '999')).not.toBeNull();
});

test('a list of cost prices only: by SKU, each with its own day; a price typed in later wins', () => {
  const csv = 'Mã SKU;Tên hàng;Giá vốn;Áp dụng từ\nCVD-24;Chảo vân đá;95.000;01/12/2026\nNOI;Nồi inox;150.000;\nX;Vung;abc;\n;;5.000;\n';
  new CostPricesStore(f.db, () => new Date('2026-12-28T00:00:00Z')).add([{ sku: 'NOI', name: 'Nồi inox', cost: 155000, appliesFrom: '2026-12-29' }], 'manual');
  const p = f.run(csv, P, '2026-12-20T00:00:00Z');
  expect(p.counts).toEqual({ added: 1, known: 1, updated: 0, skipped: 2 });
  expect(p.skipped.map((s) => [s.line, s.reason])).toEqual([[4, 'bad_amount'], [5, 'no_name']]);
  expect(costs()).toEqual([[null, 'CVD-24', 'Chảo vân đá', '', 95000, '2026-12-01', 'file'], [null, 'NOI', 'Nồi inox', '', 155000, '2026-12-29', 'manual']]);
  expect(f.db.prepare('SELECT COUNT(*) FROM products').pluck().get()).toBe(0);
});

test('a new cost price starts a new row and leaves older orders alone', () => {
  const csv = (cost: string) => `Mã SKU;Tên hàng;Giá vốn\nCVD-24;Chảo;${cost}\n`;
  f.run(csv('95.000'), { ...P, appliesFrom: '2026-12-01' });
  expect(f.run(csv('99.000'), { ...P, appliesFrom: '2026-12-15' }).counts).toEqual({ added: 0, known: 1, updated: 1, skipped: 0 });
  expect(costs().map((c) => (c as unknown[]).slice(4, 6))).toEqual([[95000, '2026-12-01'], [99000, '2026-12-15']]);
});

test('an older file never takes over a cost price typed in later, whichever day that one is from', () => {
  const csv = 'Mã SKU;Tên hàng;Giá vốn\nCVD-24;Chảo;100.000\n';
  f.run(csv, { ...P, appliesFrom: '2026-12-01' }, '2026-12-01T00:00:00Z');
  new CostPricesStore(f.db, () => new Date('2026-12-20T00:00:00Z')).add([{ sku: 'CVD-24', name: 'Chảo', cost: 120000, appliesFrom: '2026-12-20' }], 'manual');
  const prices = () => costs().map((c) => (c as unknown[]).slice(4, 6));
  expect(f.run(csv, P, '2026-12-01T00:00:00Z').counts).toEqual({ added: 0, known: 1, updated: 0, skipped: 0 });
  expect(prices()).toEqual([[100000, '2026-12-01'], [120000, '2026-12-20']]);
  // A newer file does, and so does a day the owner chose.
  f.run(csv, { ...P, appliesFrom: '2026-12-25' }, '2026-12-01T00:00:00Z');
  expect(prices().at(-1)).toEqual([100000, '2026-12-25']);
  f.run(csv.replace('100.000', '130.000'), P, '2026-12-28T00:00:00Z');
  expect(prices().at(-1)).toEqual([130000, '2026-12-29']);
});

test('a price put right after the file was made is newer than the file, whenever it was first entered', () => {
  const csv = 'Mã SKU;Tên hàng;Giá vốn;Áp dụng từ\nCVD-24;Chảo;100.000;01/12/2026\nNOI;Nồi;150.000;01/12/2026\n';
  const at = (when: string) => new CostPricesStore(f.db, () => new Date(when));
  at('2026-12-05T00:00:00Z').add([{ sku: 'CVD-24', name: 'Chảo', cost: 100000, appliesFrom: '2026-12-01' }, { sku: 'NOI', name: 'Nồi', cost: 150000, appliesFrom: '2026-12-01' }], 'file');
  const store = at('2026-12-28T00:00:00Z');
  store.correct(store.all().find((c) => c.sku === 'CVD-24')!.id, 120000);
  store.add([{ sku: 'NOI', name: 'Nồi', cost: 155000, appliesFrom: '2026-12-01' }], 'manual');
  expect(f.run(csv, P, '2026-12-20T00:00:00Z').counts).toMatchObject({ added: 0, updated: 0 });
  expect(store.all().map((c) => c.cost).toSorted()).toEqual([120000, 155000]);
});

describe('products the shop no longer sells', () => {
  const store = (at: string) => new ProductsStore(f.db, () => new Date(at));
  const OLD = `${HEAD}101;Chảo;24cm;A;199.000;12;\n555;Nồi cũ;Đỏ;B;99.000;3;40.000\n555;Nồi cũ;Xanh;C;99.000;3;\n`;
  const ids = () => f.db.prepare('SELECT platform_product_id FROM products ORDER BY 1').pluck().all();

  test('don’t come back with a file older than the last read of the shop', () => {
    store('2026-12-28T00:00:00Z').replaceAll(f.shop.id, [{ platformProductId: '101', name: 'Chảo', variants: [{ name: '24cm', price: 210000, stock: 1 }] }]);
    const p = f.run(OLD, P, '2026-12-20T00:00:00Z');
    expect(p.counts).toEqual({ added: 0, known: 1, updated: 0, skipped: 2 });
    expect(p.skipped).toEqual([{ line: 3, reason: 'not_sold_now', value: 'Nồi cũ' }, { line: 4, reason: 'not_sold_now', value: 'Nồi cũ' }]);
    expect(ids()).toEqual(['101']);
    // What they cost still counts for the orders they were in.
    expect(p.costPrices).toBe(1);
    // Also when there is nothing else in the file.
    expect(f.preview(`${HEAD}556;Vung cũ;;D;99.000;3;40.000\n`, P, '2026-12-20T00:00:00Z')).toMatchObject({ counts: { added: 1, skipped: 1 }, samples: [{ title: 'Vung cũ', amount: 40000 }] });
    f.run(OLD, P, '2026-12-28T12:00:00Z');
    expect(ids()).toEqual(['101', '555']);
  });

  test('can’t be told for a shop only files are read for: every file adds to it', () => {
    f.run(`${HEAD}101;Chảo;24cm;A;199.000;12;\n`, P, '2026-12-27T00:00:00Z');
    expect(f.run(OLD, P, '2026-12-20T00:00:00Z').counts).toMatchObject({ added: 1, skipped: 0 });
    expect(ids()).toEqual(['101', '555']);
  });
});

test('an older file never takes over the cost price of a newer one, with a day or without', () => {
  const csv = (cost: string) => `Mã SKU;Tên hàng;Giá vốn\nCVD-24;Chảo;${cost}\n`;
  for (const o of [P, { ...P, appliesFrom: '2026-12-01' }]) {
    f = importFixture();
    f.run(csv('120.000'), o, '2026-12-20T00:00:00Z');
    expect(f.run(csv('100.000'), o, '2026-11-20T00:00:00Z').counts).toMatchObject({ added: 0, known: 1, updated: 0 });
    expect(costs().map((c) => (c as unknown[])[4])).toEqual([120000]);
    expect(f.run(csv('130.000'), o, '2026-12-25T00:00:00Z').counts).toMatchObject({ known: 1, updated: 1 });
    expect(costs().map((c) => (c as unknown[])[4])).toEqual([130000]);
  }
});
