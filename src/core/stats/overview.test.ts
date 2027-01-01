import { beforeEach, describe, expect, test } from 'vitest';
import type { Order, Product } from '../../connectors/types';
import { OrdersStore } from '../orders/orders-store';
import { ProductsStore } from '../orders/products-store';
import { InboxStore } from '../inbox/inbox-store';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { UNKNOWN_SOURCES, type FigureScope, type FinanceFigures, type OverviewSources } from './sources';
import { Overview, OverviewQuerySchema, type OverviewQuery } from './overview';
import type { PeriodKind } from './period';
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
const report = (kind: PeriodKind, over: Omit<OverviewQuery, 'period'> = {}) => overview.report({ period: { kind }, ...over });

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
    expect(report('today').totals).toEqual({ revenue: 400_000, orders: 2, averageOrder: 200_000, units: 2, cancelled: 1, returned: 1 });
  });

  test('no orders means no average, not zero', () => {
    expect(report('today').totals).toMatchObject({ revenue: 0, orders: 0, averageOrder: null });
  });

  test('today begins at Vietnam midnight', () => {
    put(a, { createdAt: '2026-12-21T17:00:00.000Z' });
    put(a, { createdAt: '2026-12-21T16:59:00.000Z' });
    expect(report('today').totals.orders).toBe(1);
    expect(report('yesterday').totals.orders).toBe(1);
    expect(report('7d').totals.orders).toBe(2);
  });

  test('today is compared with yesterday up to the same hour', () => {
    put(a, { total: 100_000, createdAt: ago(DAY + HOUR) });
    put(a, { total: 700_000, createdAt: ago(DAY - HOUR) }); // yesterday, but later than now
    expect(report('today').previous).toMatchObject({ revenue: 100_000, orders: 1 });
    expect(report('yesterday').totals.revenue).toBe(800_000);
  });

  test('a removed shop counts nowhere', () => {
    put(a, {});
    repo.remove(a);
    const r = report('today');
    expect(r.totals.orders).toBe(0);
    expect(r.shops.map((s) => s.shopId)).toEqual([b]);
  });
});

