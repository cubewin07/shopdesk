import { beforeEach, describe, expect, test } from 'vitest';
import type { OrderStatus, PlatformReturn } from '../../connectors/types';
import { EventBus } from '../events';
import { OrdersStore } from '../orders/orders-store';
import { Settings } from '../settings';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { ReturnsStore } from '../tracking/returns-store';
import { Counts } from './counts';
import { GoodsStore } from './goods-store';
import { LinksStore } from './links-store';
import { Returns } from './returns';
import { Stock } from './stock';

let now: number;
let db: Database;
let stock: Stock;
let returns: Returns;
let counts: Counts;
let shop: string;
let pan: string;
let pot: string;
const onHand = (id: string) => stock.levels().find((l) => l.goodsId === id)!.onHand;
const order = (id: string, status: OrderStatus, at = now) => {
  new OrdersStore(db).upsert(shop, { platformOrderId: id, buyerId: '', status, platformStatus: '', total: 1, currency: 'VND', items: [{ name: 'Chảo', sku: 'CHAO', quantity: 2, price: 1 }, { name: 'Nồi', sku: 'NOI', quantity: 1, price: 1 }], createdAt: new Date(at).toISOString(), updatedAt: new Date(now).toISOString() });
  stock.settle();
};

beforeEach(() => {
  now = Date.parse('2027-01-02T03:00:00.000Z');
  const clock = () => new Date(now);
  db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'Bếp Thử' }).id;
  const goods = new GoodsStore(db, clock);
  stock = new Stock({ db, settings: new Settings(db, new EventBus()), goods, links: new LinksStore(db, clock), now: clock });
  returns = new Returns(db, stock, clock);
  counts = new Counts(db, stock, clock);
  pan = goods.save({ sku: 'CHAO', name: 'Chảo' });
  pot = goods.save({ sku: 'NOI', name: 'Nồi' });
  stock.open([{ goodsId: pan, sellable: 10 }, { goodsId: pot, sellable: 10 }]);
  now += 1000;
});

test('an order cancelled after it left waits until its goods are in hand; only sellable pieces are stock again', () => {
  order('A', 'to_ship');
  order('A', 'cancelled');
  expect(returns.waiting()).toEqual([]);
  order('B', 'shipping');
  expect(returns.waiting()).toEqual([]);
  order('B', 'cancelled');
  expect(onHand(pan)).toBe(8);
  expect(returns.waiting()).toMatchObject([{ platformOrderId: 'B', status: 'cancelled', lines: expect.arrayContaining([{ goodsId: pan, quantity: 2 }, { goodsId: pot, quantity: 1 }]) }]);
  const lines = [{ goodsId: pan, sellable: 1, damaged: 1, missing: 0 }, { goodsId: pot, sellable: 0, damaged: 0, missing: 1 }];
  expect(() => returns.receive(shop, 'B', [lines[0]!])).toThrow('pieces left over');
  expect(() => returns.receive(shop, 'B', [{ ...lines[0]!, damaged: 0 }, lines[1]!])).toThrow('pieces left over');
  returns.receive(shop, 'B', lines, 'móp');
  expect([onHand(pan), onHand(pot), returns.waiting()]).toEqual([9, 9, []]);
  expect(returns.received()).toMatchObject([{ platformOrderId: 'B', note: 'móp' }]);
  expect(() => returns.receive(shop, 'B', lines)).toThrow();
  order('B', 'cancelled');
  expect(onHand(pan)).toBe(9);
});

test('a parcel from before the count started is received by its order number', () => {
  order('OLD', 'return_refund', now - 86_400_000);
  expect(onHand(pan)).toBe(10);
  expect(returns.waiting()).toEqual([]);
  expect(returns.find(' OLD ')).toMatchObject({ shopId: shop, received: false });
  returns.receive(shop, 'OLD', [{ goodsId: pan, sellable: 2, damaged: 0, missing: 0 }, { goodsId: pot, sellable: 1, damaged: 0, missing: 0 }]);
  expect([onHand(pan), onHand(pot)]).toEqual([12, 11]);
  expect(returns.find('OLD')).toMatchObject({ received: true });
  expect(returns.find('KHONG')).toBeNull();
});

