import { beforeEach, expect, test } from 'vitest';
import type { OrderStatus, PlatformReturn } from '../../connectors/types';
import { EventBus } from '../events';
import { OrdersStore } from '../orders/orders-store';
import { Settings } from '../settings';
import { GoodsStore } from '../stock/goods-store';
import { LinksStore } from '../stock/links-store';
import { Returns } from '../stock/returns';
import { Stock } from '../stock/stock';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { Receipts } from './receipts';
import { ReturnsStore } from './returns-store';

const HOUR = 3_600_000;
const OPENED = Date.parse('2027-01-02T03:00:00.000Z');
let now: number;
let db: Database;
let stock: Stock;
let returns: Returns;
let receipts: Receipts;
let shop: string;
let pan: string;
const iso = (t: number) => new Date(t).toISOString();
const onHand = () => stock.levels().find((l) => l.goodsId === pan)!.onHand;
const order = (id: string, status: OrderStatus, at: number) => {
  new OrdersStore(db).upsert(shop, { platformOrderId: id, buyerId: '', status, platformStatus: '', total: 1, currency: 'VND', items: [{ name: 'Chảo', sku: 'CHAO', quantity: 2, price: 1 }], createdAt: iso(at), updatedAt: iso(at) });
  stock.settle();
};
const back = (id: string, goodsBackAt: number | null) =>
  new ReturnsStore(db, () => new Date(now)).record(shop, [{ key: `return|${id}`, kind: 'return', platformOrderId: id, code: '', stage: 'check', stageRaw: 'x', hint: '', reason: '', solution: '', refund: 1, compensation: null, delivered: true, goodsMoving: false, goodsBackAt: goodsBackAt === null ? null : iso(goodsBackAt), replyBy: null, items: [{ name: 'Chảo', variant: '', quantity: 2, returned: 2 }] } satisfies PlatformReturn], { full: false, complete: true });

beforeEach(() => {
  now = OPENED;
  const clock = () => new Date(now);
  db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'Bếp Thử' }).id;
  const goods = new GoodsStore(db, clock);
  stock = new Stock({ db, settings: new Settings(db, new EventBus()), goods, links: new LinksStore(db, clock), now: clock });
  returns = new Returns(db, stock, clock);
  receipts = new Receipts(db, returns, clock);
  pan = goods.save({ sku: 'CHAO', name: 'Chảo' });
  stock.open([{ goodsId: pan, sellable: 10 }]);
  now += 10 * HOUR;
});

test('good goods are stock again, and Kho no longer waits for them', () => {
  order('A', 'completed', OPENED + HOUR);
  back('A', now - HOUR);
  expect([onHand(), returns.waiting().length]).toEqual([8, 1]);
  receipts.mark(shop, 'A', 'good', 'đủ');
  expect([onHand(), returns.waiting().length]).toEqual([10, 0]);
  expect(receipts.of(shop).get('A')).toEqual({ outcome: 'good', note: 'đủ', at: iso(now) });
});

test('damaged goods are here, but not to sell', () => {
  order('A', 'completed', OPENED + HOUR);
  back('A', now - HOUR);
  receipts.mark(shop, 'A', 'damaged');
  expect([onHand(), returns.waiting().length]).toEqual([8, 0]);
  expect(receipts.of(shop).get('A')).toMatchObject({ outcome: 'damaged' });
});

test("a parcel nobody has seen can still turn up, so Kho keeps waiting for it", () => {
  order('A', 'completed', OPENED + HOUR);
  back('A', now - HOUR);
  receipts.mark(shop, 'A', 'missing');
  expect(returns.waiting()).toHaveLength(1);
  receipts.mark(shop, 'A', 'good');
  expect([onHand(), receipts.of(shop).get('A')!.outcome]).toEqual([10, 'good']);
});

test('what was received stays received', () => {
  order('A', 'completed', OPENED + HOUR);
  back('A', now - HOUR);
  receipts.mark(shop, 'A', 'good');
  expect(() => receipts.mark(shop, 'A', 'missing')).toThrow('already received');
  expect(onHand()).toBe(10);
});

test('a parcel from before the count: stock grows only when the carrier brought it back after the count', () => {
  order('EARLY', 'completed', OPENED - 90 * HOUR);
  back('EARLY', OPENED - HOUR);
  receipts.mark(shop, 'EARLY', 'good');
  expect(onHand()).toBe(10);
  order('LATE', 'completed', OPENED - 90 * HOUR);
  back('LATE', OPENED + HOUR);
  receipts.mark(shop, 'LATE', 'good');
  expect(onHand()).toBe(12);
});

test("an order ShopDesk doesn't know, or with goods nobody linked, can be marked all the same", () => {
  receipts.mark(shop, 'X', 'good');
  expect(receipts.of(shop).get('X')).toMatchObject({ outcome: 'good' });
  expect(onHand()).toBe(10);
});

test('received in Kho counts here, by the worst that was found', () => {
  for (const id of ['A', 'B', 'C']) {
    order(id, 'completed', OPENED + HOUR);
    back(id, now - HOUR);
  }
  returns.receive(shop, 'A', [{ goodsId: pan, sellable: 2, damaged: 0, missing: 0 }]);
  returns.receive(shop, 'B', [{ goodsId: pan, sellable: 1, damaged: 1, missing: 0 }], 'móp');
  returns.receive(shop, 'C', [{ goodsId: pan, sellable: 1, damaged: 0, missing: 1 }]);
  const of = receipts.of(shop);
  expect(['A', 'B', 'C'].map((id) => of.get(id)!.outcome)).toEqual(['good', 'damaged', 'missing']);
  expect(of.get('B')!.note).toBe('móp');
});

test('back before the count: Kho does not add it either, whoever receives it there', () => {
  order('EARLY', 'completed', OPENED - 90 * HOUR);
  back('EARLY', OPENED - HOUR);
  expect(returns.find('EARLY')).toMatchObject({ received: false, counted: true });
  returns.receive(shop, 'EARLY', [{ goodsId: pan, sellable: 2, damaged: 0, missing: 0 }]);
  expect(onHand()).toBe(10);
  expect(receipts.of(shop).get('EARLY')).toMatchObject({ outcome: 'good' });
});

test('received in Theo dõi đơn, and so not again in Kho', () => {
  order('EARLY', 'completed', OPENED - 90 * HOUR);
  back('EARLY', OPENED - HOUR);
  receipts.mark(shop, 'EARLY', 'good');
  expect(returns.find('EARLY')).toMatchObject({ received: true });
});

test('stock opened again with a newer count: what was back by then is in that count, though it left after the first', () => {
  order('A', 'completed', OPENED + HOUR);
  back('A', OPENED + 5 * HOUR);
  stock.open([{ goodsId: pan, sellable: 10 }]);
  receipts.mark(shop, 'A', 'good');
  expect(onHand()).toBe(10);
});
