import { beforeEach, describe, expect, test } from 'vitest';
import type { Order, Product } from '../../connectors/types';
import { OrdersStore } from '../orders/orders-store';
import { ProductsStore } from '../orders/products-store';
import { InboxStore } from '../inbox/inbox-store';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { Overview } from './overview';
import { ShopSyncStore } from './shop-sync-store';
import { vnDayStart } from './vn-time';

// 22/12 15:00 in Vietnam
const NOW = new Date('2026-12-22T08:00:00.000Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

let db: Database;
let repo: ShopsRepo;
let orders: OrdersStore;
let products: ProductsStore;
let sync: ShopSyncStore;
let overview: Overview;
let a: string;
let b: string;
let n = 0;

const put = (shopId: string, over: Partial<Order>) => {
  const createdAt = over.createdAt ?? ago(HOUR);
  orders.upsert(shopId, {
    platformOrderId: `o${++n}`,
    buyerId: 'x',
    status: 'to_ship',
    platformStatus: '',
    total: 100_000,
    currency: 'VND',
    items: [{ name: 'CHẢO VÂN ĐÁ', quantity: 1, price: 100_000 }],
    createdAt,
    updatedAt: createdAt,
    ...over,
  });
};
const product = (id: string, name: string, stock: number[]): Product => ({ platformProductId: id, name, variants: stock.map((s, i) => ({ name: `${20 + i * 2}cm`, price: 1, stock: s })) });

beforeEach(() => {
  n = 0;
  db = openDb(':memory:');
  repo = new ShopsRepo(db);
  a = repo.create({ platform: 'fake', displayName: 'A' }).id;
  b = repo.create({ platform: 'fake', displayName: 'B' }).id;
  orders = new OrdersStore(db);
  products = new ProductsStore(db);
  sync = new ShopSyncStore(db);
  overview = new Overview(db, () => NOW);
  for (const id of [a, b]) sync.recordOrders(id, ago(61 * DAY), ago(0));
});

test('a day starts at midnight in Vietnam, whatever the computer clock', () => {
  expect(new Date(vnDayStart(Date.parse('2026-12-21T16:59:59Z'))).toISOString()).toBe('2026-12-20T17:00:00.000Z');
  expect(new Date(vnDayStart(Date.parse('2026-12-21T17:00:00Z'))).toISOString()).toBe('2026-12-21T17:00:00.000Z');
});

describe('totals', () => {
  test('revenue leaves out unpaid, cancelled and returned orders, which are counted apart', () => {
    put(a, { total: 300_000 });
    put(b, { total: 100_000, status: 'completed' });
    put(a, { total: 900_000, status: 'unpaid' });
    put(a, { total: 900_000, status: 'cancelled' });
    put(b, { total: 900_000, status: 'return_refund' });
    expect(overview.report('today').totals).toEqual({ revenue: 400_000, orders: 2, averageOrder: 200_000, units: 2, cancelled: 1, returned: 1 });
  });

  test('no orders means no average, not zero', () => {
    expect(overview.report('today').totals).toMatchObject({ revenue: 0, orders: 0, averageOrder: null });
  });

  test('today begins at Vietnam midnight', () => {
    put(a, { createdAt: '2026-12-21T17:00:00.000Z' });
    put(a, { createdAt: '2026-12-21T16:59:00.000Z' });
    expect(overview.report('today').totals.orders).toBe(1);
    expect(overview.report('yesterday').totals.orders).toBe(1);
    expect(overview.report('7d').totals.orders).toBe(2);
  });

  test('today is compared with yesterday up to the same hour', () => {
    put(a, { total: 100_000, createdAt: ago(DAY + HOUR) });
    put(a, { total: 700_000, createdAt: ago(DAY - HOUR) }); // yesterday, but later than now
    expect(overview.report('today').previous).toMatchObject({ revenue: 100_000, orders: 1 });
    expect(overview.report('yesterday').totals.revenue).toBe(800_000);
  });

  test('a removed shop counts nowhere', () => {
    put(a, {});
    repo.remove(a);
    const r = overview.report('today');
    expect(r.totals.orders).toBe(0);
    expect(r.shops.map((s) => s.shopId)).toEqual([b]);
  });
});

describe('what is known', () => {
  test('no comparison when the earlier period is not complete', () => {
    sync.recordOrders(a, ago(61 * DAY), ago(0));
    db.prepare('UPDATE order_sync SET complete_from = ? WHERE shop_id = ?').run(ago(10 * DAY), a);
    expect(overview.report('7d').previous).toBeNull();
    expect(overview.report('today').previous).not.toBeNull();
  });

  test('a shop whose orders stopped being read says since when: no sales is not the same as no news', () => {
    const row = () => overview.report('today').shops.find((s) => s.shopId === a)!;
    expect(row().staleSince).toBeNull();
    db.prepare('UPDATE order_sync SET synced_at = ? WHERE shop_id = ?').run(ago(29 * 60_000), a);
    expect(row().staleSince).toBeNull();
    db.prepare('UPDATE order_sync SET synced_at = ? WHERE shop_id = ?').run(ago(31 * 60_000), a);
    expect(row().staleSince).toBe(ago(31 * 60_000));
  });

  test('a shop whose orders start inside the period says from when', () => {
    db.prepare('UPDATE order_sync SET complete_from = ? WHERE shop_id = ?').run(ago(3 * DAY), a);
    const row = (p: 'today' | '7d') => overview.report(p).shops.find((s) => s.shopId === a)!;
    expect(row('7d').completeFrom).toBe(ago(3 * DAY));
    expect(row('today').completeFrom).toBeNull();
  });

  test('a shop with no readable orders has no figures, never 0', () => {
    const lz = repo.create({ platform: 'lazada', displayName: 'LZ' }).id;
    expect(overview.report('today').shops.find((s) => s.shopId === lz)).toMatchObject({ source: 'none', revenue: null, orders: null, toShip: null, visitors: null });
  });

  test('platform counts show orders and visitors for today only, and stay out of the totals', () => {
    const sp = repo.create({ platform: 'shopee', displayName: 'SP' }).id;
    sync.recordToday(sp, { orders: 4, visitors: 90, unpaid: 1, toShip: 3, shipping: 2 }, ago(HOUR));
    const today = overview.report('today');
    expect(today.shops.find((s) => s.shopId === sp)).toMatchObject({ source: 'counts', revenue: null, orders: 4, visitors: 90, toShip: 3, previousRevenue: null });
    expect(today.totals.orders).toBe(0);
    expect(today.todo).toMatchObject({ toShip: 3, toShipOnPlatform: 3, unpaid: 1, unpaidOnPlatform: 1, shipping: 2, shippingOnPlatform: 2 });
    expect(overview.report('7d').shops.find((s) => s.shopId === sp)).toMatchObject({ orders: null, visitors: null, toShip: 3 });
  });

  test('once a real shop exists, a test shop sells nothing: it is no row, no revenue and no stock', () => {
    put(a, { total: 300_000 });
    products.replaceAll(a, [product('p1', 'CHẢO VÂN ĐÁ', [0])]);
    expect(overview.report('today').shops).toHaveLength(2); // only test shops: they are all there is to show
    const sp = repo.create({ platform: 'shopee', displayName: 'SP' }).id;
    const r = overview.report('today');
    expect(r.shops.map((s) => s.shopId)).toEqual([sp]);
    expect(r.totals).toMatchObject({ revenue: 0, orders: 0 });
    expect(r.previous).toBeNull();
    expect(r.topProducts).toEqual({ units: [], revenue: [], returned: [], revenueUnknown: 0 });
    expect(r.stock).toMatchObject({ low: [], variants: 0 });
    // To-dos match the pages they open, and those list test orders too.
    expect(r.todo.toShip).toBe(1);
  });

  test("yesterday's platform counts are not shown as today's", () => {
    const sp = repo.create({ platform: 'shopee', displayName: 'SP' }).id;
    sync.recordToday(sp, { orders: 4, visitors: 90 }, ago(DAY));
    expect(overview.report('today').shops.find((s) => s.shopId === sp)).toMatchObject({ orders: null, visitors: null });
  });
});

describe('chart', () => {
  test('today is by hour, hours still to come are empty', () => {
    put(a, { total: 250_000, createdAt: '2026-12-22T02:30:00.000Z' }); // 09:30
    put(a, { total: 50_000, createdAt: '2026-12-21T02:30:00.000Z' });
    const s = overview.report('today').series;
    expect(s.unit).toBe('hour');
    expect(s.points).toHaveLength(24);
    expect(s.points[9]).toMatchObject({ revenue: 250_000, orders: 1, previousRevenue: 50_000 });
    expect(s.points[15]!.revenue).toBe(0);
    expect(s.points[16]!.revenue).toBeNull();
  });

  test('7 days is by day, ending today', () => {
    put(a, { total: 250_000 });
    const s = overview.report('7d').series;
    expect(s.unit).toBe('day');
    expect(s.points.map((p) => p.at.slice(0, 10))).toEqual(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21']); // midnights in Vietnam, in UTC
    expect(s.points[6]!.revenue).toBe(250_000);
  });
});

describe('activity', () => {
  const says = (shopId: string, id: string, sentAt: string, sender: 'buyer' | 'seller_human' = 'buyer') => {
    const inbox = new InboxStore(db);
    inbox.ingestConversation(shopId, { platformConversationId: 'c', buyerId: 'x', buyerName: 'X', lastMessageAt: sentAt, lastMessageFrom: sender, unreadCount: 0 });
    inbox.ingestMessage(shopId, { platformMessageId: id, platformConversationId: 'c', sender, kind: 'text', text: 'chào shop', sentAt });
  };

  test("each shop's orders and buyer messages per hour; hours still to come are empty", () => {
    put(a, { createdAt: '2026-12-22T02:30:00.000Z' }); // 9:30 in Vietnam
    put(a, { createdAt: '2026-12-22T02:40:00.000Z', status: 'cancelled' });
    says(a, 'm1', '2026-12-22T02:10:00.000Z');
    says(a, 'm2', '2026-12-22T02:20:00.000Z');
    says(a, 'm3', '2026-12-22T02:25:00.000Z', 'seller_human');
    says(a, 'm4', '2026-12-20T02:25:00.000Z');
    const s = overview.report('today').shops.find((x) => x.shopId === a)!;
    expect(s.activity).toHaveLength(24);
    expect(s.activity[9]).toEqual({ orders: 1, messages: 2 });
    expect(s.activity[8]).toEqual({ orders: 0, messages: 0 });
    expect(s.activity[16]).toEqual({ orders: null, messages: null });
    expect(overview.report('7d').shops.find((x) => x.shopId === a)!.activity.map((p) => p.messages)).toEqual([0, 0, 0, 0, 1, 0, 2]);
  });

  test('what ShopDesk does not read is empty, never 0', () => {
    const sp = repo.create({ platform: 'shopee', displayName: 'SP' }).id;
    const lz = repo.create({ platform: 'lazada', displayName: 'LZ' }).id;
    const shops = overview.report('today').shops;
    expect(shops.find((s) => s.shopId === sp)!.activity[9]).toEqual({ orders: null, messages: 0 });
    expect(shops.find((s) => s.shopId === lz)!.activity[9]).toEqual({ orders: null, messages: null });
  });
});

describe('each shop against its own earlier period', () => {
  const previous = (id: string, p: 'today' | '7d') => overview.report(p).shops.find((s) => s.shopId === id)!.previousRevenue;

  test('up to the same hour, and only when its own earlier orders are complete', () => {
    put(a, { total: 100_000, createdAt: ago(DAY + HOUR) });
    put(a, { total: 700_000, createdAt: ago(DAY - HOUR) }); // yesterday, but later than now
    put(b, { total: 200_000, createdAt: ago(8 * DAY) });
    db.prepare('UPDATE order_sync SET complete_from = ? WHERE shop_id = ?').run(ago(10 * DAY), a);
    expect(previous(a, 'today')).toBe(100_000);
    expect(previous(b, 'today')).toBe(0);
    expect(previous(a, '7d')).toBeNull();
    expect(previous(b, '7d')).toBe(200_000);
  });
});

describe('to do', () => {
  test('unpaid and shipping orders are counted now, stored and platform counts together', () => {
    put(a, { createdAt: ago(5 * DAY), status: 'unpaid' });
    put(a, { createdAt: ago(5 * DAY), status: 'shipping' });
    put(b, { createdAt: ago(90 * DAY), status: 'shipping' }); // too old to still be tracked
    const sp = repo.create({ platform: 'shopee', displayName: 'SP' }).id;
    sync.recordToday(sp, { shipping: 2 }, ago(HOUR));
    expect(overview.report('today').todo).toMatchObject({ unpaid: 1, unpaidOnPlatform: 0, shipping: 3, shippingOnPlatform: 2 });
  });

  test('counts open work now, whatever the period', () => {
    put(a, { createdAt: ago(5 * DAY) });
    put(a, { createdAt: ago(5 * DAY), status: 'cancel_requested' });
    put(a, { createdAt: ago(90 * DAY) }); // too old to still be tracked
    const inbox = new InboxStore(db);
    inbox.ingestConversation(b, { platformConversationId: 'c1', buyerId: 'x', buyerName: 'Khách', lastMessageAt: ago(0), lastMessageFrom: 'buyer', unreadCount: 1 });
    inbox.ingestMessage(b, { platformMessageId: 'm1', platformConversationId: 'c1', sender: 'buyer', kind: 'text', text: 'alo', sentAt: ago(0) });
    const r = overview.report('today');
    expect(r.todo).toMatchObject({ needsReply: 1, toShip: 1, toShipOnPlatform: 0, cancelRequested: 1 });
    expect(r.shops.find((s) => s.shopId === b)).toMatchObject({ needsReply: 1 });
  });
});

describe('products', () => {
  test('best sellers add up the same product across shops', () => {
    put(a, { items: [{ name: 'CHẢO VÂN ĐÁ', variant: '26cm', quantity: 2, price: 200_000 }] });
    put(b, { items: [{ name: 'Chảo vân đá', quantity: 1, price: 190_000 }] });
    put(b, { items: [{ name: 'NỒI INOX', quantity: 1, price: 300_000 }] });
    expect(overview.report('today').topProducts.units).toEqual([
      { name: 'CHẢO VÂN ĐÁ', units: 3, revenue: 590_000, returned: 0, shopIds: [a, b] },
      { name: 'NỒI INOX', units: 1, revenue: 300_000, returned: 0, shopIds: [b] },
    ]);
  });

  test("\"+2 món khác\" counts as units sold but is no product", () => {
    put(a, { total: 500_000, items: [{ name: 'NỒI INOX', quantity: 1, price: 0 }, { name: '+2 món khác', quantity: 2, price: 0, unnamed: true }] });
    const r = overview.report('today');
    expect(r.topProducts.units.map((p) => [p.name, p.revenue])).toEqual([['NỒI INOX', null]]);
  });

  test('ranked by revenue, a product whose revenue is not known comes last and is counted', () => {
    put(a, { items: [{ name: 'VUNG', quantity: 5, price: 20_000 }] });
    put(a, { items: [{ name: 'NỒI INOX', quantity: 1, price: 300_000 }] });
    put(a, { total: 900_000, items: [{ name: 'CHẢO', quantity: 2, price: 0 }, { name: 'VUNG', quantity: 1, price: 20_000 }] });
    const { topProducts } = overview.report('today');
    expect(topProducts.revenue.map((p) => [p.name, p.revenue])).toEqual([['NỒI INOX', 300_000], ['VUNG', 120_000], ['CHẢO', null]]);
    expect(topProducts.revenueUnknown).toBe(1);
  });

  test('returned products are ranked apart: they are not sales, and cancelled orders are not returns', () => {
    const line = (name: string, quantity: number) => [{ name, quantity, price: 100_000 }];
    put(a, { items: line('CHẢO', 4) });
    put(a, { status: 'return_refund', items: line('CHẢO', 1) });
    put(b, { status: 'return_refund', items: line('NỒI', 2) });
    put(b, { status: 'cancelled', items: line('VUNG', 9) });
    const { topProducts } = overview.report('today');
    expect(topProducts.returned.map((p) => [p.name, p.returned, p.units])).toEqual([['NỒI', 2, 0], ['CHẢO', 1, 4]]);
    expect(topProducts.units.map((p) => p.name)).toEqual(['CHẢO']);
  });

  test('without line prices the revenue is unknown, unless the order has one line', () => {
    put(a, { total: 500_000, items: [{ name: 'NỒI', quantity: 1, price: 0 }, { name: 'CHẢO', quantity: 1, price: 0 }] });
    put(a, { total: 80_000, items: [{ name: 'VUNG', quantity: 1, price: 0 }] });
    const by = Object.fromEntries(overview.report('today').topProducts.units.map((p) => [p.name, p.revenue]));
    expect(by).toEqual({ NỒI: null, CHẢO: null, VUNG: 80_000 });
  });

  test('low stock lists products sold in the last 30 days, emptiest first, and counts the rest', () => {
    products.replaceAll(a, [product('1', 'CHẢO VÂN ĐÁ', [12, 3, 0]), product('2', 'HÀNG CŨ', [0])]);
    put(a, { createdAt: ago(9 * DAY), items: [{ name: 'Chảo vân đá (24cm)', quantity: 1, price: 0 }] });
    const { stock } = overview.report('today');
    expect(stock.low.map((v) => [v.product, v.variant, v.stock])).toEqual([
      ['CHẢO VÂN ĐÁ', '24cm', 0],
      ['CHẢO VÂN ĐÁ', '22cm', 3],
    ]);
    expect(stock).toMatchObject({ outOfStock: 2, variants: 4, lowTotal: 2 });
  });
});

describe('ShopSyncStore', () => {
  test('a later sync that joins up keeps the older start; one after a gap does not', () => {
    const read = () => (db.prepare('SELECT complete_from FROM order_sync WHERE shop_id = ?').get(a) as { complete_from: string }).complete_from;
    sync.recordOrders(a, ago(DAY), ago(0));
    expect(read()).toBe(ago(61 * DAY));
    // ShopDesk was off for a week, and the read only reached back 2 days
    sync.recordOrders(a, ago(-5 * DAY), ago(-7 * DAY));
    expect(read()).toBe(ago(-5 * DAY));
  });
});
