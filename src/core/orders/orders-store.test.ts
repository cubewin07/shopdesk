import { beforeEach, describe, expect, test } from 'vitest';
import type { Order } from '../../connectors/types';
import { InboxStore } from '../inbox/inbox-store';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { OrdersStore } from './orders-store';

let db: Database;
let repo: ShopsRepo;
let store: OrdersStore;
let a: string;
let b: string;

const order = (over: Partial<Order> = {}): Order => ({
  platformOrderId: '2781',
  buyerId: 'buyer_1',
  status: 'shipping',
  platformStatus: 'SHIPPED',
  total: 129000,
  currency: 'VND',
  items: [{ name: 'ÁO THUN BASIC', variant: 'M', quantity: 1, price: 129000 }],
  trackingNo: 'SPX1',
  createdAt: '2026-12-03T08:00:00.000Z',
  updatedAt: '2026-12-04T08:00:00.000Z',
  ...over,
});

beforeEach(() => {
  db = openDb(':memory:');
  repo = new ShopsRepo(db);
  a = repo.create({ platform: 'fake', displayName: 'A' }).id;
  b = repo.create({ platform: 'fake', displayName: 'B' }).id;
  store = new OrdersStore(db);
});

describe('OrdersStore.upsert', () => {
  test('the day an order was delivered, known from a file, outlives a read that doesn’t say it', () => {
    const delivered = () => db.prepare("SELECT json_extract(raw_json, '$.deliveredAt') FROM orders").pluck().get();
    store.upsert(a, order({ deliveredAt: '2026-12-12T03:00:00.000Z' }));
    store.upsert(a, order({ status: 'completed', updatedAt: '2026-12-14T08:00:00.000Z' }));
    expect(delivered()).toBe('2026-12-12T03:00:00.000Z');
    store.upsert(a, order({ deliveredAt: '2026-12-13T03:00:00.000Z', updatedAt: '2026-12-15T08:00:00.000Z' }));
    expect(delivered()).toBe('2026-12-13T03:00:00.000Z');
  });

  test('inserts, updates with newer data, ignores older data', () => {
    expect(store.upsert(a, order())).toBe('inserted');
    expect(store.upsert(a, order({ status: 'delivered', updatedAt: '2026-12-05T08:00:00.000Z' }))).toBe('updated');
    expect(store.upsert(a, order({ status: 'to_ship', updatedAt: '2026-12-03T09:00:00.000Z' }))).toBe('ignored');
    expect(store.get(a, '2781')).toMatchObject({ shopId: a, status: 'delivered', items: [{ name: 'ÁO THUN BASIC', quantity: 1 }], trackingNo: 'SPX1' });
  });

  test('a known tracking number stays when a newer read has none', () => {
    store.upsert(a, order());
    store.upsert(a, order({ trackingNo: undefined, status: 'delivered', updatedAt: '2026-12-05T08:00:00.000Z' }));
    expect(store.get(a, '2781')).toMatchObject({ status: 'delivered', trackingNo: 'SPX1' });
  });

  test('a read that names fewer products, or no prices, never replaces the products already known', () => {
    const known = [{ name: 'Chảo 26', sku: 'C26', quantity: 1, price: 300000 }, { name: 'Nồi 20', sku: 'N20', quantity: 1, price: 200000 }];
    store.upsert(a, order({ items: known, total: 500000 }));
    const poor = [{ name: 'Chảo 26', quantity: 1, price: 0 }, { name: '+1 món khác', quantity: 1, price: 0, unnamed: true as const }];
    store.upsert(a, order({ items: poor, total: 500000, status: 'completed' }));
    expect(store.get(a, '2781')).toMatchObject({ status: 'completed', items: known });
    expect(store.list({ search: 'noi 20' })).toHaveLength(1);
    store.upsert(a, order({ items: [{ name: 'Chảo 26', quantity: 2, price: 0 }], total: 500000 }));
    expect(store.get(a, '2781')!.items).toEqual(known);

    // Prices that are really 0, and other products with prices, are news.
    store.upsert(a, order({ items: [{ name: 'Vung', quantity: 1, price: 90000 }], total: 90000 }));
    expect(store.get(a, '2781')!.items).toEqual([{ name: 'Vung', quantity: 1, price: 90000 }]);
    store.upsert(a, order({ items: [{ name: 'Vung', quantity: 1, price: 0 }], total: 0 }));
    expect(store.get(a, '2781')!.items).toEqual([{ name: 'Vung', quantity: 1, price: 0 }]);
  });

  test('the same order id in two shops is two orders', () => {
    store.upsert(a, order());
    store.upsert(b, order({ status: 'cancelled' }));
    expect(store.get(a, '2781')!.status).toBe('shipping');
    expect(store.get(b, '2781')!.status).toBe('cancelled');
  });
});

