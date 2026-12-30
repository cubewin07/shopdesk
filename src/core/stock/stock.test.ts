import { beforeEach, describe, expect, test } from 'vitest';
import type { Order, OrderItem, OrderStatus } from '../../connectors/types';
import { EventBus } from '../events';
import { OrdersStore } from '../orders/orders-store';
import { Settings } from '../settings';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { GoodsStore } from './goods-store';
import { LinksStore } from './links-store';
import { Stock } from './stock';

let now: number;
let db: Database;
let goods: GoodsStore;
let links: LinksStore;
let orders: OrdersStore;
let stock: Stock;
let shop: string;
let pan: string;
let lid: string;
let set: string;

const HOUR = 3_600_000;
const clock = () => new Date(now);
const line = (sku: string, quantity = 1, over: Partial<OrderItem> = {}): OrderItem => ({ name: `Hàng ${sku}`, sku, quantity, price: 100_000, ...over });
const order = (id: string, status: OrderStatus, items: OrderItem[], createdAt = now, shopId = shop): void => {
  const o: Order = { platformOrderId: id, buyerId: '', status, platformStatus: '', total: 100_000, currency: 'VND', items, createdAt: new Date(createdAt).toISOString(), updatedAt: new Date(now).toISOString() };
  orders.upsert(shopId, o);
};
const level = (id: string) => {
  const { onHand, held, sellable } = stock.levels().find((l) => l.goodsId === id)!;
  return [onHand, held, sellable];
};
/** Time passes, the order is read again, stock follows. */
const becomes = (id: string, status: OrderStatus, items: OrderItem[], createdAt: number) => {
  now += HOUR;
  order(id, status, items, createdAt);
  stock.settle();
};

beforeEach(() => {
  now = Date.parse('2027-01-01T02:00:00.000Z');
  db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'Bếp Thử' }).id;
  goods = new GoodsStore(db, clock);
  links = new LinksStore(db, clock);
  orders = new OrdersStore(db);
  stock = new Stock({ db, settings: new Settings(db, new EventBus()), goods, links, now: clock });
  pan = goods.save({ sku: 'CHAO24', name: 'Chảo 24cm' });
  lid = goods.save({ sku: 'NAP24', name: 'Nắp 24cm' });
  set = goods.save({ sku: 'CHAO24+NAP24', name: 'Chảo kèm nắp' });
  goods.setParts(set, [
    { goodsId: pan, quantity: 1 },
    { goodsId: lid, quantity: 1 },
  ]);
});
const open = (panStock = 10, lidStock = 4) => {
  stock.open([
    { goodsId: pan, sellable: panStock },
    { goodsId: lid, sellable: lidStock },
  ]);
  now += HOUR;
};

describe('an order', () => {
  test('is held back until it ships, then it leaves the shelf', () => {
    open();
    const at = now;
    order('A', 'to_ship', [line('chao24', 2)]);
    stock.settle();
    expect(level(pan)).toEqual([10, 2, 8]);
    becomes('A', 'shipping', [line('chao24', 2)], at);
    expect(level(pan)).toEqual([8, 0, 8]);
    becomes('A', 'completed', [line('chao24', 2)], at);
    expect(level(pan)).toEqual([8, 0, 8]);
    expect(stock.history(pan)).toMatchObject([
      { quantity: -2, kind: 'order', shopId: shop, ref: 'A', after: 8 },
      { quantity: 10, kind: 'opening', after: 10 },
    ]);
  });

  test('read twice takes its goods once', () => {
    open();
    order('A', 'shipping', [line('CHAO24')]);
    expect(stock.settle()).toBe(1);
    expect(stock.settle()).toBe(0);
    expect(level(pan)).toEqual([9, 0, 9]);
  });

  test('whose lines change takes only the difference', () => {
    open();
    const at = now;
    order('A', 'shipping', [line('CHAO24', 3)]);
    stock.settle();
    becomes('A', 'shipping', [line('CHAO24', 1), line('NAP24', 1)], at);
    expect([level(pan), level(lid)]).toEqual([[9, 0, 9], [3, 0, 3]]);
  });

  test('cancelled before it left gives back what was held', () => {
    open();
    const at = now;
    order('A', 'to_ship', [line('CHAO24')]);
    becomes('A', 'cancelled', [line('CHAO24')], at);
    expect(level(pan)).toEqual([10, 0, 10]);
  });

  test('cancelled or returned on its way stays out until someone receives it', () => {
    open();
    const at = now;
    order('A', 'shipping', [line('CHAO24')]);
    order('B', 'delivered', [line('CHAO24')]);
    stock.settle();
    becomes('A', 'cancelled', [line('CHAO24')], at);
    becomes('B', 'return_refund', [line('CHAO24')], at);
    expect(level(pan)).toEqual([8, 0, 8]);
  });

  test('that the platform no longer lists is held back until the owner says what became of it', () => {
    open();
    order('A', 'other', [line('CHAO24')]);
    order('B', 'other', [line('CHAO24')]);
    stock.settle();
    expect(level(pan)).toEqual([10, 2, 8]);
    expect(stock.toCheck().map((o) => [o.platformOrderId, o.items])).toEqual([
      ['A', [{ goodsId: pan, quantity: 1 }]],
      ['B', [{ goodsId: pan, quantity: 1 }]],
    ]);
    stock.decide(shop, 'A', 'left');
    stock.decide(shop, 'B', 'stayed');
    expect(level(pan)).toEqual([9, 0, 9]);
    expect(stock.toCheck()).toEqual([]);
  });

  test('that vanished after it shipped needs no answer', () => {
    open();
    const at = now;
    order('A', 'shipping', [line('CHAO24')]);
    stock.settle();
    becomes('A', 'other', [line('CHAO24')], at);
    expect(level(pan)).toEqual([9, 0, 9]);
    expect(stock.toCheck()).toEqual([]);
  });
});

