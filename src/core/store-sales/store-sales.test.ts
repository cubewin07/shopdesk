import { beforeEach, describe, expect, test } from 'vitest';
import { AuditLog } from '../audit';
import { EventBus, type AppEvent } from '../events';
import { Finance } from '../finance/finance';
import { CostPricesStore } from '../finance/cost-prices-store';
import { OrdersStore } from '../orders/orders-store';
import { ProductsStore } from '../orders/products-store';
import { UnusualOrders } from '../orders/unusual-orders';
import { Settings } from '../settings';
import { Overview, type OverviewQuery } from '../stats/overview';
import { ShopSyncStore } from '../stats/shop-sync-store';
import { UNKNOWN_SOURCES } from '../stats/sources';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { CashBook } from '../cash/cash-book';
import { Parties } from '../trade/parties';
import { StoreSales } from './store-sales';
import type { SaleInput } from './types';

// 22/12 15:00 in Vietnam
let now: number;
const DAY = 86_400_000;
let db: Database;
let repo: ShopsRepo;
let orders: OrdersStore;
let products: ProductsStore;
let store: StoreSales;
let cash: CashBook;
let parties: Parties;
let audit: AuditLog;
let events: AppEvent['type'][];

const pan = { name: 'Chảo vân đá', variant: '24cm', quantity: 2, price: 150_000 };
const sale = (over: Partial<SaleInput> = {}): SaleInput => ({ items: [pan], discount: 0, payment: 'cash', soldAt: new Date(now).toISOString(), ...over });
const shopId = () => repo.store()!.id;
const stockOf = (name: string, variant = '') => store.stock().find((g) => g.name === name && g.variant === variant)?.stock;
const log = () => audit.recent(20).map((e) => [e.action, e.details]);

beforeEach(() => {
  now = Date.parse('2026-12-22T08:00:00.000Z');
  db = openDb(':memory:');
  repo = new ShopsRepo(db);
  orders = new OrdersStore(db);
  products = new ProductsStore(db);
  cash = new CashBook(db, () => new Date(now));
  parties = new Parties(db, cash, () => new Date(now));
  audit = new AuditLog(db, (id) => repo.platformOf(id));
  const bus = new EventBus();
  events = [];
  bus.onAny((e) => events.push(e.type));
  store = new StoreSales({ cash, parties, db, repo, orders, products, audit, bus, now: () => new Date(now) });
});

describe('a sale', () => {
  test('is an order like any other; the first one opens the store', () => {
    expect(repo.store()).toBeNull();
    const s = store.record(sale({ discount: 20_000, customer: ' Cô Hoa ', payment: 'transfer', note: 'giao tận nhà' }));
    expect(s).toMatchObject({ id: 'CH0001', total: 280_000, discount: 20_000, payment: 'transfer', customer: 'Cô Hoa', note: 'giao tận nhà', cancelled: false, items: [pan] });
    expect(store.get('CH0001')).toEqual(s);
    expect(orders.page({ search: 'co hoa' }).orders).toMatchObject([{ shopId: shopId(), platformOrderId: 'CH0001', status: 'completed', total: 280_000, buyerName: 'Cô Hoa', createdAt: s.soldAt, conversationId: null }]);
    expect(events).toEqual(['shop.added', 'orders.synced']);
    expect(store.record(sale()).id).toBe('CH0002');
    expect(events).toEqual(['shop.added', 'orders.synced', 'orders.synced']);
  });

  test('never reaches Claude', () => {
    store.record(sale());
    expect(orders.list({})).toEqual([]);
    expect(repo.list()).toEqual([]);
  });

  test('is corrected and cancelled, each in Nhật ký with what was there, without the customer', () => {
    const is = { items: [pan], discount: 0, payment: 'cash', soldAt: new Date(now).toISOString() };
    store.record(sale({ customer: 'Cô Hoa' }));
    now += 60_000;
    const next = { ...sale({ items: [{ ...pan, quantity: 1 }], soldAt: is.soldAt }), payment: 'card' as const };
    expect(store.change('CH0001', next)).toMatchObject({ total: 150_000, payment: 'card', cancelled: false });
    expect(store.get('CH0001')!.customer).toBeUndefined();
    expect(orders.page({ search: 'hoa' }).orders).toEqual([]);
    expect(store.cancel('CH0001')).toMatchObject({ cancelled: true });
    expect(orders.get(shopId(), 'CH0001')!.status).toBe('cancelled');
    expect(() => store.cancel('CH0001')).toThrow('cancelled');
    expect(() => store.change('CH0001', next)).toThrow('cancelled');
    expect(() => store.change('CH0009', next)).toThrow('unknown sale');
    const was = { items: [{ ...pan, quantity: 1 }], discount: 0, payment: 'card', soldAt: is.soldAt };
    expect(log()).toEqual([
      ['store_sale.cancelled', { sale: { id: 'CH0001', was }, platform: 'store' }],
      ['store_sale.changed', { sale: { id: 'CH0001', was: is, is: was }, platform: 'store' }],
      ['store_sale.added', { sale: { id: 'CH0001', is }, platform: 'store' }],
    ]);
  });

  test('that makes no sense is refused, and nothing is written', () => {
    for (const bad of [{ items: [] }, { discount: 300_001 }, { items: [{ ...pan, quantity: 0 }] }, { items: [{ ...pan, name: ' ' }] }, { soldAt: new Date(now + DAY).toISOString() }]) expect(() => store.record(sale(bad))).toThrow();
    expect(repo.store()).toBeNull();
    expect(log()).toEqual([]);
  });
});

