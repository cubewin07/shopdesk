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