describe('OrdersStore.list', () => {
  beforeEach(() => {
    store.upsert(a, order());
    store.upsert(a, order({ platformOrderId: '2790', status: 'return_refund', createdAt: '2026-12-05T23:00:00.000Z' }));
    store.upsert(b, order({ platformOrderId: '3001', createdAt: '2026-11-20T08:00:00.000Z' }));
  });

  test('newest first, filtered by status and shop', () => {
    expect(store.list({}).map((o) => o.platformOrderId)).toEqual(['2790', '2781', '3001']);
    expect(store.list({ status: 'return_refund' }).map((o) => o.platformOrderId)).toEqual(['2790']);
    expect(store.list({ shopId: b }).map((o) => o.platformOrderId)).toEqual(['3001']);
  });

  test('date range includes the whole "to" day', () => {
    expect(store.list({ from: '2026-12-01', to: '2026-12-05' }).map((o) => o.platformOrderId)).toEqual(['2790', '2781']);
    expect(store.list({ to: '2026-12-04' }).map((o) => o.platformOrderId)).toEqual(['2781', '3001']);
  });

  test("a removed shop's orders are hidden", () => {
    repo.remove(b);
    expect(store.list({}).map((o) => o.platformOrderId)).toEqual(['2790', '2781']);
  });
});

describe('OrdersStore.forConversation', () => {
  test("only this shop's orders of this buyer", () => {
    const inbox = new InboxStore(db);
    store.upsert(a, order());
    store.upsert(b, order({ platformOrderId: '9999' }));
    store.upsert(a, order({ platformOrderId: '5555', buyerId: 'buyer_2' }));
    const conv = inbox.ingestConversation(a, { platformConversationId: 'c1', buyerId: 'buyer_1', buyerName: 'Hà', lastMessageAt: '2026-12-05T00:00:00Z', lastMessageFrom: 'buyer', unreadCount: 0 });
    expect(store.forConversation(conv).map((o) => o.platformOrderId)).toEqual(['2781']);
  });

  test('a conversation without a buyer id has no orders', () => {
    const inbox = new InboxStore(db);
    store.upsert(a, order());
    const { conversationId } = inbox.ingestMessage(a, { platformMessageId: 'm1', platformConversationId: 'c2', sender: 'buyer', kind: 'text', text: 'hi', sentAt: '2026-12-05T00:00:00Z' });
    expect(store.forConversation(conversationId)).toEqual([]);
    expect(store.forConversation('unknown')).toEqual([]);
  });

  test("orders with the source's own number can be asked about again; cancelled and old ones are not worth it", () => {
    store.upsert(a, order({ platformOrderId: 'x1', sourceId: '901', createdAt: '2026-12-05T00:00:00.000Z' }));
    store.upsert(a, order({ platformOrderId: 'x2', createdAt: '2026-12-05T00:00:00.000Z' }));
    store.upsert(a, order({ platformOrderId: 'x3', sourceId: '903', status: 'cancelled', createdAt: '2026-12-05T00:00:00.000Z' }));
    store.upsert(a, order({ platformOrderId: 'x4', sourceId: '904', createdAt: '2026-09-05T00:00:00.000Z' }));
    const again = store.withSource(a, '2026-12-01T00:00:00.000Z');
    expect(again.map((o) => [o.platformOrderId, o.sourceId])).toEqual([['x1', '901']]);
    expect(again[0]).not.toHaveProperty('shopId');
    expect(store.withSource(b, '2026-12-01T00:00:00.000Z')).toEqual([]);
  });

  test('orders the platform no longer lists as unfinished are closed, without guessing how they ended', () => {
    const at = '2026-12-29T00:00:00.000Z';
    store.upsert(a, order({ platformOrderId: 'gone', status: 'shipping' }));
    store.upsert(a, order({ platformOrderId: 'open', status: 'to_ship' }));
    store.upsert(a, order({ platformOrderId: 'confirm', status: 'to_confirm' }));
    store.upsert(a, order({ platformOrderId: 'done', status: 'completed' }));
    store.upsert(a, order({ platformOrderId: 'unpaid', status: 'unpaid' }));
    store.upsert(a, order({ platformOrderId: 'new', status: 'to_ship', updatedAt: '2026-12-29T00:01:00.000Z' }));
    store.upsert(b, order({ platformOrderId: 'other-shop', status: 'shipping' }));
    expect(store.closeOthers(a, ['open'], at)).toBe(2);
    const status = (shop: string, id: string) => store.get(shop, id)!.status;
    expect(['gone', 'confirm', 'open', 'done', 'unpaid', 'new'].map((id) => status(a, id))).toEqual(['other', 'other', 'to_ship', 'completed', 'unpaid', 'to_ship']);
    expect(status(b, 'other-shop')).toBe('shipping');
  });
});