describe('a wholesale customer', () => {
  const trade = (over: Partial<SaleInput> = {}) => sale({ customerId: parties.save({ kind: 'customer', name: 'Đại lý Hà' }), ...over });

  test('owes what isn’t paid now, VAT included; the money goes to the account it was paid to', () => {
    const s = store.record(trade({ discount: 20_000, vat: 22_400, paid: 100_000, payment: 'transfer', undelivered: true }));
    expect(s).toMatchObject({ total: 302_400, customer: 'Đại lý Hà', vat: 22_400, paid: 100_000, undelivered: true });
    expect(orders.get(shopId(), s.id)!.status).toBe('to_ship');
    expect(parties.all('customer')[0]!.debt).toBe(202_400);
    expect([cash.balance('bank'), cash.balance('cash')]).toEqual([100_000, null]);
    expect(store.trade()).toMatchObject([{ id: 'CH0001', customer: 'Đại lý Hà', total: 302_400, paid: 100_000, pieces: 2, status: 'undelivered' }]);
  });

  test('a correction moves the debt to where it belongs, a cancellation takes all of it back', () => {
    const input = trade({ paid: 0 });
    store.record(input);
    const other = parties.save({ kind: 'customer', name: 'Đại lý Nam' });
    store.change('CH0001', { ...input, customerId: other, paid: 300_000 });
    expect([parties.get(input.customerId!).debt, parties.get(other).debt, cash.balance('cash')]).toEqual([0, 0, 300_000]);
    store.change('CH0001', { ...input, customerId: other, paid: 50_000 });
    expect([parties.get(other).debt, cash.balance('cash')]).toEqual([250_000, 50_000]);
    parties.pay(other, { account: 'cash', amount: 250_000 });
    store.cancel('CH0001');
    expect([parties.get(other).debt, cash.balance('cash')]).toEqual([-250_000, 250_000]);
  });

  test('nobody owes a sale without a customer, and nobody pays too much', () => {
    expect(() => store.record(sale({ paid: 1 }))).toThrow();
    expect(() => store.record(trade({ paid: 300_001 }))).toThrow();
    expect(() => store.record(sale({ customerId: parties.save({ kind: 'supplier', name: 'x' }) }))).toThrow('unknown party');
    store.record(sale());
    expect(cash.balance('cash')).toBe(300_000);
    expect(store.trade()).toEqual([]);
  });
});