describe('a combo', () => {
  test('takes its parts, and there are as many as the scarcest part allows', () => {
    open();
    expect(level(set)).toEqual([4, 0, 4]);
    order('A', 'shipping', [line('CHAO24+NAP24', 2)]);
    order('B', 'to_ship', [line('CHAO24+NAP24')]);
    stock.settle();
    expect([level(pan), level(lid), level(set)]).toEqual([[8, 1, 7], [2, 1, 1], [2, 1, 1]]);
  });

  test('is never counted itself, nor made of combos', () => {
    expect(() => stock.count(set, 3)).toThrow();
    expect(() => goods.setParts(goods.save({ sku: 'X', name: 'X' }), [{ goodsId: set, quantity: 1 }])).toThrow();
    expect(() => goods.setParts(pan, [{ goodsId: lid, quantity: 1 }])).toThrow();
  });
});

describe('a product without a link', () => {
  const tiktok = { name: 'Chảo inox 3 lớp', variant: '24cm - Đen', quantity: 2, price: 100_000 };

  test('takes nothing and is listed; linking it later settles its orders', () => {
    open();
    order('A', 'shipping', [tiktok]);
    order('B', 'to_ship', [{ ...tiktok, quantity: 1 }]);
    stock.settle();
    expect(level(pan)).toEqual([10, 0, 10]);
    expect(stock.unknown()).toMatchObject([{ shopId: shop, name: tiktok.name, variant: tiktok.variant, quantity: 3, orders: 2 }]);

    links.set(shop, { name: 'CHẢO INOX 3 LỚP', variant: '24cm, đen' }, pan, 'owner');
    stock.settle();
    expect(level(pan)).toEqual([8, 1, 7]);
    expect(stock.unknown()).toEqual([]);
  });

  test('pieces the source only counts are told apart: there is nothing to link', () => {
    open();
    order('A', 'shipping', [tiktok, { name: '+2 món khác', quantity: 3, price: 0, unnamed: true }]);
    order('B', 'cancelled', [{ name: '+1 món khác', quantity: 1, price: 0, unnamed: true }]);
    expect(stock.unknown()).toMatchObject([{ name: tiktok.name, price: 100_000 }]);
    expect(stock.unnamed()).toBe(3);
  });

  test('moved to other goods gives back the first and takes the second', () => {
    open();
    links.set(shop, tiktok, pan, 'file');
    order('A', 'shipping', [tiktok]);
    stock.settle();
    links.set(shop, tiktok, lid, 'owner');
    stock.settle();
    expect([level(pan), level(lid)]).toEqual([[10, 0, 10], [2, 0, 2]]);
    // A file read later doesn't undo what the owner said.
    expect(links.set(shop, tiktok, pan, 'file')).toBe(false);
  });

  test('that the owner doesn’t keep in stock is no longer listed', () => {
    open();
    order('A', 'shipping', [tiktok]);
    links.set(shop, tiktok, null, 'owner');
    expect(stock.unknown()).toEqual([]);
  });

  test('a link stands over the SKU', () => {
    open();
    links.set(shop, { name: 'Hàng NAP24' }, pan, 'file');
    order('A', 'shipping', [line('NAP24')]);
    stock.settle();
    expect([level(pan), level(lid)]).toEqual([[9, 0, 9], [4, 0, 4]]);
  });
});

