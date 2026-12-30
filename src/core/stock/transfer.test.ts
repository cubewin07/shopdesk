import { beforeEach, expect, test } from 'vitest';
import { AuditLog } from '../audit';
import { EventBus } from '../events';
import { CostPricesStore } from '../finance/cost-prices-store';
import { ALWAYS } from '../finance/types';
import { OrdersStore } from '../orders/orders-store';
import { Settings } from '../settings';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { CashBook } from '../cash/cash-book';
import { Parties } from '../trade/parties';
import { GoodsStore } from './goods-store';
import { LinksStore } from './links-store';
import { Stock } from './stock';
import { Transfer } from './transfer';

let db: Database;
let goods: GoodsStore;
let links: LinksStore;
let stock: Stock;
let transfer: Transfer;
let parties: Parties;
let shopId: string;
let now: number;

const pan = { sku: 'CHAO', name: 'Chảo 24cm', unit: 'Cái', barcode: '893', cost: 80_000, prices: { 'Giá sỉ': 110_000, 'Giá lẻ': 0 }, sellable: 7, onHand: 9 };
const lid = { sku: 'NAP', name: 'Nắp 24cm', sellable: 3, onHand: 3, cost: 20_000 };
const set = { sku: 'CHAO+NAP', name: 'Chảo kèm nắp', sellable: 3, onHand: 3, parts: [{ sku: 'chao', quantity: 1 }, { sku: 'NAP', quantity: 1 }] };
const file = (over: object = {}) => ({ format: 'shopdesk-transfer', version: 1, from: 'Sapo', takenAt: '2026-12-31T14:00:00.000Z', goods: [set, pan, lid], parties: [{ kind: 'supplier', code: 'S1', name: 'Xưởng', debt: 500_000 }, { kind: 'customer', code: 'K1', name: 'Đại lý', debt: -20_000 }], links: [{ shopId, name: 'Chảo xịn', variant: '24cm', sku: 'CHAO' }, { shopId: 'gone', name: 'x', sku: 'CHAO' }, { shopId, name: 'y', sku: 'KHONG-CO' }], ...over });
const levels = () => Object.fromEntries(stock.levels().map((l) => [goods.all().find((g) => g.id === l.goodsId)!.sku, [l.onHand, l.held, l.sellable]]));
const openOrder = () =>
  new OrdersStore(db).upsert(shopId, { platformOrderId: 'A', buyerId: '', status: 'to_ship', platformStatus: '', total: 1, currency: 'VND', items: [{ name: 'Chảo xịn', variant: '24cm', quantity: 2, price: 1 }], createdAt: '2026-12-31T10:00:00.000Z', updatedAt: '2026-12-31T10:00:00.000Z' });

beforeEach(() => {
  now = Date.parse('2026-12-31T15:00:00.000Z');
  const clock = () => new Date(now);
  db = openDb(':memory:');
  shopId = new ShopsRepo(db).create({ platform: 'tiktok', displayName: 'Bếp Thử' }).id;
  goods = new GoodsStore(db, clock);
  links = new LinksStore(db, clock);
  const bus = new EventBus();
  stock = new Stock({ db, settings: new Settings(db, bus), goods, links, now: clock });
  parties = new Parties(db, new CashBook(db, clock), clock);
  transfer = new Transfer({ db, goods, links, stock, parties, audit: new AuditLog(db), bus });
});

test('a preview says what will happen and changes nothing', () => {
  openOrder();
  const p = transfer.preview(file());
  expect(p).toEqual({ from: 'Sapo', takenAt: '2026-12-31T14:00:00.000Z', goods: 3, combos: 1, stocked: 2, sellable: 10, onHand: 12, held: 2, links: 1, linksLeftOut: 2, costs: 2, suppliers: 1, customers: 1, payable: 500_000, receivable: -20_000, differs: [], again: false });
  expect([goods.all(), links.all(), stock.openedAt()]).toEqual([[], [], null]);
  expect(transfer.run(file())).toEqual(p);
});

