import { beforeEach, expect, test } from 'vitest';
import type { OrderItem, OrderStatus } from '../../connectors/types';
import { EventBus } from '../events';
import { OrdersStore } from '../orders/orders-store';
import { ProductsStore } from '../orders/products-store';
import { Settings } from '../settings';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { GoodsStore } from './goods-store';
import { keepStock } from './keeper';
import { LinksStore } from './links-store';
import { Stock } from './stock';
import { stockPage } from './stock-page';

let now: number;
let db: Database;
let goods: GoodsStore;
let links: LinksStore;
let stock: Stock;
let bus: EventBus;
let shop: string;
let pan: string;
let pot: string;
let set: string;
const DAY = 86_400_000;
const page = () => stockPage({ db, goods, links, stock }, now);
const row = (id: string) => page().rows.find((r) => r.id === id)!;
const order = (id: string, status: OrderStatus, items: OrderItem[], at = now) =>
  new OrdersStore(db).upsert(shop, { platformOrderId: id, buyerId: '', status, platformStatus: '', total: 1, currency: 'VND', items, createdAt: new Date(at).toISOString(), updatedAt: new Date(now).toISOString() });
const line = (sku: string, quantity: number): OrderItem => ({ name: sku, sku, quantity, price: 1 });

beforeEach(() => {
  now = Date.parse('2027-01-01T02:00:00.000Z');
  const clock = () => new Date(now);
  db = openDb(':memory:');
  bus = new EventBus();
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'Bếp Thử' }).id;
  goods = new GoodsStore(db, clock);
  links = new LinksStore(db, clock);
  stock = new Stock({ db, settings: new Settings(db, bus), goods, links, now: clock });
  pan = goods.save({ sku: 'CHAO', name: 'Chảo' });
  pot = goods.save({ sku: 'NOI', name: 'Nồi' });
  set = goods.save({ sku: 'BO', name: 'Bộ' });
  goods.setParts(set, [{ goodsId: pan, quantity: 1 }, { goodsId: pot, quantity: 1 }]);
});

test('days left go by the last four weeks, combos included; low is the owner’s limit or a week', () => {
  order('A', 'completed', [line('CHAO', 20)], now - 10 * DAY);
  order('B', 'completed', [line('BO', 8)], now - 3 * DAY);
  order('C', 'cancelled', [line('CHAO', 99)], now - 3 * DAY);
  order('OLD', 'completed', [line('CHAO', 99)], now - 40 * DAY);
  stock.open([{ goodsId: pan, sellable: 6 }, { goodsId: pot, sellable: 30 }]);
  expect(row(pan)).toMatchObject({ sold: 28, daysLeft: 6, low: true });
  expect(row(pot)).toMatchObject({ sold: 8, daysLeft: 105, low: false });
  expect(row(set)).toMatchObject({ sold: 8, sellable: 6, daysLeft: 21 });
  goods.setMinStock(pan, 5);
  goods.setMinStock(pot, 30);
  expect([row(pan).low, row(pot).low]).toEqual([false, true]);
});

test('listings that promise too much come first, then those that show none; the rest is left alone', () => {
  const products = new ProductsStore(db, () => new Date(now));
  const p = (id: string, name: string, stockThere: number) => products.upsert(shop, { platformProductId: id, name, variants: [{ name: 'Mặc định', price: 1, stock: stockThere }] });
  p('1', 'Chảo A', 9);
  p('2', 'Nồi A', 4);
  p('3', 'Nồi B', 0);
  p('4', 'Nồi C', 2);
  p('5', 'Bộ A', 1);
  p('6', 'Không rõ', 50);
  for (const [name, id] of [['Chảo A', pan], ['Nồi A', pot], ['Nồi B', pot], ['Nồi C', pot], ['Bộ A', set]] as const) links.set(shop, { name }, id, 'file');
  expect(page().toChange).toEqual([]);
  stock.open([{ goodsId: pan, sellable: 0 }, { goodsId: pot, sellable: 3 }]);
  expect(page().toChange.map((l) => [l.name, l.listed, l.sellable, l.why])).toEqual([
    ['Chảo A', 9, 0, 'oversell'],
    ['Bộ A', 1, 0, 'oversell'],
    ['Nồi A', 4, 3, 'oversell'],
    ['Nồi B', 0, 3, 'sold_out'],
  ]);
  expect(row(pot).listings).toBe(3);
});

