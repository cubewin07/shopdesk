import { beforeEach, describe, expect, test } from 'vitest';
import type { OrderStatus, PlatformReturn } from '../../connectors/types';
import { EventBus } from '../events';
import { BankStore } from '../finance/bank-store';
import { readKey, SettlementReads } from '../finance/settlement-reads';
import { SettlementsStore } from '../finance/settlements-store';
import type { Charge, SettlementInput } from '../finance/types';
import { OrdersStore } from '../orders/orders-store';
import { Reconcile } from '../reconcile/reconcile';
import { Settings } from '../settings';
import { GoodsStore } from '../stock/goods-store';
import { LinksStore } from '../stock/links-store';
import { Returns } from '../stock/returns';
import { Stock } from '../stock/stock';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { Cases } from './cases';
import { Receipts } from './receipts';
import { ReturnsStore } from './returns-store';
import { Tracking } from './tracking';

const DAY = 86_400_000;
let now: number;
let db: Database;
let shop: string;
let returns: ReturnsStore;
let reads: SettlementReads;
let receipts: Receipts;
let tracking: Tracking;
const iso = (t: number) => new Date(t).toISOString();
const later = (days: number) => (now += days * DAY);

beforeEach(() => {
  now = Date.parse('2026-12-10T05:00:00.000Z');
  const clock = () => new Date(now);
  db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'Bếp Thử' }).id;
  returns = new ReturnsStore(db, clock);
  reads = new SettlementReads(db, clock);
  const settlements = new SettlementsStore(db, clock);
  const goods = new GoodsStore(db, clock);
  const stock = new Stock({ db, settings: new Settings(db, new EventBus()), goods, links: new LinksStore(db, clock), now: clock });
  receipts = new Receipts(db, new Returns(db, stock, clock), clock);
  const rules = () => ({ tolerance: 1_000, overdueDays: 14 });
  const reconcile = new Reconcile({ db, settlements, bank: new BankStore(db, clock), rules, now: clock });
  tracking = new Tracking({ db, returns, settlements, reconcile, receipts, cases: new Cases(db, clock), rules, canRead: (p) => p === 'shopee', now: clock });
  returns.record(shop, [], { full: true, complete: true });
});

const order = (id: string, status: OrderStatus = 'completed', in_ = shop) =>
  new OrdersStore(db).upsert(in_, { platformOrderId: id, buyerId: '', status, platformStatus: '', total: 200_000, currency: 'VND', items: [{ name: 'Nồi', variant: '20cm', quantity: 2, price: 100_000 }], createdAt: iso(now), updatedAt: iso(now) });
const back = (id: string, over: Partial<PlatformReturn> = {}) =>
  returns.record(shop, [{ key: `return|${id}`, kind: 'return', platformOrderId: id, code: 'R', stage: 'refunded', stageRaw: String(over.stage), hint: '', reason: 'Hàng lỗi', solution: '', refund: 200_000, compensation: null, delivered: true, goodsMoving: false, goodsBackAt: iso(now), replyBy: null, items: [{ name: 'Nồi', variant: '20cm', quantity: 2, returned: 2 }], ...over }], { full: false, complete: true });

const FEES: Charge[] = [{ part: 'commission', name: 'COMMISSION_FEE', label: 'Phí cố định', amount: -20_000 }, { part: 'affiliate', name: 'AMS', label: 'Hoa hồng', amount: -12_000 }];
const line = (id: string, charges: Charge[], change?: string): SettlementInput => {
  const of = (part: Charge['part']) => charges.filter((c) => c.part === part).reduce((n, c) => n + c.amount, 0);
  return { platformOrderId: id, settledAt: iso(now), naturalKey: readKey(id, change), ...(change ? {} : { gross: of('gross') }), refund: 0 - of('refund'), commission: 0 - of('commission'), affiliate: 0 - of('affiliate'), otherFee: 0 - of('otherFee'), net: charges.reduce((n, c) => n + c.amount, 0), charges };
};
const PRICE: Charge = { part: 'gross', name: 'PRODUCT_PRICE', label: 'Giá', amount: 200_000 };
const REFUND: Charge = { part: 'refund', name: 'REFUND_AMOUNT', label: 'Hoàn lại', amount: -200_000 };
const given = (c: Charge): Charge => ({ ...c, amount: -c.amount });
const pay = (id: string) => reads.record(shop, [{ platformOrderId: id, lines: [line(id, [PRICE, ...FEES])] }]);
const takeBack = (id: string, charges: Charge[], n = '1') => reads.record(shop, [{ platformOrderId: id, lines: [line(id, charges, `${n}|0`)] }]);
const tabs = () => {
  const { orders } = tracking.page();
  return Object.fromEntries(Object.entries(orders).map(([k, v]) => [k, v.map((o) => o.platformOrderId)]));
};

