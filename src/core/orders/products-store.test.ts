import { beforeEach, expect, test } from 'vitest';
import { openDb } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { ProductsStore } from './products-store';

let repo: ShopsRepo;
let store: ProductsStore;
let a: string;
let b: string;

beforeEach(() => {
  const db = openDb(':memory:');
  repo = new ShopsRepo(db);
  a = repo.create({ platform: 'fake', displayName: 'A' }).id;
  b = repo.create({ platform: 'fake', displayName: 'B' }).id;
  store = new ProductsStore(db, () => new Date('2026-12-05T10:00:00Z'));
  store.upsert(a, { platformProductId: 'p1', name: 'ÁO THUN BASIC', variants: [{ name: 'M', price: 129000, stock: 12 }] });
  store.upsert(a, { platformProductId: 'p2', name: 'QUẦN JEAN ỐNG SUÔNG', variants: [{ name: '29', price: 289000, stock: 5 }] });
  store.upsert(b, { platformProductId: 'p9', name: 'Đầm hoa nhí', variants: [{ name: 'S', price: 199000, stock: 0 }] });
});

const names = (q: Parameters<ProductsStore['search']>[0]) => store.search(q).map((p) => p.name);

test('search ignores accents and case', () => {
  expect(names({ query: 'ao thun' })).toEqual(['ÁO THUN BASIC']);
  expect(names({ query: 'ÁO THUN' })).toEqual(['ÁO THUN BASIC']);
  expect(names({ query: 'basic' })).toEqual(['ÁO THUN BASIC']);
  expect(names({ query: 'dam hoa' })).toEqual(['Đầm hoa nhí']);
});

test('an empty query lists everything by name, scoped by shop', () => {
  expect(names({ query: '' })).toEqual(['ÁO THUN BASIC', 'Đầm hoa nhí', 'QUẦN JEAN ỐNG SUÔNG']);
  expect(names({ shopId: b, query: '' })).toEqual(['Đầm hoa nhí']);
});

test("a removed shop's products are hidden", () => {
  repo.remove(b);
  expect(names({ query: '' })).toEqual(['ÁO THUN BASIC', 'QUẦN JEAN ỐNG SUÔNG']);
});

test('upserting replaces variants', () => {
  store.upsert(a, { platformProductId: 'p1', name: 'ÁO THUN BASIC', variants: [{ name: 'M', price: 119000, stock: 3 }] });
  expect(store.get(a, 'p1')).toMatchObject({ shopId: a, variants: [{ name: 'M', price: 119000, stock: 3 }], updatedAt: '2026-12-05T10:00:00.000Z' });
});

test('replaceAll stores the full listing and drops products the shop no longer has', () => {
  store.replaceAll(a, [{ platformProductId: 'p1', name: 'ÁO THUN BASIC', variants: [{ name: 'M', price: 129000, stock: 0 }] }]);
  expect(store.search({ shopId: a, query: '' }).map((p) => [p.platformProductId, p.variants[0]!.stock])).toEqual([['p1', 0]]);
  expect(store.get(a, 'p2')).toBeNull();
  expect(names({ shopId: b, query: '' })).toEqual(['Đầm hoa nhí']);
});
