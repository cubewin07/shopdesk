import { beforeEach, describe, expect, test } from 'vitest';
import { CashBook } from '../cash/cash-book';
import { EventBus } from '../events';
import { CostPricesStore } from '../finance/cost-prices-store';
import { ALWAYS } from '../finance/types';
import { Settings } from '../settings';
import { GoodsStore } from '../stock/goods-store';
import { LinksStore } from '../stock/links-store';
import { Stock } from '../stock/stock';
import { openDb, type Database } from '../store/db';
import { Parties } from './parties';
import { Purchases } from './purchases';

let now: number;
let db: Database;
let goods: GoodsStore;
let stock: Stock;
let cash: CashBook;
let parties: Parties;
let prices: CostPricesStore;
let purchases: Purchases;
let supplier: string;
let pan: string;
let pot: string;
const DAY = 86_400_000;
const debt = (id = supplier) => parties.get(id).debt;
const onHand = (id: string) => stock.levels().find((l) => l.goodsId === id)!.onHand;
const costNow = (sku: string) => prices.all().find((c) => c.sku === sku)?.cost ?? null;
const buy = (over: object = {}) => purchases.save({ supplierId: supplier, lines: [{ goodsId: pan, quantity: 10, price: 100_000 }], ...over });

beforeEach(() => {
  now = Date.parse('2027-01-02T03:00:00.000Z');
  const clock = () => new Date(now);
  db = openDb(':memory:');
  goods = new GoodsStore(db, clock);
  stock = new Stock({ db, settings: new Settings(db, new EventBus()), goods, links: new LinksStore(db, clock), now: clock });
  cash = new CashBook(db, clock);
  parties = new Parties(db, cash, clock);
  prices = new CostPricesStore(db, clock);
  purchases = new Purchases({ db, goods, stock, parties, prices, now: clock });
  supplier = parties.save({ kind: 'supplier', name: 'Xưởng Nhôm' });
  pan = goods.save({ sku: 'CHAO', name: 'Chảo' });
  pot = goods.save({ sku: 'NOI', name: 'Nồi' });
  stock.open([{ goodsId: pan, sellable: 10 }]);
});

describe('parties', () => {
  test('are saved, changed and numbered', () => {
    const c = parties.save({ kind: 'customer', name: 'Cô Hoa', phone: '09' });
    expect(parties.get(c)).toMatchObject({ code: 'KH0001', phone: '09', debt: 0 });
    parties.save({ kind: 'customer', name: 'Cô Hoa Mới' }, c);
    expect(parties.all('customer')).toMatchObject([{ code: 'KH0001', name: 'Cô Hoa Mới' }]);
    expect(() => parties.save({ kind: 'supplier', name: 'x' }, c)).toThrow();
    expect(() => parties.save({ kind: 'customer', code: 'KH0001', name: 'khác' })).toThrow();
  });

  test('a debt is always the sum of its lines, and a payment moves the money', () => {
    parties.setDebt(supplier, 500_000, 'opening');
    parties.pay(supplier, { account: 'bank', amount: 200_000 }, 'chuyển khoản');
    const customer = parties.save({ kind: 'customer', name: 'Đại lý' });
    parties.setDebt(customer, 90_000, 'opening');
    parties.pay(customer, { account: 'cash', amount: 100_000 });
    expect([debt(), debt(customer)]).toEqual([300_000, -10_000]);
    expect(parties.entries(supplier).map((e) => [e.kind, e.amount, e.after])).toEqual([['payment', -200_000, 300_000], ['opening', 500_000, 500_000]]);
    expect([cash.balance('bank'), cash.balance('cash')]).toEqual([-200_000, 100_000]);
    parties.setDebt(supplier, 500_000, 'opening');
    expect(debt()).toBe(500_000);
    expect(() => parties.pay(supplier, { account: 'cash', amount: 0 })).toThrow();
  });
});