describe('OrdersStore.page', () => {
  const chat = (shop: string, buyerId: string, buyerName: string, id = `c-${buyerId}`) =>
    new InboxStore(db).ingestConversation(shop, { platformConversationId: id, buyerId, buyerName, lastMessageAt: '2026-12-05T00:00:00Z', lastMessageFrom: 'buyer', unreadCount: 0 });
  const ids = (f: Parameters<OrdersStore['page']>[0]) => store.page(f).orders.map((o) => o.platformOrderId);

  beforeEach(() => {
    store.upsert(a, order({ platformOrderId: 'A1', buyerId: 'u1', items: [{ name: 'Chảo chống dính vân đá', variant: '26cm', sku: 'CVD-26', quantity: 1, price: 219000 }], total: 219000 }));
    store.upsert(a, order({ platformOrderId: 'A2', buyerId: 'u2', buyerName: 'Trần Đức', status: 'completed', items: [{ name: 'Nồi inox 3 đáy', quantity: 2, price: 289000 }], total: 578000, createdAt: '2026-12-04T08:00:00.000Z' }));
    store.upsert(b, order({ platformOrderId: 'B1', buyerId: '', status: 'delivered', items: [{ name: 'Quánh inox', quantity: 1, price: 0 }, { name: '+2 món khác', quantity: 2, price: 0, unnamed: true }], total: 150000, createdAt: '2026-12-01T08:00:00.000Z' }));
  });

  test.each([
    ['#a1', ['A1']],
    ['chao chong dinh', ['A1']],
    ['VÂN ĐÁ 26CM', ['A1']],
    ['cvd-26', ['A1']],
    ['inox', ['A2', 'B1']],
    ['tran duc', ['A2']],
    ['món khác', []],
    ['100%', []],
    ['_', []],
  ])('finds %s whatever its accents and capitals', (search, found) => {
    expect(ids({ search })).toEqual(found);
  });

  test("a buyer is also found by the name in their chat, in that chat's shop only", () => {
    const id = chat(a, 'u1', 'Khách Hà');
    store.upsert(b, order({ platformOrderId: 'B2', buyerId: 'u1' }));
    const { orders } = store.page({ search: 'khach ha' });
    expect(orders).toMatchObject([{ platformOrderId: 'A1', buyerName: 'Khách Hà', conversationId: id }]);
  });

  test('two buyers with one name are never mixed up', () => {
    chat(a, 'u9', 'Trần Đức');
    expect(store.page({ search: 'A2' }).orders[0]).toMatchObject({ buyerName: 'Trần Đức', conversationId: null });
  });

  test('counts every order of the filter, not only the ones returned or the status chosen', () => {
    expect(store.page({ limit: 1, statuses: ['shipping'] })).toMatchObject({ orders: [{ platformOrderId: 'A1' }], counts: { shipping: 1, completed: 1, delivered: 1 }, unusual: 0 });
    expect(store.page({ search: 'inox' }).counts).toEqual({ completed: 1, delivered: 1 });
    expect(ids({ statuses: ['delivered', 'completed'] })).toEqual(['A2', 'B1']);
  });

  test('sorts by date, total and status, both ways', () => {
    expect(ids({ sort: { by: 'date', dir: 'asc' } })).toEqual(['B1', 'A1', 'A2']);
    expect(ids({ sort: { by: 'total', dir: 'desc' } })).toEqual(['A2', 'A1', 'B1']);
    expect(ids({ sort: { by: 'total', dir: 'asc' } })).toEqual(['B1', 'A1', 'A2']);
    expect(ids({ sort: { by: 'status', dir: 'asc' } })).toEqual(['A1', 'B1', 'A2']);
  });

  test('filters by platform', () => {
    const t = repo.create({ platform: 'tiktok', displayName: 'T' }).id;
    store.upsert(t, order({ platformOrderId: 'T1' }));
    expect(ids({ platform: 'tiktok' })).toEqual(['T1']);
    expect(ids({ platform: 'fake' })).toEqual(['A2', 'A1', 'B1']);
  });

  test('the number an order is asked about by stays when another source answers', () => {
    store.upsert(a, order({ platformOrderId: 'A9', sourceId: '900', createdAt: '2026-12-05T00:00:00.000Z', updatedAt: '2026-12-05T00:00:00.000Z' }));
    store.upsert(a, order({ platformOrderId: 'A9', status: 'shipping', createdAt: '2026-12-05T00:00:00.000Z', updatedAt: '2026-12-06T00:00:00.000Z' }));
    expect(store.withSource(a, '2026-12-01T00:00:00.000Z').find((o) => o.platformOrderId === 'A9')).toMatchObject({ sourceId: '900', status: 'shipping' });
  });

  test('what the goods sold for stays when another source knows only the total', () => {
    const at = (updatedAt: string) => ({ platformOrderId: 'A9', createdAt: '2026-12-05T00:00:00.000Z', updatedAt });
    const sales = () => db.prepare("SELECT json_extract(raw_json, '$.sales') FROM orders WHERE platform_order_id = 'A9'").pluck().get();
    store.upsert(a, order({ ...at('2026-12-05T00:00:00.000Z'), total: 80_000, sales: 100_000 }));
    store.upsert(a, order({ ...at('2026-12-06T00:00:00.000Z'), total: 80_000 }));
    expect(sales()).toBe(100_000);
    store.upsert(a, order({ ...at('2026-12-07T00:00:00.000Z'), total: 80_000, sales: 90_000 }));
    expect(sales()).toBe(90_000);
  });

  test("a later read that doesn't name the buyer forgets nothing", () => {
    store.upsert(a, order({ platformOrderId: 'A2', buyerId: '', status: 'completed', updatedAt: '2026-12-06T00:00:00.000Z' }));
    expect(store.page({ search: 'tran duc' }).orders).toMatchObject([{ platformOrderId: 'A2', buyerId: 'u2' }]);
  });
});