describe('what is known', () => {
  test('no comparison when the earlier period is not complete', () => {
    sync.recordOrders(a, ago(61 * DAY), ago(0));
    db.prepare('UPDATE order_sync SET complete_from = ? WHERE shop_id = ?').run(ago(10 * DAY), a);
    expect(report('7d').previous).toBeNull();
    expect(report('today').previous).not.toBeNull();
  });

  test('a shop whose orders stopped being read says since when: no sales is not the same as no news', () => {
    const row = () => report('today').shops.find((s) => s.shopId === a)!;
    expect(row().staleSince).toBeNull();
    db.prepare('UPDATE order_sync SET synced_at = ? WHERE shop_id = ?').run(ago(29 * 60_000), a);
    expect(row().staleSince).toBeNull();
    db.prepare('UPDATE order_sync SET synced_at = ? WHERE shop_id = ?').run(ago(31 * 60_000), a);
    expect(row().staleSince).toBe(ago(31 * 60_000));
  });

  test('orders read only part of the way: no comparison, and no profit once too much is missing', () => {
    wire(made());
    put(a, { total: 1_000_000 });
    const readUntil = (at: string) => db.prepare('UPDATE order_sync SET synced_at = ? WHERE shop_id = ?').run(at, a);
    expect(report('30d')).toMatchObject({ readUntil: null, previous: {} });
    readUntil(ago(2 * DAY));
    expect(report('30d')).toMatchObject({ readUntil: ago(2 * DAY), previous: null, previousFinance: null });
    expect(report('30d').finance!.net).not.toBeNull();
    readUntil(ago(12 * DAY));
    expect(report('30d')).toMatchObject({ readUntil: ago(12 * DAY), previous: null, finance: { gross: null, net: null, sales: 1_000_000 } });
    // The other shop is read, and a period that ended before is whole.
    const rows = Object.fromEntries(report('30d').compare.shops.map((s) => [s.shopId, s.readUntil]));
    expect(rows).toEqual({ [a]: ago(12 * DAY), [b]: null });
    readUntil('2026-12-02T00:00:00.000Z');
    db.prepare('UPDATE order_sync SET complete_from = ?').run('2026-09-01T00:00:00.000Z');
    expect(report('last_month')).toMatchObject({ readUntil: null, previous: {} });
  });

  test('a shop whose orders start inside the period says from when', () => {
    db.prepare('UPDATE order_sync SET complete_from = ? WHERE shop_id = ?').run(ago(3 * DAY), a);
    const row = (p: 'today' | '7d') => report(p).shops.find((s) => s.shopId === a)!;
    expect(row('7d').completeFrom).toBe(ago(3 * DAY));
    expect(row('today').completeFrom).toBeNull();
  });

  test('a shop with no readable orders has no figures, never 0', () => {
    const lz = repo.create({ platform: 'lazada', displayName: 'LZ' }).id;
    expect(report('today').shops.find((s) => s.shopId === lz)).toMatchObject({ source: 'none', revenue: null, orders: null, toShip: null, visitors: null });
  });

  test('platform counts show orders and visitors for today only, and stay out of the totals', () => {
    const sp = repo.create({ platform: 'shopee', displayName: 'SP' }).id;
    sync.recordToday(sp, { orders: 4, visitors: 90, unpaid: 1, toShip: 3, shipping: 2 }, ago(HOUR));
    const today = report('today');
    expect(today.shops.find((s) => s.shopId === sp)).toMatchObject({ source: 'counts', revenue: null, orders: 4, visitors: 90, toShip: 3, previousRevenue: null });
    expect(today.totals.orders).toBe(0);
    expect(today.todo).toMatchObject({ toShip: 3, toShipOnPlatform: 3, unpaid: 1, unpaidOnPlatform: 1, shipping: 2, shippingOnPlatform: 2 });
    expect(report('7d').shops.find((s) => s.shopId === sp)).toMatchObject({ orders: null, visitors: null, toShip: 3 });
  });

  test('once a real shop exists, a test shop sells nothing: it is no row, no revenue and no stock', () => {
    put(a, { total: 300_000 });
    products.replaceAll(a, [product('p1', 'CHẢO VÂN ĐÁ', [0])]);
    expect(report('today').shops).toHaveLength(2); // only test shops: they are all there is to show
    const sp = repo.create({ platform: 'shopee', displayName: 'SP' }).id;
    const r = report('today');
    expect(r.shops.map((s) => s.shopId)).toEqual([sp]);
    expect(r.totals).toMatchObject({ revenue: 0, orders: 0 });
    expect(r.previous).toBeNull();
    expect(r.topProducts).toMatchObject({ units: [], revenue: [], profit: [], returned: [], revenueUnknown: 0 });
    expect(r.stock).toMatchObject({ low: [], variants: 0 });
    // To-dos match the pages they open, and those list test orders too.
    expect(r.todo.toShip).toBe(1);
  });

  test("yesterday's platform counts are not shown as today's", () => {
    const sp = repo.create({ platform: 'shopee', displayName: 'SP' }).id;
    sync.recordToday(sp, { orders: 4, visitors: 90 }, ago(DAY));
    expect(report('today').shops.find((s) => s.shopId === sp)).toMatchObject({ orders: null, visitors: null });
  });
});