test('once the shared stock is open, the store sells from it: found by name, SKU or barcode', () => {
  const online = repo.create({ platform: 'tiktok', displayName: 'Sàn' }).id;
  const shared = [{ name: 'Chảo 24cm', variant: '', sku: 'CHAO', barcode: '8935', price: 150_000, stock: 7 }, { name: 'Nồi 20cm', variant: '', sku: 'NOI', price: 90_000, stock: 2 }];
  const s = new StoreSales({ cash, parties, db, repo, orders, products, audit, bus: new EventBus(), now: () => new Date(now), warehouse: () => shared });
  products.upsert(online, { platformProductId: '1', name: 'Chảo trên sàn', variants: [{ name: '', price: 1, stock: 1 }] });
  expect(s.goods('8935')).toEqual([shared[0]]);
  expect(s.goods('noi 20')).toEqual([shared[1]]);
  expect(s.goods('chao')).toEqual([shared[0]]);
  expect(s.goods('')).toEqual([]);
  s.record(sale({ items: [{ name: 'Nồi 20cm', sku: 'NOI', quantity: 1, price: 85_000 }] }));
  expect(s.goods('')).toEqual([shared[1]]);
});

describe('the store’s own stock', () => {
  test('goes down with a sale, follows a correction, and comes back when it is cancelled', () => {
    store.count({ name: 'Chảo vân đá', variant: '24cm', stock: 10 });
    store.record(sale({ items: [pan, { name: 'CHAO VAN DA', variant: '24 cm', quantity: 1, price: 1 }] }));
    // The same product typed without accents is the same; another spelling of its variant isn't guessed at.
    expect(stockOf('Chảo vân đá', '24cm')).toBe(8);
    store.change('CH0001', sale({ items: [{ ...pan, quantity: 5 }] }));
    expect(stockOf('Chảo vân đá', '24cm')).toBe(5);
    store.cancel('CH0001');
    expect(stockOf('Chảo vân đá', '24cm')).toBe(10);
  });

  test('is only kept for what was counted, and says when more was sold than counted', () => {
    store.record(sale());
    expect(store.stock()).toEqual([]);
    store.count({ name: 'Chảo vân đá', variant: '24cm', stock: 1 });
    store.record(sale());
    expect(store.stock()).toEqual([{ name: 'Chảo vân đá', variant: '24cm', sku: null, price: 150_000, stock: -1 }]);
    store.count({ name: 'Chảo vân đá', variant: '24cm', stock: null });
    expect(store.stock()).toEqual([]);
    expect(log().filter(([a]) => a === 'store_stock.counted')).toEqual([
      ['store_stock.counted', { stock: { item: 'Chảo vân đá (24cm)', was: -1, is: null }, platform: 'store' }],
      ['store_stock.counted', { stock: { item: 'Chảo vân đá (24cm)', was: null, is: 1 }, platform: 'store' }],
    ]);
  });

  test('is left alone by a sale from before the last count: what was counted is what was left after it', () => {
    const HOUR = 3_600_000;
    store.count({ name: 'Chảo vân đá', variant: '24cm', stock: 10 });
    store.record(sale({ items: [pan, { name: 'Vung kính', quantity: 1, price: 50_000 }] }));
    const morning = new Date(now).toISOString();
    store.count({ name: 'Vung kính', stock: 5 });
    now += 6 * HOUR;
    store.count({ name: 'Chảo vân đá', variant: '24cm', stock: 7 });

    // Forgotten, and written down in the evening with its own time.
    store.record(sale({ items: [{ ...pan, quantity: 1 }], soldAt: morning }));
    expect(stockOf('Chảo vân đá', '24cm')).toBe(7);
    now += HOUR;
    store.change('CH0001', sale({ items: [{ ...pan, quantity: 3 }, { name: 'Vung kính', quantity: 2, price: 50_000 }], soldAt: morning }));
    expect(stockOf('Chảo vân đá', '24cm')).toBe(7);
    expect(stockOf('Vung kính')).toBe(4); // counted before that sale: it follows the correction
    store.cancel('CH0002');
    expect(stockOf('Chảo vân đá', '24cm')).toBe(7);

    store.record(sale());
    expect(stockOf('Chảo vân đá', '24cm')).toBe(5);
    // Moved to before the count, the sale no longer takes anything from it.
    store.change('CH0003', sale({ soldAt: morning }));
    expect(stockOf('Chảo vân đá', '24cm')).toBe(7);
  });

  test('counted again with the same number is counted again, without a line in Nhật ký', () => {
    store.count({ name: 'Chảo vân đá', variant: '24cm', stock: 7 });
    const before = new Date(now).toISOString();
    now += 60_000;
    store.count({ name: 'Chảo vân đá', variant: '24cm', stock: 7 });
    store.record(sale({ soldAt: before }));
    expect(stockOf('Chảo vân đá', '24cm')).toBe(7);
    expect(log().filter(([a]) => a === 'store_stock.counted')).toHaveLength(1);
  });

  test('never changes what an online shop has', () => {
    const online = repo.create({ platform: 'shopee', displayName: 'Bếp Hà' }).id;
    products.upsert(online, { platformProductId: '1', name: 'Chảo vân đá', variants: [{ name: '24cm', price: 199_000, stock: 7 }] });
    store.count({ name: 'Chảo vân đá', variant: '24cm', stock: 3 });
    store.record(sale());
    expect(products.get(online, '1')!.variants).toEqual([{ name: '24cm', price: 199_000, stock: 7 }]);
    expect(stockOf('Chảo vân đá', '24cm')).toBe(1);
  });
});