test('stock, prices, costs and links start as the file says; open orders are held back', () => {
  openOrder();
  transfer.run(file());
  expect(levels()).toEqual({ CHAO: [9, 2, 7], NAP: [3, 0, 3], 'CHAO+NAP': [3, 0, 3] });
  expect(goods.priceLists().map((l) => l.name)).toContain('Giá sỉ');
  expect(goods.prices()).toMatchObject([{ price: 110_000 }]);
  expect(new CostPricesStore(db).all().map((c) => [c.sku, c.cost, c.appliesFrom])).toEqual(expect.arrayContaining([['CHAO', 80_000, ALWAYS], ['NAP', 20_000, ALWAYS]]));
});

test('orders the two systems see differently are named', () => {
  expect(transfer.preview(file()).differs).toEqual([{ sku: 'CHAO', name: 'Chảo 24cm', theirs: 9, ours: 7 }]);
});

test('debts are what the last file says', () => {
  transfer.run(file());
  const s1 = parties.idOfCode('supplier', 'S1')!;
  parties.pay(s1, { account: 'cash', amount: 100_000 });
  transfer.run(file({ parties: [{ kind: 'supplier', code: 'S1', name: 'Xưởng', debt: 450_000 }] }));
  expect([parties.get(s1).debt, parties.all('customer')[0]!.debt]).toEqual([450_000, -20_000]);
});

test('the final file replaces an earlier one; what the owner said meanwhile stands', () => {
  transfer.run(file());
  new CostPricesStore(db).add([{ sku: 'NAP', name: 'Nắp 24cm', cost: 25_000, appliesFrom: ALWAYS }], 'manual');
  const napId = goods.idOfSku('NAP')!;
  links.set(shopId, { name: 'Chảo xịn', variant: '24cm' }, napId, 'owner');
  now += 86_400_000;
  expect(transfer.run(file({ goods: [{ ...set, sellable: 1 }, { ...pan, sellable: 5, onHand: 5 }, { ...lid, sellable: 1, onHand: 1 }] })).again).toBe(true);
  expect(levels()).toEqual({ CHAO: [5, 0, 5], NAP: [1, 0, 1], 'CHAO+NAP': [1, 0, 1] });
  expect(new CostPricesStore(db).all().find((c) => c.sku === 'NAP')!.cost).toBe(25_000);
  expect(links.all()).toMatchObject([{ goodsId: napId }]);
});

test('an order placed after the file was made is not in its numbers', () => {
  new OrdersStore(db).upsert(shopId, { platformOrderId: 'B', buyerId: '', status: 'to_ship', platformStatus: '', total: 1, currency: 'VND', items: [{ name: 'Chảo xịn', variant: '24cm', quantity: 2, price: 1 }], createdAt: '2026-12-31T14:30:00.000Z', updatedAt: '2026-12-31T14:30:00.000Z' });
  transfer.run(file());
  expect(levels()['CHAO']).toEqual([7, 2, 5]);
  expect(() => transfer.run(file({ takenAt: '2027-01-02T00:00:00.000Z' }))).toThrow('future');
});

test('goods that became a combo keep no stock of their own', () => {
  transfer.run(file({ goods: [{ ...set, parts: [] }, pan, lid] }));
  expect(levels()['CHAO+NAP']).toEqual([3, 0, 3]);
  transfer.run(file({ goods: [{ ...set, sellable: 7 }, { ...pan, sellable: 2 }, lid] }));
  expect(levels()['CHAO+NAP']).toEqual([2, 0, 2]);
});

test('a file that makes no sense changes nothing', () => {
  expect(() => transfer.run(file({ goods: [pan, { ...pan, name: 'khác' }] }))).toThrow('two goods share an SKU');
  expect(() => transfer.run(file({ goods: [set, pan] }))).toThrow('NAP');
  expect(() => transfer.run({ goods: [] })).toThrow();
  expect(goods.all()).toEqual([]);
});