describe('chart', () => {
  test('today is by hour, hours still to come are empty', () => {
    put(a, { total: 250_000, createdAt: '2026-12-22T02:30:00.000Z' }); // 09:30
    put(a, { total: 50_000, createdAt: '2026-12-21T02:30:00.000Z' });
    const s = report('today').series;
    expect(s.unit).toBe('hour');
    expect(s.points).toHaveLength(24);
    expect(s.points[9]).toMatchObject({ revenue: 250_000, orders: 1, previousRevenue: 50_000 });
    expect(s.points[15]!.revenue).toBe(0);
    expect(s.points[16]!.revenue).toBeNull();
  });

  test('each column has every figure, like the period as a whole, and the same of the period before', () => {
    put(a, { total: 300_000, createdAt: '2026-12-22T02:10:00.000Z' });
    put(a, { total: 100_000, createdAt: '2026-12-22T02:30:00.000Z' });
    put(a, { total: 90_000, status: 'cancelled', createdAt: '2026-12-22T02:40:00.000Z' });
    put(a, { total: 80_000, status: 'return_refund', createdAt: '2026-12-21T02:40:00.000Z' });
    const r = report('today');
    expect(r.series.points[9]!.totals).toMatchObject({ revenue: 400_000, orders: 2, averageOrder: 200_000, cancelled: 1, returned: 0 });
    expect(r.series.points[9]!.totals!.units).toBe(r.totals.units);
    expect(r.series.points[9]!.before).toMatchObject({ revenue: 0, orders: 0, averageOrder: null, returned: 1 });
    expect(r.series.points[16]!.totals).toBeNull();
    // The period before is complete, so its later hours are known too.
    expect(r.series.points[16]!.before).toMatchObject({ orders: 0 });
  });

  test('7 days is by day, ending today', () => {
    put(a, { total: 250_000 });
    const s = report('7d').series;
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
    const s = report('today').shops.find((x) => x.shopId === a)!;
    expect(s.activity).toHaveLength(24);
    expect(s.activity[9]).toEqual({ orders: 1, messages: 2 });
    expect(s.activity[8]).toEqual({ orders: 0, messages: 0 });
    expect(s.activity[16]).toEqual({ orders: null, messages: null });
    expect(report('7d').shops.find((x) => x.shopId === a)!.activity.map((p) => p.messages)).toEqual([0, 0, 0, 0, 1, 0, 2]);
  });

  test('what ShopDesk does not read is empty, never 0', () => {
    const sp = repo.create({ platform: 'shopee', displayName: 'SP' }).id;
    const lz = repo.create({ platform: 'lazada', displayName: 'LZ' }).id;
    const shops = report('today').shops;
    expect(shops.find((s) => s.shopId === sp)!.activity[9]).toEqual({ orders: null, messages: 0 });
    expect(shops.find((s) => s.shopId === lz)!.activity[9]).toEqual({ orders: null, messages: null });
  });
});

describe('each shop against its own earlier period', () => {
  const previous = (id: string, p: 'today' | '7d') => report(p).shops.find((s) => s.shopId === id)!.previousRevenue;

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
    expect(report('today').todo).toMatchObject({ unpaid: 1, unpaidOnPlatform: 0, shipping: 3, shippingOnPlatform: 2 });
  });

  test('counts open work now, whatever the period', () => {
    put(a, { createdAt: ago(5 * DAY) });
    put(a, { createdAt: ago(5 * DAY), status: 'cancel_requested' });
    put(a, { createdAt: ago(5 * DAY), status: 'to_confirm' });
    put(a, { createdAt: ago(90 * DAY) }); // too old to still be tracked
    const inbox = new InboxStore(db);
    inbox.ingestConversation(b, { platformConversationId: 'c1', buyerId: 'x', buyerName: 'Khách', lastMessageAt: ago(0), lastMessageFrom: 'buyer', unreadCount: 1 });
    inbox.ingestMessage(b, { platformMessageId: 'm1', platformConversationId: 'c1', sender: 'buyer', kind: 'text', text: 'alo', sentAt: ago(0) });
    const r = report('today');
    expect(r.todo).toMatchObject({ needsReply: 1, toShip: 1, toShipOnPlatform: 0, toConfirm: 1, cancelRequested: 1 });
    expect(r.shops.find((s) => s.shopId === b)).toMatchObject({ needsReply: 1 });
  });
});