/** Paid, returned, taken back, and the affiliate's commission kept. */
const keptCommission = (id = 'A') => {
  order(id);
  later(1);
  pay(id);
  later(4);
  back(id);
  later(0.01);
  takeBack(id, [REFUND, given(FEES[0]!)]);
  receipts.mark(shop, id, 'good');
};

describe('from shipped to money in hand', () => {
  test('one order goes through the tabs', () => {
    order('A', 'to_ship');
    expect(tabs()).toEqual({ todo: [], returning: [], awaiting: [], done: [] });
    later(0.1);
    order('A', 'shipping');
    expect(tabs()).toMatchObject({ awaiting: ['A'] });
    later(1);
    order('A', 'completed');
    expect(tracking.page()).toMatchObject({ counts: { awaiting: 1 }, moneyUnread: 1 });
    later(2);
    order('A', 'completed');
    pay('A');
    expect(tabs()).toMatchObject({ awaiting: [], done: ['A'] });
    later(3);
    back('A', { stage: 'coming', goodsBackAt: null });
    expect(tabs()).toMatchObject({ returning: ['A'], done: [] });
    later(1);
    back('A');
    later(0.01);
    takeBack('A', [REFUND, ...FEES.map(given)]);
    expect(tracking.page().orders.returning).toMatchObject([{ stage: 'to_check', awaitsGoods: true }]);
    later(3);
    expect(tracking.page().orders.todo).toMatchObject([{ problems: [{ kind: 'goods_not_received', amount: 200_000 }] }]);
    receipts.mark(shop, 'A', 'good');
    expect(tracking.page().orders.done).toMatchObject([{ platformOrderId: 'A', stage: 'watching', problems: [], paid: 0 }]);
  });

  test('a withdrawn return, after which nothing else happens, asks for nothing', () => {
    order('A');
    pay('A');
    back('A', { stage: 'coming', goodsBackAt: null });
    later(1);
    back('A', { stage: 'withdrawn', goodsBackAt: null });
    expect(tracking.page().orders.done).toMatchObject([{ platformOrderId: 'A', undecided: [], awaitsGoods: false }]);
  });

  test("a return of an order ShopDesk doesn't have is followed too", () => {
    back('OLD', { goodsBackAt: null });
    expect(tracking.page().orders.todo).toMatchObject([{ platformOrderId: 'OLD', status: null, what: '2 × Nồi (20cm)', problems: [{ kind: 'refunded_no_goods' }] }]);
  });

  test('an order cancelled before it cost anything is not listed', () => {
    order('A', 'cancelled');
    expect(tabs()).toEqual({ todo: [], returning: [], awaiting: [], done: [] });
  });
});

describe('what the owner does about a problem', () => {
  test('claimed: out of the way until the money is there, and then done by itself', () => {
    keptCommission();
    expect(tracking.page().orders.todo).toMatchObject([{ problems: [{ kind: 'kept_charge', amount: 12_000, label: 'Hoa hồng' }] }]);
    tracking.settle(shop, 'A', 'claimed', 'đã gửi');
    expect(tracking.page().orders.returning).toMatchObject([{ platformOrderId: 'A', problems: [], settled: [{ kind: 'kept_charge' }], case: { state: 'claimed', note: 'đã gửi', recovered: 0 } }]);
    later(2);
    takeBack('A', [given(FEES[1]!)], '2');
    expect(tracking.page().orders.done).toMatchObject([{ platformOrderId: 'A', settled: [], case: { state: 'claimed', recovered: 12_000 } }]);
  });

  test('accepted: summed by shop, month and reason', () => {
    keptCommission('A');
    keptCommission('B');
    tracking.settle(shop, 'A', 'accepted');
    tracking.settle(shop, 'B', 'accepted');
    const page = tracking.page();
    expect(page.orders.done.map((o) => o.platformOrderId).toSorted()).toEqual(['A', 'B']);
    expect(page.lost).toEqual([{ shopId: shop, month: '2026-12', kind: 'kept_charge', label: 'Hoa hồng', orders: 2, amount: 24_000 }]);
    expect(tracking.page({ month: '2026-11' }).lost).toEqual([]);
  });

  test('a loss accepted, and then another deduction: the order comes back with only the new one', () => {
    keptCommission();
    tracking.settle(shop, 'A', 'accepted');
    later(2);
    takeBack('A', [{ part: 'otherFee', name: 'ADJUSTMENT', label: 'Chương trình thử', amount: -43_000 }], '2');
    expect(tracking.page().orders.todo).toMatchObject([{ platformOrderId: 'A', problems: [{ label: 'Chương trình thử', amount: 43_000 }], settled: [{ label: 'Hoa hồng' }] }]);
  });

  test('the same deduction once more after the first was let go is a new one, and both count as lost', () => {
    const again: Charge[] = [{ part: 'otherFee', name: 'ADJUSTMENT', label: 'Chương trình thử', amount: -20_000 }];
    order('A');
    pay('A');
    later(2);
    takeBack('A', again, '1');
    tracking.settle(shop, 'A', 'accepted');
    later(2);
    takeBack('A', again, '2');
    expect(tracking.page().orders.todo).toMatchObject([{ platformOrderId: 'A', problems: [{ kind: 'later_charge', amount: 20_000 }], settled: [{ kind: 'later_charge', amount: 20_000 }] }]);
    tracking.settle(shop, 'A', 'accepted');
    expect(tabs()).toMatchObject({ todo: [], done: ['A'] });
    expect(tracking.page().lost).toMatchObject([{ kind: 'later_charge', orders: 1, amount: 40_000 }]);
  });

  test('two returns of one order with a deadline each: letting them go covers both', () => {
    order('A');
    pay('A');
    back('A', { stage: 'review', goodsBackAt: null, replyBy: iso(now + DAY) });
    back('A', { key: 'return|A2', stage: 'review', goodsBackAt: null, replyBy: iso(now + 2 * DAY) });
    tracking.settle(shop, 'A', 'accepted');
    expect(tabs()).toMatchObject({ todo: [], done: ['A'] });
  });

  test('a claim never hides that Shopee still waits for an answer', () => {
    keptCommission();
    back('A', { stage: 'review', goodsBackAt: null, replyBy: iso(now + DAY) });
    tracking.settle(shop, 'A', 'claimed');
    expect(tracking.page().orders.todo).toMatchObject([{ platformOrderId: 'A', problems: [{ kind: 'reply_due' }], replyBy: iso(now + DAY) }]);
    // Letting it go is another matter: then nobody answers.
    tracking.settle(shop, 'A', 'accepted');
    expect(tabs()).toMatchObject({ done: ['A'] });
  });

  test('undone, it needs doing again; an order without a problem cannot be claimed', () => {
    keptCommission();
    tracking.settle(shop, 'A', 'accepted');
    tracking.settle(shop, 'A', null);
    expect(tabs()).toMatchObject({ todo: ['A'] });
    order('B');
    pay('B');
    expect(() => tracking.settle(shop, 'B', 'claimed')).toThrow('nothing is wrong');
  });
});