describe('what to pick from while typing', () => {
  beforeEach(() => {
    const online = repo.create({ platform: 'shopee', displayName: 'Bếp Hà' }).id;
    products.upsert(online, { platformProductId: '1', name: 'Chảo vân đá', variants: [{ name: '24cm', sku: 'CVD24', price: 199_000, stock: 7 }, { name: '28cm', sku: 'CVD28', price: 249_000, stock: 7 }] });
    products.upsert(online, { platformProductId: '2', name: 'Nồi inox', variants: [{ name: 'Nồi inox', price: 0, stock: 7 }] });
  });

  test('knows the online shops’ products, without accents, by any of their words', () => {
    expect(store.goods('da chao 28')).toEqual([{ name: 'Chảo vân đá', variant: '28cm', sku: 'CVD28', price: 249_000, stock: null }]);
    expect(store.goods('noi')).toEqual([{ name: 'Nồi inox', variant: '', sku: null, price: null, stock: null }]);
    expect(store.goods('xoong')).toEqual([]);
  });

  test('a scanned SKU gives exactly that one', () => {
    expect(store.goods('cvd24')).toEqual([expect.objectContaining({ variant: '24cm', sku: 'CVD24' })]);
  });

  test('what the store sold comes first, at the store’s last price and with its stock', () => {
    store.record(sale({ items: [{ ...pan, variant: '28cm', price: 230_000 }] }));
    now += 60_000;
    store.record(sale({ items: [{ ...pan, variant: '28cm', price: 220_000 }, { name: 'Vung kính', quantity: 1, price: 50_000 }] }));
    store.count({ name: 'Chảo vân đá', variant: '28cm', stock: 4 });
    expect(store.goods('chao')).toEqual([
      { name: 'Chảo vân đá', variant: '28cm', sku: 'CVD28', price: 220_000, stock: 4 },
      { name: 'Chảo vân đá', variant: '24cm', sku: 'CVD24', price: 199_000, stock: null },
    ]);
    expect(store.goods('').map((g) => g.name)).toEqual(['Chảo vân đá', 'Vung kính']);
  });
});