test('what is on sale and linked to nothing is said, never passed over as fine', () => {
  const products = new ProductsStore(db, () => new Date(now));
  products.upsert(shop, { platformProductId: '1', name: 'Vá', variants: [{ name: 'Đen', price: 1, stock: 5 }, { name: 'Đỏ', price: 1, stock: 0 }, { name: 'Xanh', price: 1, stock: 7 }] });
  products.upsert(shop, { platformProductId: '2', name: 'Chảo A', variants: [{ name: 'Chảo A', price: 1, stock: 2, sku: 'chao' }] });
  const tiktok = new ShopsRepo(db).create({ platform: 'tiktok', displayName: 'Bếp Tóp' }).id;
  expect(page().unlinked).toEqual([]);
  stock.open([{ goodsId: pan, sellable: 2 }]);
  expect(page()).toMatchObject({ toChange: [], blind: [tiktok] });
  expect(page().unlinked.map((l) => [l.name, l.variant, l.listed])).toEqual([['Vá', 'Đen', 5], ['Vá', 'Xanh', 7]]);
  // Sold ones are asked about as such, once; what the owner doesn't keep is left out.
  order('A', 'to_ship', [{ name: 'Vá', variant: 'Đen', quantity: 1, price: 1 }]);
  links.set(shop, { name: 'Vá', variant: 'Xanh' }, null, 'owner');
  links.set(tiktok, { name: 'Chảo T' }, pan, 'file');
  expect(page()).toMatchObject({ unlinked: [], blind: [], unknown: [{ name: 'Vá', variant: 'Đen' }] });
});

test('a shop without a product list is watched for goods that sell out or come back', () => {
  const tiktok = new ShopsRepo(db).create({ platform: 'tiktok', displayName: 'Bếp Tóp' }).id;
  links.set(tiktok, { name: 'Chảo T' }, pan, 'file');
  links.set(tiktok, { name: 'Nồi T' }, pot, 'file');
  stock.open([{ goodsId: pan, sellable: 0 }, { goodsId: pot, sellable: 3 }]);
  const listing = { shopId: tiktok, name: 'Chảo T', variant: '' };
  expect(page().unread).toContain(tiktok);
  expect(page().toChange).toMatchObject([{ name: 'Chảo T', listed: null, sellable: 0, why: 'oversell' }]);
  links.checked([{ ...listing, onSale: false }]);
  expect(page().toChange).toEqual([]);
  stock.count(pan, 4);
  expect(page().toChange).toMatchObject([{ name: 'Chảo T', sellable: 4, why: 'sold_out' }]);
});

test('stock follows the orders as they are read, and says that it changed', () => {
  stock.open([{ goodsId: pan, sellable: 5 }]);
  let changed = 0;
  bus.on('stock.changed', () => (changed += 1));
  const stop = keepStock(bus, stock, { onError: (e) => { throw e; } });
  order('A', 'shipping', [line('CHAO', 2)]);
  bus.emit({ type: 'orders.synced', shopId: shop });
  expect(row(pan)).toMatchObject({ onHand: 3, sellable: 3 });
  expect(changed).toBe(2);
  stop();
});

test('of those, the products that sell most come first, with their variants together', () => {
  const products = new ProductsStore(db, () => new Date(now));
  const p = (id: string, name: string, variants: string[]) => products.upsert(shop, { platformProductId: id, name, variants: variants.map((v) => ({ name: v, price: 1, stock: 5 })) });
  p('1', 'Ấm', ['Mặc định']);
  p('2', 'Vá', ['Đen', 'Xanh']);
  // Before the count started, so no order is waiting for a link. One of them doesn't name the variant.
  order('A', 'completed', [{ name: 'VÁ', variant: 'Xanh', quantity: 2, price: 1 }]);
  order('B', 'completed', [{ name: 'Vá', quantity: 4, price: 1 }]);
  order('C', 'cancelled', [{ name: 'Ấm', quantity: 9, price: 1 }]);
  now += 60_000;
  stock.open([{ goodsId: pan, sellable: 2 }]);
  expect(page().unlinked.map((l) => [l.name, l.variant, l.sold, l.soldInAll])).toEqual([['Vá', 'Xanh', 2, 6], ['Vá', 'Đen', 0, 6], ['Ấm', 'Mặc định', 0, 0]]);
});

test('each shop says how much of what it offers is linked, or that its products can’t be read', () => {
  const unread = new ShopsRepo(db).create({ platform: 'tiktok', displayName: 'Chưa đọc' }).id;
  const products = new ProductsStore(db, () => new Date(now));
  const v = (name: string, there: number, sku?: string) => ({ name, price: 1, stock: there, ...(sku && { sku }) });
  products.upsert(shop, { platformProductId: '1', name: 'Chảo A', variants: [v('24cm', 3, 'CHAO'), v('26cm', 2), v('28cm', 0)] });
  products.upsert(shop, { platformProductId: '2', name: 'Quà', variants: [v('Mặc định', 5)] });
  links.set(shop, { name: 'Quà', variant: 'Mặc định' }, null, 'owner');
  links.set(unread, { name: 'Nồi X' }, pot, 'file');
  expect(page().linked).toEqual([]);
  stock.open([{ goodsId: pan, sellable: 6 }, { goodsId: pot, sellable: 30 }]);
  now += 1000;
  order('A', 'to_ship', [{ name: 'Chảo A', variant: '26cm', quantity: 1, price: 1 }]);
  expect(page().linked).toEqual([{ shopId: shop, onSale: 3, linked: 2, soldUnlinked: 1 }, { shopId: unread, onSale: null, linked: 1, soldUnlinked: 0 }]);
});