describe('orders on the list of returns', () => {
  const both = [{ name: 'Chảo', variant: '', quantity: 2, returned: 2 }, { name: 'Nồi', variant: '', quantity: 1, returned: 1 }];
  const back = (id: string, over: Partial<PlatformReturn> = {}) =>
    new ReturnsStore(db).record(shop, [{ key: `return|${id}`, kind: 'return', platformOrderId: id, code: '', stage: 'coming', stageRaw: String(over.stage), hint: '', reason: '', solution: '', refund: 1, compensation: null, delivered: true, goodsMoving: false, goodsBackAt: null, replyBy: null, items: both, ...over }], { full: false, complete: true });
  const due = () => returns.waiting().map((r) => [r.platformOrderId, r.status, r.lines.map((l) => [l.goodsId === pan ? 'pan' : 'pot', l.quantity]).toSorted()]);

  test('wait too, though Shopee calls the order completed', () => {
    order('A', 'completed');
    expect(due()).toEqual([]);
    back('A');
    expect(due()).toEqual([['A', 'return_refund', [['pan', 2], ['pot', 1]]]]);
  });

  test('of some of the pieces: only those are asked about, and only those are stock again', () => {
    order('A', 'completed');
    back('A', { items: [{ ...both[0]!, returned: 1 }, { ...both[1]!, returned: 0 }] });
    expect(due()).toEqual([['A', 'return_refund', [['pan', 1]]]]);
    returns.receive(shop, 'A', [{ goodsId: pan, sellable: 1, damaged: 0, missing: 0 }]);
    expect([onHand(pan), onHand(pot), due()]).toEqual([9, 9, []]);
  });

  test("don't wait when the buyer withdrew it, or keeps the goods", () => {
    order('A', 'completed');
    back('A', { stage: 'withdrawn' });
    order('B', 'completed');
    back('B', { stage: 'refunded' });
    expect(due()).toEqual([]);
  });

  test('a parcel that was never delivered comes back whole', () => {
    order('A', 'shipping');
    back('A', { key: 'failed_delivery|A', kind: 'failed_delivery', stage: 'refunded', items: [] });
    expect(due()).toEqual([['A', 'return_refund', [['pan', 2], ['pot', 1]]]]);
  });
});

test('a count writes the differences at the end; what shipped meanwhile isn’t missing', () => {
  const id = counts.start();
  expect(counts.start()).toBe(id);
  counts.put(id, pan, 9);
  counts.put(id, pot, 10);
  order('C', 'shipping');
  expect(onHand(pan)).toBe(8);
  expect(counts.finish(id, 'cuối năm')).toBe(1);
  expect([onHand(pan), onHand(pot)]).toEqual([7, 9]);
  expect(stock.history(pan)[0]).toMatchObject({ kind: 'count', ref: id, note: 'cuối năm', quantity: -1 });
  expect(() => counts.put(id, pan, 1)).toThrow('not under way');
  const next = counts.start();
  expect(next).toBe('KK0002');
  counts.put(next, pan, 3);
  counts.put(next, pan, null);
  expect(() => counts.finish(next)).toThrow('nothing counted');
  counts.drop(next);
  expect(counts.all().map((c) => c.id)).toEqual([id]);
});

test('the figures tell what the platform says is back from what the shop holds', () => {
  const said = (id: string, goodsBackAt: string | null) =>
    new ReturnsStore(db, () => new Date(now)).record(shop, [{ key: id, kind: 'return', platformOrderId: id, code: '', stage: 'coming', stageRaw: '', hint: '', reason: '', solution: '', refund: null, compensation: null, delivered: true, goodsMoving: true, goodsBackAt, replyBy: null, items: [{ name: 'Chảo', variant: '', quantity: 2, returned: 2 }] } satisfies PlatformReturn], { full: false, complete: true });
  for (const id of ['F1', 'F2', 'F3', 'F4']) order(id, 'shipping');
  for (const id of ['F1', 'F2', 'F3', 'F4']) order(id, 'return_refund');
  said('F3', new Date(now).toISOString());
  const waiting = returns.waiting();
  expect(waiting.map((w) => [w.platformOrderId, w.backAt !== null])[0]).toEqual(['F3', true]);
  expect(returns.figures(waiting)).toEqual({ away: 3, saidBack: 1, received: 0, lost: 0 });
  returns.receive(shop, 'F1', [{ goodsId: pan, sellable: 1, damaged: 1, missing: 0 }, { goodsId: pot, sellable: 0, damaged: 0, missing: 1 }]);
  expect(returns.figures(returns.waiting())).toEqual({ away: 2, saidBack: 1, received: 1, lost: 2 });
  now += 31 * 86_400_000;
  expect(returns.figures(returns.waiting())).toMatchObject({ received: 0, lost: 0 });
});