describe('on Tổng quan', () => {
  const online = () => {
    const id = repo.create({ platform: 'shopee', displayName: 'Bếp Hà' }).id;
    new ShopSyncStore(db).recordOrders(id, new Date(now - 100 * DAY).toISOString(), new Date(now).toISOString());
    const at = new Date(now - 40 * DAY).toISOString();
    orders.upsert(id, { platformOrderId: 'a', buyerId: '', status: 'completed', platformStatus: '', total: 100_000, currency: 'VND', items: [], createdAt: at, updatedAt: at });
    return id;
  };
  const report = (over: Partial<OverviewQuery> = {}) => new Overview(db, () => new Date(now), { ...UNKNOWN_SOURCES, finance: new Finance(db, () => new Date(now)) }).report({ period: { kind: '30d' }, ...over });

  test('its sales count from its first day, also when an earlier one is added later', () => {
    online();
    store.record(sale());
    expect(report().totals).toMatchObject({ revenue: 300_000, orders: 1, units: 2 });
    const row = () => report().shops.find((s) => s.shopId === shopId())!;
    expect(row()).toMatchObject({ source: 'orders', revenue: 300_000, completeFrom: '2026-12-21T17:00:00.000Z', staleSince: null });
    store.record(sale({ soldAt: new Date(now - 3 * DAY).toISOString() }));
    expect(row()).toMatchObject({ revenue: 600_000, completeFrom: '2026-12-18T17:00:00.000Z' });
  });

  test('its first day stays its first day, however many days it sells on', () => {
    online();
    const first = '2026-12-21T17:00:00.000Z';
    store.record(sale());
    now += DAY;
    store.record(sale());
    now += 5 * DAY;
    store.record(sale());
    expect(report({ platform: 'store' }).completeFrom).toBe(first);
    now += 10 * DAY;
    store.record(sale());
    expect(report({ platform: 'store', period: { kind: '7d' } })).toMatchObject({ completeFrom: null, previous: { revenue: 300_000 } });
  });

  test('a store that was cut into days before heals at its next sale', () => {
    store.record(sale());
    const at = (days: number) => new Date(now + days * DAY).toISOString();
    db.prepare('UPDATE order_sync SET complete_from = ?, synced_at = ?').run(at(3), at(3.2));
    for (const d of [0, 1, 2]) db.prepare('INSERT INTO order_spans (shop_id, from_at, to_at) VALUES (?, ?, ?)').run(shopId(), at(d), at(d + 0.2));
    const first = at(0);
    now += 4 * DAY;
    store.record(sale());
    expect(db.prepare('SELECT complete_from, synced_at FROM order_sync').raw().all()).toEqual([[first, new Date(now).toISOString()]]);
    expect(db.prepare('SELECT COUNT(*) FROM order_spans').pluck().get()).toBe(0);
  });

  test('a store that just opened hides neither the comparison nor the profit of the rest', () => {
    online();
    const before = report();
    expect(before.previous).not.toBeNull();
    store.record(sale());
    const after = report();
    expect(after.previous).toEqual(before.previous);
    expect(after.completeFrom).toBeNull();
    expect(after.storeSince).toBe('2026-12-21T17:00:00.000Z');
    // On its own it is as young as it is.
    expect(report({ platform: 'store' })).toMatchObject({ previous: null, completeFrom: '2026-12-21T17:00:00.000Z', storeSince: null });
  });

  test('without a sale for days it is a quiet store, not one that stopped being read', () => {
    store.record(sale());
    now += 3 * DAY;
    expect(report().shops[0]).toMatchObject({ staleSince: null });
  });

  test('a sale has no platform fees, so its profit is known with its cost', () => {
    store.record(sale({ discount: 20_000 }));
    new CostPricesStore(db).add([{ name: 'Chảo vân đá', variant: '24cm', cost: 80_000, appliesFrom: '2000-01-01' }], 'manual');
    expect(report({ period: { kind: 'today' } }).compare.platforms).toMatchObject([{ platform: 'store', finance: { sales: 280_000, goods: 160_000, fees: 0, gross: 120_000 } }]);
  });

  test('is never an unusual order', () => {
    store.record(sale({ items: [{ ...pan, price: 1 }] }));
    const unusual = new UnusualOrders({ db, settings: new Settings(db, new EventBus()), audit, bus: new EventBus(), now: () => now });
    unusual.scan();
    expect(db.prepare('SELECT COUNT(*) FROM order_flag_shops').pluck().get()).toBe(0);
  });
});