describe('the opening', () => {
  test('starts with what can still be sold, whatever is open; shipping those orders changes nothing', () => {
    const at = now - HOUR;
    order('A', 'to_ship', [line('CHAO24', 2)], at);
    order('OLD', 'completed', [line('CHAO24', 5)], at);
    order('LATER', 'to_ship', [{ name: 'Không rõ', quantity: 1, price: 1 }, line('CHAO24')], at);
    open();
    expect(level(pan)).toEqual([12, 2, 10]);
    stock.settle();
    expect(level(pan)).toEqual([12, 2, 10]);
    becomes('A', 'shipping', [line('CHAO24', 2)], at);
    expect(level(pan)).toEqual([10, 0, 10]);
  });

  test('an order from before it that is read only later is already in its numbers', () => {
    const at = now - HOUR;
    open();
    order('A', 'shipping', [line('CHAO24')], at);
    stock.settle();
    expect(level(pan)).toEqual([10, 0, 10]);
  });

  test('again: the new numbers stand, and what is open is held back once', () => {
    open();
    const at = now;
    order('A', 'shipping', [line('CHAO24')]);
    order('B', 'to_ship', [line('CHAO24')]);
    stock.settle();
    now += HOUR;
    open(20, 0);
    stock.settle();
    expect([level(pan), level(lid)]).toEqual([[21, 1, 20], [0, 0, 0]]);
    becomes('B', 'shipping', [line('CHAO24')], at);
    becomes('A', 'completed', [line('CHAO24')], at);
    expect(level(pan)).toEqual([20, 0, 20]);
  });

  test('again, with a file from a while ago: what has left or come in since is not in its numbers', () => {
    open();
    const takenAt = new Date(now).toISOString();
    now += HOUR;
    order('A', 'shipping', [line('CHAO24', 2)]);
    stock.settle();
    stock.change(pan, 5, 'purchase', { ref: 'NH0001' });
    order('B', 'shipping', [line('CHAO24')]);
    stock.settle();
    const placed = now;
    becomes('B', 'cancelled', [line('CHAO24')], placed);
    stock.change(pan, 1, 'return', { shopId: shop, ref: 'B' });
    now += HOUR;
    stock.open([{ goodsId: pan, sellable: 20 }, { goodsId: lid, sellable: 4 }], takenAt);
    stock.settle();
    expect(level(pan)).toEqual([23, 0, 23]);
    expect(stock.settle()).toBe(0);
  });

  test('before it, orders move nothing', () => {
    order('A', 'shipping', [line('CHAO24')]);
    expect(stock.settle()).toBe(0);
    expect([stock.unknown(), stock.toCheck(), level(pan)]).toEqual([[], [], [0, 0, 0]]);
  });
});

test('a count writes the difference', () => {
  open();
  order('A', 'shipping', [line('CHAO24')]);
  stock.settle();
  expect(stock.count(pan, 7, 'kiểm cuối năm')).toBe(-2);
  expect(level(pan)).toEqual([7, 0, 7]);
  expect(stock.count(pan, 7)).toBe(0);
  expect(stock.history(pan)[0]).toMatchObject({ kind: 'count', quantity: -2, note: 'kiểm cuối năm', after: 7 });
});

test('goods keep what a later save leaves out, and prices belong to a list', () => {
  const list = goods.priceList('Giá sỉ');
  goods.save({ sku: 'CHAO24', name: 'Chảo 24cm', barcode: '893', minStock: 3 });
  expect(goods.save({ sku: ' chao24 ', name: 'Chảo inox 24cm' })).toBe(pan);
  expect(goods.all().find((g) => g.id === pan)).toMatchObject({ name: 'Chảo inox 24cm', barcode: '893', minStock: 3 });
  expect(goods.priceList('Giá sỉ')).toBe(list);
  goods.setPrice(pan, list, 90_000);
  goods.setPrice(pan, list, 95_000);
  expect(goods.prices()).toEqual([{ goodsId: pan, listId: list, price: 95_000 }]);
  goods.setPrice(pan, list, null);
  expect(goods.prices()).toEqual([]);
});
