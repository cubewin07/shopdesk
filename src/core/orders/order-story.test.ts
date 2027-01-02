import { beforeEach, expect, test } from 'vitest';
import type { Order, OrderStatus, PlatformReturn } from '../../connectors/types';
import { EventBus } from '../events';
import { readKey, SettlementReads } from '../finance/settlement-reads';
import { SettlementsStore } from '../finance/settlements-store';
import { Settings } from '../settings';
import { GoodsStore } from '../stock/goods-store';
import { LinksStore } from '../stock/links-store';
import { Returns } from '../stock/returns';
import { Stock } from '../stock/stock';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { Receipts } from '../tracking/receipts';
import { ReturnsStore } from '../tracking/returns-store';
import { orderStory, type StoryDeps } from './order-story';
import { OrdersStore } from './orders-store';

const DAY = 86_400_000;
const START = Date.parse('2027-01-02T03:00:00.000Z');
let now: number;
let db: Database;
let d: StoryDeps;
let shop: string;
let tiktok: string;
let pan: string;
let returns: ReturnsStore;
const iso = (t = now) => new Date(t).toISOString();
const order = (id: string, status: OrderStatus, over: Partial<Order> = {}, in_ = shop) => {
  d.orders.upsert(in_, { platformOrderId: id, buyerId: '', status, platformStatus: '', total: 200_000, currency: 'VND', items: [{ name: 'Chảo', sku: 'CHAO', quantity: 2, price: 100_000 }], createdAt: iso(START + 1000), updatedAt: iso(), ...over });
  d.stock.settle();
};
const back = (id: string, over: Partial<PlatformReturn>) =>
  returns.record(shop, [{ key: id, kind: 'return', platformOrderId: id, code: '', stage: 'coming', stageRaw: '', hint: '', reason: '', solution: '', refund: null, compensation: null, delivered: true, goodsMoving: true, goodsBackAt: null, replyBy: null, items: [{ name: 'Chảo', variant: '', quantity: 2, returned: 2 }], ...over }], { full: false, complete: true });
const story = (id: string, in_ = shop) => orderStory(d, in_, id)!;
const steps = (id: string, in_ = shop) => story(id, in_).steps.map((s) => `${s.kind}${s.done ? '+' : '-'}${s.at ? '@' : ''}`);

beforeEach(() => {
  now = START;
  const clock = () => new Date(now);
  db = openDb(':memory:');
  const repo = new ShopsRepo(db);
  shop = repo.create({ platform: 'shopee', displayName: 'A' }).id;
  tiktok = repo.create({ platform: 'tiktok', displayName: 'B' }).id;
  const goods = new GoodsStore(db, clock);
  const stock = new Stock({ db, settings: new Settings(db, new EventBus()), goods, links: new LinksStore(db, clock), now: clock });
  returns = new ReturnsStore(db, clock);
  d = { db, orders: new OrdersStore(db), stock, settlements: new SettlementsStore(db, clock), receipts: new Receipts(db, new Returns(db, stock, clock), clock), rules: () => ({ tolerance: 1000, overdueDays: 14 }), canRead: (p) => p === 'shopee', now: clock };
  pan = goods.save({ sku: 'CHAO', name: 'Chảo' });
  stock.open([{ goodsId: pan, sellable: 10 }]);
  now += 1000;
});

test('an order goes from placed to paid, and a date is there only when something states it', () => {
  expect(orderStory(d, shop, 'none')).toBeNull();
  order('A', 'to_ship');
  expect(steps('A')).toEqual(['placed+@', 'sent-', 'delivered-', 'paid-']);
  expect(story('A')).toMatchObject({ stock: { state: 'held', lines: [{ name: 'Chảo', quantity: 2 }] }, money: { state: 'later' }, back: { state: 'none' }, tracked: false });
  order('A', 'shipping');
  expect(steps('A')).toEqual(['placed+@', 'sent+', 'delivered-', 'paid-']);
  expect(story('A')).toMatchObject({ stock: { state: 'taken', lines: [{ name: 'Chảo', quantity: 2 }] }, money: { state: 'later' }, tracked: true });
  const deliveredAt = iso();
  order('A', 'completed', { deliveredAt });
  expect(steps('A')).toEqual(['placed+@', 'sent+', 'delivered+@', 'paid-']);
  expect(story('A').money).toEqual({ state: 'unknown', paid: null, at: null, dueAt: iso(now + 14 * DAY) });
  const reads = new SettlementReads(db, () => new Date(now));
  reads.record(shop, [{ platformOrderId: 'A', lines: [] }]);
  expect(story('A').money).toMatchObject({ state: 'waiting', at: iso() });
  now += DAY;
  reads.record(shop, [{ platformOrderId: 'A', lines: [{ platformOrderId: 'A', settledAt: iso(), naturalKey: readKey('A'), gross: 200_000, refund: 0, commission: 30_000, net: 170_000 }] }]);
  expect(steps('A').at(-1)).toBe('paid+@');
  expect(story('A').money).toEqual({ state: 'paid', paid: 170_000, at: iso(), dueAt: null });
});

test('a cancelled order ends there; one that had left should come back, and says where the goods are', () => {
  order('A', 'cancelled');
  expect([steps('A'), story('A').back.state, story('A').stock.state]).toEqual([['placed+@', 'cancelled+'], 'none', 'none']);
  order('B', 'shipping');
  order('B', 'cancelled');
  expect([steps('B'), story('B').back.state]).toEqual([['placed+@', 'sent+', 'cancelled+'], 'unknown']);
  back('B', { kind: 'failed_delivery' });
  expect(story('B').back.state).toBe('coming');
  now += DAY;
  back('B', { kind: 'failed_delivery', goodsBackAt: iso() });
  expect(story('B').back).toEqual({ state: 'said_back', at: iso(), outcome: null });
  d.receipts.mark(shop, 'B', 'damaged');
  expect(story('B').back).toEqual({ state: 'received', at: iso(), outcome: 'damaged' });
});

test('a return that is not decided, or was withdrawn, is not goods on their way', () => {
  order('A', 'completed');
  back('A', { stage: 'review', goodsMoving: false });
  expect(story('A').back.state).toBe('open');
  back('A', { stage: 'withdrawn', stageRaw: 'x', goodsMoving: false });
  expect(story('A').back.state).toBe('none');
  order('A', 'return_refund', { deliveredAt: iso() });
  expect(steps('A')).toEqual(['placed+@', 'sent+', 'delivered+@', 'returned+']);
});

test('what can’t be known is said, never passed off as fine', () => {
  order('T', 'completed', {}, tiktok);
  expect(story('T', tiktok)).toMatchObject({ back: { state: 'unread' }, money: { state: 'unknown' }, tracked: false });
  order('U', 'shipping', { items: [{ name: 'Lạ', quantity: 1, price: 1 }] });
  expect(story('U').stock).toEqual({ state: 'none', lines: [], unlinked: true });
  order('OLD', 'completed', { createdAt: iso(START - 9 * DAY) });
  expect(story('OLD').stock.state).toBe('before');
  order('X', 'other');
  expect(steps('X')).toEqual(['placed+@', 'closed+']);
});