describe('purchases', () => {
  test('a draft changes nothing; receiving adds stock, debt and a part payment', () => {
    const id = buy();
    expect([id, onHand(pan), debt()]).toEqual(['NH0001', 10, 0]);
    purchases.save({ supplierId: supplier, lines: [{ goodsId: pan, quantity: 20, price: 90_000 }, { goodsId: pot, quantity: 2, price: 50_000 }], discount: 100_000 }, id);
    purchases.receive(id, { account: 'cash', amount: 800_000 });
    expect([onHand(pan), onHand(pot), debt()]).toEqual([30, 2, 1_000_000]);
    expect(cash.balance('cash')).toBe(-800_000);
    expect(purchases.get(id)).toMatchObject({ status: 'received', total: 1_800_000 });
    expect(() => purchases.receive(id)).toThrow('not draft');
    expect(() => purchases.save({ supplierId: supplier, lines: [{ goodsId: pan, quantity: 1, price: 1 }] }, id)).toThrow('not draft');
  });

  test('the cost price is a moving average with discount and freight shared by value', () => {
    prices.add([{ sku: 'CHAO', name: 'Chảo', cost: 80_000, appliesFrom: ALWAYS }], 'file');
    purchases.receive(buy({ lines: [{ goodsId: pan, quantity: 10, price: 90_000 }, { goodsId: pot, quantity: 10, price: 10_000 }], extraCost: 100_000, discount: 50_000 }));
    // 10 at 80k, 10 at 90k + 9k - 4.5k; the freight isn't owed to the supplier
    expect([costNow('CHAO'), costNow('NOI'), debt()]).toEqual([87_250, 10_500, 950_000]);
    expect(prices.all().filter((c) => c.sku === 'CHAO').map((c) => c.appliesFrom)).toEqual(['2027-01-02', ALWAYS]);
  });

  test('goods without a known cost, or below 0, take the new one', () => {
    purchases.receive(buy());
    expect(costNow('CHAO')).toBe(100_000);
    stock.change(pan, -25, 'adjust');
    purchases.receive(buy({ lines: [{ goodsId: pan, quantity: 5, price: 60_000 }] }));
    expect(costNow('CHAO')).toBe(60_000);
  });

  test('cancelling undoes stock, debt and the cost price, and leaves a payment with the supplier', () => {
    prices.add([{ sku: 'CHAO', name: 'Chảo', cost: 80_000, appliesFrom: ALWAYS }], 'file');
    const first = buy();
    purchases.receive(first);
    const second = buy({ lines: [{ goodsId: pan, quantity: 10, price: 30_000 }] });
    purchases.receive(second, { account: 'bank', amount: 100_000 });
    expect(costNow('CHAO')).toBe(70_000);
    purchases.cancel(second);
    expect([onHand(pan), debt(), costNow('CHAO')]).toEqual([20, 900_000, 90_000]);
    purchases.cancel(first);
    expect([onHand(pan), debt(), costNow('CHAO')]).toEqual([10, -100_000, 80_000]);
    expect(() => purchases.cancel(first)).toThrow('cancelled');
  });

  test('a price typed since stands when a purchase is cancelled', () => {
    const id = buy();
    purchases.receive(id);
    prices.add([{ sku: 'CHAO', name: 'Chảo', cost: 77_000, appliesFrom: '2027-01-02' }], 'manual');
    purchases.cancel(id);
    expect(costNow('CHAO')).toBe(77_000);
  });

  test('goods sent back lower stock and debt, piece by piece to exactly 0', () => {
    const id = buy({ lines: [{ goodsId: pan, quantity: 3, price: 33_333 }], discount: 10_000 });
    purchases.receive(id);
    purchases.giveBack(id, [{ goodsId: pan, quantity: 1 }]);
    expect(onHand(pan)).toBe(12);
    expect(() => purchases.giveBack(id, [{ goodsId: pan, quantity: 3 }])).toThrow('more than was bought');
    purchases.giveBack(id, [{ goodsId: pan, quantity: 2 }]);
    expect([onHand(pan), debt()]).toEqual([10, 0]);
    purchases.cancel(id);
    expect([onHand(pan), debt()]).toEqual([10, 0]);
  });

  test('what makes no sense is refused', () => {
    const combo = goods.save({ sku: 'BO', name: 'Bộ' });
    goods.setParts(combo, [{ goodsId: pan, quantity: 1 }]);
    const customer = parties.save({ kind: 'customer', name: 'x' });
    for (const bad of [{ lines: [] }, { discount: 1_000_001 }, { lines: [{ goodsId: combo, quantity: 1, price: 1 }] }, { supplierId: customer }, { lines: [{ goodsId: pan, quantity: 1, price: 1 }, { goodsId: pan, quantity: 1, price: 1 }] }])
      expect(() => buy(bad)).toThrow();
    expect(purchases.all()).toEqual([]);
  });
});

test('a gift of goods at no price can be received', () => {
  now += DAY;
  purchases.receive(buy({ lines: [{ goodsId: pot, quantity: 4, price: 0 }], extraCost: 40_000 }));
  expect([onHand(pot), debt(), costNow('NOI')]).toEqual([4, 0, 10_000]);
});
