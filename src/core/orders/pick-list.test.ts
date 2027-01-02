import { beforeEach, expect, test } from 'vitest';
import type { OrderItem, OrderStatus } from '../../connectors/types';
import { EventBus } from '../events';
import { Settings } from '../settings';
import { GoodsStore } from '../stock/goods-store';
import { LinksStore } from '../stock/links-store';
import { Stock } from '../stock/stock';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { OrdersStore } from './orders-store';
import { pickList } from './pick-list';
import { PrepStore } from './prep-store';

const AT = '2027-01-02T03:00:00.000Z';
let db: Database;
let orders: OrdersStore;
let stock: Stock;
let links: LinksStore;
let [a, b, pan, pot, lid] = ['', '', '', '', ''];
const order = (shopId: string, id: string, items: Partial<OrderItem>[], status: OrderStatus = 'to_ship') =>
  orders.upsert(shopId, { platformOrderId: id, buyerId: '', status, platformStatus: '', total: 1, currency: 'VND', items: items.map((i) => ({ name: 'x', quantity: 1, price: 1, ...i })), createdAt: AT, updatedAt: AT });
const pick = (...refs: [string, string][]) => pickList({ orders, stock }, refs.map(([shopId, platformOrderId]) => ({ shopId, platformOrderId })));

beforeEach(() => {
  const clock = () => new Date(AT);
  db = openDb(':memory:');
  const repo = new ShopsRepo(db);
  a = repo.create({ platform: 'shopee', displayName: 'A' }).id;
  b = repo.create({ platform: 'tiktok', displayName: 'B' }).id;
  orders = new OrdersStore(db);
  const goods = new GoodsStore(db, clock);
  links = new LinksStore(db, clock);
  stock = new Stock({ db, settings: new Settings(db, new EventBus()), goods, links, now: clock });
  pan = goods.save({ sku: 'CHAO', name: 'Chảo' });
  pot = goods.save({ sku: 'NOI', name: 'Nồi' });
  lid = goods.save({ sku: 'VUNG', name: 'Vung' });
  goods.setParts(goods.save({ sku: 'BO', name: 'Bộ' }), [{ goodsId: pan, quantity: 1 }, { goodsId: pot, quantity: 2 }]);
});

test('the same goods of every shop are one line, and a combo is its parts', () => {
  order(a, 'A1', [{ sku: 'CHAO', quantity: 2 }, { sku: 'BO', quantity: 1 }]);
  order(b, 'B1', [{ name: 'Chảo kiểu khác', sku: 'khac' }], 'to_confirm');
  links.set(b, { name: 'Chảo kiểu khác' }, pan, 'owner');
  const { lines, orders: of, left } = pick([a, 'A1'], [b, 'B1'], [a, 'A1']);
  expect(lines).toEqual([
    { goodsId: pan, name: 'Chảo', variant: '', sku: 'CHAO', quantity: 4, onHand: null, orders: [{ shopId: a, platformOrderId: 'A1', quantity: 3 }, { shopId: b, platformOrderId: 'B1', quantity: 1 }] },
    { goodsId: pot, name: 'Nồi', variant: '', sku: 'NOI', quantity: 2, onHand: null, orders: [{ shopId: a, platformOrderId: 'A1', quantity: 2 }] },
  ]);
  expect([of.length, left]).toEqual([2, []]);
});

test('what isn’t linked or isn’t kept in stock is still to be picked, each shop’s under its own name', () => {
  const gift = { name: 'Quà tặng', variant: 'đỏ' };
  links.set(a, gift, null, 'owner');
  order(a, 'A1', [{ ...gift, quantity: 2 }, { sku: 'VUNG' }, { name: '+3 món khác', quantity: 3, unnamed: true }]);
  order(b, 'B1', [gift]);
  const list = pick([a, 'A1'], [b, 'B1']);
  expect(list.lines.map((l) => [l.goodsId, l.name, l.variant, l.quantity])).toEqual([[lid, 'Vung', '', 1], [null, 'Quà tặng', 'đỏ', 2], [null, 'Quà tặng', 'đỏ', 1]]);
  expect(list.unnamed).toEqual([{ shopId: a, platformOrderId: 'A1', quantity: 3 }]);
});

test('once stock is open a line says what lies on the shelf', () => {
  stock.open([{ goodsId: pan, sellable: 1 }]);
  order(a, 'A1', [{ sku: 'CHAO', quantity: 3 }]);
  expect(pick([a, 'A1']).lines).toMatchObject([{ quantity: 3, onHand: 1 }]);
});

test('an order cancelled, shipped or gone since is left out and named', () => {
  order(a, 'A1', [{ sku: 'CHAO' }], 'cancelled');
  order(a, 'A2', [{ sku: 'CHAO' }], 'shipping');
  expect(pick([a, 'A1'], [a, 'A2'], [a, 'none'])).toEqual({ lines: [], orders: [], unnamed: [], left: ['A1', 'A2', 'none'].map((platformOrderId) => ({ shopId: a, platformOrderId })) });
});

test('the mark is kept by order, with a filter and counts of its own', () => {
  for (const id of ['A1', 'A2', 'A3']) order(a, id, [{}]);
  order(a, 'A4', [{}], 'shipping');
  const prep = new PrepStore(db, () => new Date(AT));
  const refs = ['A1', 'A4', 'none'].map((platformOrderId) => ({ shopId: a, platformOrderId }));
  expect([prep.mark(refs, true), prep.mark(refs, true)]).toEqual([2, 0]);
  const ids = (prepared?: boolean) => orders.page({ statuses: ['to_ship'], ...(prepared !== undefined && { prepared }) }).orders.map((o) => [o.platformOrderId, o.preparedAt]);
  expect(ids(true)).toEqual([['A1', AT]]);
  expect(ids(false)).toEqual([['A3', undefined], ['A2', undefined]]);
  expect(orders.page({ prepared: true })).toMatchObject({ counts: { to_ship: 3, shipping: 1 }, prepared: { to_ship: 1, shipping: 1 } });
  prep.mark(refs, false);
  expect(ids(true)).toEqual([]);
});