describe('OrdersStore.buyerGap', () => {
  const chat = (shop: string, buyerId: string) =>
    new InboxStore(db).ingestConversation(shop, { platformConversationId: 'c', buyerId, buyerName: 'Hà', lastMessageAt: '2026-12-05T00:00:00Z', lastMessageFrom: 'buyer', unreadCount: 0 });

  test('says when an empty list of orders proves nothing', () => {
    const c = chat(a, 'u1');
    expect(store.buyerGap(c)).toEqual({ kind: 'not_read' });
    store.upsert(a, order({ platformOrderId: '1', buyerId: '' }));
    expect(store.buyerGap(c)).toEqual({ kind: 'unnamed' });
    store.upsert(a, order({ platformOrderId: '2', buyerId: 'u2' }));
    expect(store.buyerGap(c)).toEqual({ kind: 'partly', n: 1 });
  });

  test('nothing is missing when every order names its buyer, or the shop has no orders', () => {
    const c = chat(a, 'u1');
    db.prepare("INSERT INTO order_sync (shop_id, complete_from, synced_at) VALUES (?, '2026-10-01', '2026-12-05')").run(a);
    expect(store.buyerGap(c)).toBeNull();
    store.upsert(a, order({ platformOrderId: '2', buyerId: 'u2' }));
    expect(store.buyerGap(c)).toBeNull();
  });

  test('a chat without a buyer id can have no orders', () => {
    store.upsert(a, order({ platformOrderId: '2', buyerId: 'u2' }));
    const { conversationId } = new InboxStore(db).ingestMessage(a, { platformMessageId: 'm1', platformConversationId: 'c2', sender: 'buyer', kind: 'text', text: 'hi', sentAt: '2026-12-05T00:00:00Z' });
    expect(store.buyerGap(conversationId)).toEqual({ kind: 'chat_unknown' });
  });
});

test('a page says what the orders of each status add up to, and how many have no total', () => {
  store.upsert(a, order({ platformOrderId: 'M1', status: 'to_ship', total: 200_000 }));
  store.upsert(b, order({ platformOrderId: 'M2', status: 'to_ship', total: 50_000 }));
  store.upsert(b, order({ platformOrderId: 'M3', status: 'to_ship', total: 0 }));
  store.upsert(b, order({ platformOrderId: 'M4', status: 'to_ship', total: 30, currency: 'USD' }));
  store.upsert(a, order({ platformOrderId: 'M5', status: 'shipping', total: 70_000 }));
  expect(store.page({ statuses: ['shipping'] })).toMatchObject({ counts: { to_ship: 4, shipping: 1 }, money: { to_ship: 250_000, shipping: 70_000 }, unpriced: { to_ship: 2, shipping: 0 } });
  expect(store.page({ shopId: a }).money).toEqual({ to_ship: 200_000, shipping: 70_000 });
});