describe('products', () => {
  test('best sellers add up the same product across shops', () => {
    put(a, { total: 400_000, items: [{ name: 'CHẢO VÂN ĐÁ', variant: '26cm', quantity: 2, price: 200_000 }] });
    put(b, { total: 190_000, items: [{ name: 'Chảo vân đá', quantity: 1, price: 190_000 }] });
    put(b, { total: 300_000, items: [{ name: 'NỒI INOX', quantity: 1, price: 300_000 }] });
    expect(report('today').topProducts.units).toEqual([
      { name: 'CHẢO VÂN ĐÁ', units: 3, revenue: 590_000, returned: 0, shopIds: [a, b] },
      { name: 'NỒI INOX', units: 1, revenue: 300_000, returned: 0, shopIds: [b] },
    ]);
  });

  test("\"+2 món khác\" counts as units sold but is no product", () => {
    put(a, { total: 500_000, items: [{ name: 'NỒI INOX', quantity: 1, price: 0 }, { name: '+2 món khác', quantity: 2, price: 0, unnamed: true }] });
    const r = report('today');
    expect(r.topProducts.units.map((p) => [p.name, p.revenue])).toEqual([['NỒI INOX', null]]);
  });

  test('ranked by revenue, a product whose revenue is not known comes last and is counted', () => {
    put(a, { items: [{ name: 'VUNG', quantity: 5, price: 20_000 }] });
    put(a, { total: 300_000, items: [{ name: 'NỒI INOX', quantity: 1, price: 300_000 }] });
    put(a, { total: 900_000, items: [{ name: 'CHẢO', quantity: 2, price: 0 }, { name: 'VUNG', quantity: 1, price: 20_000 }] });
    const { topProducts } = report('today');
    expect(topProducts.revenue.map((p) => [p.name, p.revenue])).toEqual([['NỒI INOX', 300_000], ['VUNG', 120_000], ['CHẢO', null]]);
    expect(topProducts.revenueUnknown).toBe(1);
  });

  test('returned products are ranked apart: they are not sales, and cancelled orders are not returns', () => {
    const line = (name: string, quantity: number) => [{ name, quantity, price: 100_000 }];
    put(a, { items: line('CHẢO', 4) });
    put(a, { status: 'return_refund', items: line('CHẢO', 1) });
    put(b, { status: 'return_refund', items: line('NỒI', 2) });
    put(b, { status: 'cancelled', items: line('VUNG', 9) });
    const { topProducts } = report('today');
    expect(topProducts.returned.map((p) => [p.name, p.returned, p.units])).toEqual([['NỒI', 2, 0], ['CHẢO', 1, 4]]);
    expect(topProducts.units.map((p) => p.name)).toEqual(['CHẢO']);
  });

  test('shipping the buyer paid on top belongs to no product', () => {
    put(a, { total: 230_000, items: [{ name: 'CHẢO', quantity: 1, price: 200_000 }] });
    expect(report('today').topProducts.revenue[0]!.revenue).toBe(200_000);
  });

  test('a discount on the order comes off its products, so they add up to the headline', () => {
    put(a, { total: 450_000, items: [{ name: 'CHẢO', quantity: 1, price: 200_000 }, { name: 'NỒI', quantity: 1, price: 300_000 }] });
    const r = report('today');
    expect(r.topProducts.revenue.map((p) => [p.name, p.revenue])).toEqual([['NỒI', 270_000], ['CHẢO', 180_000]]);
    expect(r.totals.revenue).toBe(450_000);
  });

  test('without line prices the revenue is unknown, unless the order has one line', () => {
    put(a, { total: 500_000, items: [{ name: 'NỒI', quantity: 1, price: 0 }, { name: 'CHẢO', quantity: 1, price: 0 }] });
    put(a, { total: 80_000, items: [{ name: 'VUNG', quantity: 1, price: 0 }] });
    const by = Object.fromEntries(report('today').topProducts.units.map((p) => [p.name, p.revenue]));
    expect(by).toEqual({ NỒI: null, CHẢO: null, VUNG: 80_000 });
  });

  test('low stock lists products sold in the last 30 days, emptiest first, and counts the rest', () => {
    products.replaceAll(a, [product('1', 'CHẢO VÂN ĐÁ', [12, 3, 0]), product('2', 'HÀNG CŨ', [0])]);
    put(a, { createdAt: ago(9 * DAY), items: [{ name: 'Chảo vân đá (24cm)', quantity: 1, price: 0 }] });
    const { stock } = report('today');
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

describe('any period', () => {
  test('this month runs beside the same days of last month, and says which', () => {
    sync.recordOrders(a, ago(70 * DAY), ago(0));
    db.prepare('UPDATE order_sync SET complete_from = ?').run(ago(70 * DAY));
    put(a, { total: 300_000, createdAt: '2026-12-01T03:00:00.000Z' });
    put(a, { total: 200_000, createdAt: '2026-11-22T07:00:00.000Z' });
    put(a, { total: 900_000, createdAt: '2026-11-23T07:00:00.000Z' }); // past the same point of November
    const r = report('month');
    expect(r.totals.revenue).toBe(300_000);
    expect(r.previous?.revenue).toBe(200_000);
    expect([r.previousFrom, r.previousTo.slice(0, 16)]).toEqual(['2026-10-31T17:00:00.000Z', '2026-11-22T08:00']);
    expect(r.series).toMatchObject({ unit: 'day', buckets: ['day', 'week'] });
    expect(r.series.points).toHaveLength(31);
    expect(r.series.points[21]).toMatchObject({ revenue: 0, previousRevenue: 200_000 });
    // November has no 31st: that column has nothing to stand beside
    expect(r.series.points[30]!.previousRevenue).toBeNull();
  });

  test('weeks and months as columns, each with where it ends', () => {
    put(a, { total: 300_000, createdAt: '2026-12-02T03:00:00.000Z' });
    const s = report('month', { bucket: 'week' }).series;
    expect(s.unit).toBe('week');
    expect(s.points.map((p) => p.revenue)).toEqual([300_000, 0, 0, 0, null]);
    expect([s.points[0]!.until, s.points[4]!.until]).toEqual(['2026-12-06T17:00:00.000Z', '2026-12-31T17:00:00.000Z']);
    expect(report('month', { bucket: 'week' }).shops[0]!.activity.map((x) => x.orders)).toEqual([1, 0, 0, 0, null]);
  });

  test('a longer month does not pile its last days onto the last column of a shorter one', () => {
    db.prepare('UPDATE order_sync SET complete_from = ?').run('2026-09-01T00:00:00.000Z');
    put(a, { total: 100_000, createdAt: '2026-10-30T03:00:00.000Z' });
    put(a, { total: 700_000, createdAt: '2026-10-31T03:00:00.000Z' });
    expect(report('last_month').series.points.at(-1)).toMatchObject({ previousRevenue: 100_000 });
  });

  test('columns before the orders are known are empty, never 0', () => {
    db.prepare('UPDATE order_sync SET complete_from = ? WHERE shop_id = ?').run('2026-12-08T17:00:00.000Z', a);
    db.prepare('UPDATE order_sync SET complete_from = ? WHERE shop_id = ?').run('2026-12-15T17:00:00.000Z', b);
    put(a, { total: 300_000, createdAt: '2026-12-10T03:00:00.000Z' });
    const r = report('month', { bucket: 'week' });
    expect(r.series.points.map((p) => p.revenue)).toEqual([null, 300_000, 0, 0, null]);
    expect(r.shops.map((x) => x.activity.map((y) => y.orders))).toEqual([[null, 1, 0, 0, null], [null, null, 0, 0, null]]);
  });

  test('chosen dates', () => {
    put(a, { total: 300_000, createdAt: '2026-12-10T03:00:00.000Z' });
    put(a, { total: 100_000, createdAt: '2026-12-09T03:00:00.000Z' });
    const r = overview.report({ period: { kind: 'custom', from: '2026-12-10', to: '2026-12-10' } });
    expect(r.totals.revenue).toBe(300_000);
    expect(r.previous?.revenue).toBe(100_000);
  });
});

/** Money as made-up shares of sales, so every figure can be checked against the orders. */
const made = (over: Partial<FinanceFigures> = {}) => {
  const asked: FigureScope[] = [];
  const figures = (scope: FigureScope): FinanceFigures => {
    asked.push(scope);
    const sql = `SELECT COALESCE(SUM(total), 0) AS t FROM orders WHERE status NOT IN ('unpaid','cancelled','return_refund') AND created_at >= ? AND created_at < ? AND shop_id IN (SELECT value FROM json_each(?))`;
    const sales = (db.prepare(sql).get(new Date(scope.from).toISOString(), new Date(scope.to).toISOString(), JSON.stringify(scope.shopIds)) as { t: number }).t;
    const [goods, fees, ads, operating] = [sales * 0.5, sales * 0.1, sales * 0.05, scope.everything ? 7000 : 0];
    return { ...UNKNOWN_SOURCES.finance.figures(scope), sales, coveredSales: sales, goods, fees, ads, operating, sharedLeftOut: scope.everything ? 0 : 7000, gross: sales - goods, net: sales - goods - fees - ads - operating, gaps: [], ...over };
  };
  return { asked, finance: { ...UNKNOWN_SOURCES.finance, figures } };
};
const wire = (sources: Partial<OverviewSources>) => (overview = new Overview(db, () => NOW, { ...UNKNOWN_SOURCES, ...sources }));

describe('one platform, one shop, or everything', () => {
  let sp: string;
  let tt: string;
  let lz: string;
  beforeEach(() => {
    sp = repo.create({ platform: 'shopee', displayName: 'SP' }).id;
    const sp2 = repo.create({ platform: 'shopee', displayName: 'SP2' }).id;
    tt = repo.create({ platform: 'tiktok', displayName: 'TT' }).id;
    lz = repo.create({ platform: 'lazada', displayName: 'LZ' }).id;
    for (const id of [sp, sp2, tt]) sync.recordOrders(id, ago(61 * DAY), ago(0));
    put(sp, { total: 300_000 });
    put(sp, { total: 90_000, status: 'cancelled' });
    put(sp2, { total: 200_000, items: [{ name: 'NỒI INOX', quantity: 2, price: 100_000 }] });
    put(tt, { total: 400_000 });
    put(tt, { total: 50_000, status: 'return_refund' });
    put(tt, { total: 100_000, createdAt: ago(DAY + HOUR) });
  });

  test('the rows per platform and per shop add up to the headline', () => {
    wire(made());
    for (const kind of ['today', '30d', 'month', 'year'] as const) {
      const r = report(kind);
      for (const rows of [r.compare.platforms, r.compare.shops]) {
        const add = (f: (x: (typeof rows)[number]) => number | null | undefined) => rows.reduce((s, x) => s + (f(x) ?? 0), 0);
        for (const key of ['revenue', 'orders', 'units', 'cancelled', 'returned'] as const) expect(add((x) => x.totals?.[key]), `${kind} ${key}`).toBe(r.totals[key]);
        expect(add((x) => x.finance?.sales)).toBe(r.totals.revenue);
        for (const key of ['goods', 'fees', 'ads'] as const) expect(add((x) => x.finance?.[key])).toBeCloseTo(r.finance![key]!);
        // what is shared belongs to no row, and each row says so
        expect(rows.find((x) => x.finance)!.finance!.sharedLeftOut).toBe(7000);
      }
      expect(r.shops.reduce((s, x) => s + (x.revenue ?? 0), 0)).toBe(r.totals.revenue);
      expect(r.series.points.reduce((s, p) => s + (p.revenue ?? 0), 0)).toBe(r.totals.revenue);
      expect(r.finance!.sales).toBe(r.totals.revenue);
    }
  });

  test('a platform nothing is read from has a row without figures, never 0', () => {
    const row = report('today').compare.platforms.find((p) => p.platform === 'lazada')!;
    expect(row).toMatchObject({ shopIds: [lz], unread: [lz], totals: null, previous: null, finance: null });
  });

  test('a platform says which of its shops it leaves out', () => {
    const sp3 = repo.create({ platform: 'shopee', displayName: 'SP3' }).id;
    expect(report('today').compare.platforms.find((p) => p.platform === 'shopee')).toMatchObject({ unread: [sp3], totals: { revenue: 500_000 } });
  });

  test('a filter is the same figures as that row, and leaves the to-do list alone', () => {
    const all = report('today');
    const shopee = report('today', { platform: 'shopee' });
    expect(shopee.totals).toEqual(all.compare.platforms.find((p) => p.platform === 'shopee')!.totals);
    expect(shopee.shops).toHaveLength(2);
    expect(shopee.topProducts.units.map((p) => p.units)).toEqual([2, 1]);
    expect(shopee.series.points.reduce((s, p) => s + (p.revenue ?? 0), 0)).toBe(500_000);
    expect(shopee.todo).toEqual(all.todo);
    const one = report('today', { shopId: tt });
    expect(one.totals).toEqual(all.compare.shops.find((s) => s.shopId === tt)!.totals);
    expect(one.previous).toMatchObject({ revenue: 100_000 });
    expect(one.todo).toEqual(all.todo);
  });

  test('stock follows the filter', () => {
    for (const id of [sp, tt]) products.replaceAll(id, [product('1', 'CHẢO VÂN ĐÁ', [0])]);
    expect(report('today').stock.low).toHaveLength(2);
    expect(report('today', { shopId: sp }).stock).toMatchObject({ variants: 1, low: [{ shopId: sp }] });
  });

  test('shared costs count only when everything is shown', () => {
    const m = made();
    wire(m);
    report('today');
    expect(m.asked[0]).toMatchObject({ everything: true });
    expect(m.asked.slice(2).every((s) => !s.everything)).toBe(true); // the rows
    m.asked.length = 0;
    report('today', { platform: 'shopee' });
    expect(m.asked.some((s) => s.everything)).toBe(false);
  });

  test('money is asked only for shops whose orders are read, so it covers the same sales', () => {
    const m = made();
    wire(m);
    report('today');
    expect(m.asked[0]!.shopIds).not.toContain(lz);
  });

  test('orders to ship on the shops own pages: the shop with most of them, whatever is shown', () => {
    sync.recordToday(lz, { toShip: 3 }, ago(HOUR));
    expect(report('today', { platform: 'tiktok' }).todo).toMatchObject({ toShipOnPlatform: 3, toShipAt: lz });
  });
});

describe('money', () => {
  test('now and before; before only when its orders are complete', () => {
    wire(made());
    put(a, { total: 1_000_000 });
    put(a, { total: 500_000, createdAt: ago(DAY + HOUR) });
    expect(report('today')).toMatchObject({ finance: { sales: 1_000_000 }, previousFinance: { sales: 500_000 } });
    db.prepare('UPDATE order_sync SET complete_from = ?').run(ago(HOUR));
    expect(report('today').previousFinance).toBeNull();
  });

  test("no profit when too much of the period's orders is missing: a year's rent against two months of sales is wrong", () => {
    wire(made());
    put(a, { total: 1_000_000 });
    const profit = () => report('30d').finance!.net;
    db.prepare('UPDATE order_sync SET complete_from = ? WHERE shop_id = ?').run(ago(26 * DAY), a);
    expect(profit()).not.toBeNull();
    db.prepare('UPDATE order_sync SET complete_from = ? WHERE shop_id = ?').run(ago(15 * DAY), a);
    expect(profit()).toBeNull();
    expect(report('30d')).toMatchObject({ completeFrom: ago(15 * DAY), finance: { gross: null, sales: 1_000_000 } });
  });

  test('nothing is wired: nothing is known', () => {
    put(a, {});
    expect(report('today')).toMatchObject({ finance: { net: null, goods: null }, service: { replies: null, ratings: null }, todo: { unusualOrders: 0, waitingTooLong: 0, badlyRatedProducts: 0 } });
  });

  test('service and warnings come from their parts; a filter changes only the first', () => {
    const replies = { asked: 9, answered: 8, medianMs: 60_000, averageMs: 90_000, claude: { answered: 5, medianMs: 1 }, people: { answered: 3, medianMs: 2 } };
    wire({ service: { replies: (s) => (s.shopIds.length === 1 ? replies : null), ratings: () => null }, unusualOrders: () => 3, waitingTooLong: () => 2, badlyRatedProducts: () => 1 });
    expect(report('today').service.replies).toBeNull();
    const one = report('today', { shopId: a });
    expect(one.service.replies).toEqual(replies);
    expect(one.todo).toMatchObject({ unusualOrders: 3, waitingTooLong: 2, badlyRatedProducts: 1 });
  });

  test('the most profitable products', () => {
    const top = [{ key: 'chao', name: 'CHẢO', units: 3, profit: 90_000 }];
    wire({ finance: { ...UNKNOWN_SOURCES.finance, products: (_s, limit) => ({ top: top.slice(0, limit), unknown: 4 }) } });
    expect(report('today').topProducts).toMatchObject({ profit: top, profitUnknown: 4 });
  });
});

describe('falling products', () => {
  const sold = (name: string, now: number, before: number) => {
    const line = (quantity: number) => [{ name, quantity, price: 10_000 }];
    if (now) put(a, { items: line(now) });
    if (before) put(a, { items: line(before), createdAt: ago(8 * DAY) });
  };
  const falling = (over = {}) => report('7d', over).topProducts.falling;

  test('at least 5 sold before and down 20% or more, the steepest first', () => {
    sold('NỒI', 8, 10);
    sold('CHẢO', 5, 10);
    sold('QUÁNH', 0, 6);
    sold('VUNG', 9, 11); // down 18%
    sold('DAO', 0, 4); // too few to say
    expect(falling()).toEqual([
      { name: 'QUÁNH', units: 0, before: 6 },
      { name: 'CHẢO', units: 5, before: 10 },
      { name: 'NỒI', units: 8, before: 10 },
    ]);
  });

  test('not known when either period is incomplete', () => {
    sold('CHẢO', 5, 10);
    db.prepare('UPDATE order_sync SET synced_at = ? WHERE shop_id = ?').run(ago(2 * DAY), a);
    expect(falling()).toBeNull(); // reading stopped: the missing sales are not a fall
    expect(falling({ shopId: b })).toEqual([]);
    db.prepare('UPDATE order_sync SET synced_at = ?, complete_from = ? WHERE shop_id = ?').run(ago(0), ago(10 * DAY), a);
    expect(falling()).toBeNull();
  });

  test('ten products at most', () => {
    for (let i = 0; i < 12; i++) sold(`CHẢO ${i}`, 1, 10);
    expect(falling()).toHaveLength(10);
    expect(report('7d').topProducts.units).toHaveLength(10);
  });
});

test('what the page may ask for', () => {
  const ok = (q: unknown) => OverviewQuerySchema.safeParse(q).success;
  expect(ok({ period: { kind: 'month' }, bucket: 'week', platform: 'shopee', shopId: 's' })).toBe(true);
  expect([ok({}), ok({ period: { kind: 'x' } }), ok({ period: { kind: 'today' }, platform: 'x' }), ok({ period: { kind: 'today' }, bucket: 'minute' })]).toEqual([false, false, false, false]);
});

test('revenue is what the goods sold for, not what was left to pay after the platform\'s own vouchers', () => {
  put(a, { total: 850_000, sales: 1_300_000, items: [{ name: 'NỒI', quantity: 1, price: 900_000 }, { name: 'CHẢO', quantity: 1, price: 400_000 }] });
  put(a, { total: 200_000, items: [{ name: 'VÁ', quantity: 1, price: 200_000 }] });
  const r = report('today');
  expect(r.totals.revenue).toBe(1_500_000);
  expect(r.series.points.reduce((n, p) => n + (p.revenue ?? 0), 0)).toBe(1_500_000);
});