describe('the page', () => {
  test('the soonest deadline first, then the most money', () => {
    keptCommission('SMALL');
    order('LATE');
    pay('LATE');
    back('LATE', { stage: 'review', goodsBackAt: null, replyBy: iso(now + 2 * DAY) });
    order('SOON');
    pay('SOON');
    back('SOON', { stage: 'review', goodsBackAt: null, replyBy: iso(now + DAY) });
    back('LARGE', { goodsBackAt: null });
    expect(tabs().todo).toEqual(['SOON', 'LATE', 'LARGE', 'SMALL']);
    expect(tracking.todo().map((o) => o.platformOrderId)).toEqual(['SOON', 'LATE', 'LARGE', 'SMALL']);
  });

  test('says which shops are not checked, and since when each was read', () => {
    const tiktok = new ShopsRepo(db).create({ platform: 'tiktok', displayName: 'T' }).id;
    const unread = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'U' }).id;
    order('T1', 'completed', tiktok);
    const page = tracking.page();
    expect(page.unchecked).toEqual([tiktok]);
    expect(page.shops).toMatchObject([{ shopId: shop, readAt: iso(now) }, { shopId: unread, readAt: null }]);
    expect(page.counts).toEqual({ todo: 0, returning: 0, awaiting: 0, done: 0 });
  });

  test('says how many orders it has not asked Shopee about, also before they are late', () => {
    order('A');
    order('B');
    order('C', 'shipping');
    reads.record(shop, [{ platformOrderId: 'B', lines: [] }]);
    expect(tracking.page()).toMatchObject({ counts: { awaiting: 3 }, moneyUnread: 1 });
  });

  test('a month hides other orders, never what needs doing', () => {
    keptCommission('A');
    order('B');
    pay('B');
    expect(tracking.page({ month: '2026-11' }).counts).toEqual({ todo: 1, returning: 0, awaiting: 0, done: 0 });
    expect(tracking.page({ month: '2026-12' }).counts).toMatchObject({ todo: 1, done: 1 });
  });

  test('a long list is cut, but never what needs doing', () => {
    for (const id of ['A', 'B']) back(id, { goodsBackAt: null });
    for (const id of ['C', 'D']) {
      order(id);
      pay(id);
    }
    const { orders } = tracking.page({}, 1);
    expect([orders.todo.length, orders.done.length]).toEqual([2, 1]);
  });

  test('one order with everything known about it', () => {
    keptCommission();
    const o = tracking.order(shop, 'A')!;
    expect(o.returns).toHaveLength(1);
    expect(o.charges.map((c) => c.amount)).toEqual([200_000, -20_000, -12_000, -200_000, 20_000]);
    expect(o).toMatchObject({ paid: -12_000, receipt: { outcome: 'good' }, sales: 200_000 });
    expect(tracking.order(shop, 'KHONG')).toBeNull();
  });
});
