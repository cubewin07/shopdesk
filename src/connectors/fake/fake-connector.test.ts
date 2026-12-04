import { expect, test } from 'vitest';
import { runConnectorContract } from '../contract';
import { connectorFor, NotImplementedError } from '../registry';
import type { ConnectorEvent } from '../types';
import { FakeConnector } from './fake-connector';

runConnectorContract('fake', async () => {
  const connector = new FakeConnector();
  const events: ConnectorEvent[] = [];
  const ctx = {
    shopId: 'shop-1',
    worker: { executeJavaScript: async () => undefined as never, url: () => 'about:blank', loadURL: async () => {} },
    emit: (e: ConnectorEvent) => events.push(e),
  };
  return { connector, ctx, events, simulateBuyerMessage: (text) => connector.simulateBuyerMessage(text) };
});

test('fake connector is seeded with 2 conversations and 3 products', async () => {
  const c = new FakeConnector();
  expect(await c.listConversations({})).toHaveLength(2);
  expect(await c.listProducts({})).toHaveLength(3);
});

test('registry returns real-platform stubs with real login urls that throw NotImplementedError', async () => {
  const shopee = connectorFor('shopee');
  expect(shopee.urls.login).toBe('https://banhang.shopee.vn/');
  expect(connectorFor('tiktok').urls.login).toBe('https://seller-vn.tiktok.com/');
  expect(connectorFor('lazada').urls.login).toBe('https://sellercenter.lazada.vn/');
  await expect(shopee.listConversations({})).rejects.toThrow(NotImplementedError);
});

test('registry returns a fake connector for the fake platform', () => {
  expect(connectorFor('fake')).toBeInstanceOf(FakeConnector);
});

test('fake connector is seeded with 4 orders', async () => {
  const c = new FakeConnector();
  const orders = await c.listOrders({});
  expect(orders.map((o) => o.platformOrderId).sort()).toEqual(['2779', '2781', '2790', '2795']);
  expect(await c.listOrders({ status: 'return_refund' })).toMatchObject([{ platformOrderId: '2790', buyerId: 'buyer_2' }]);
  expect((await c.getOrder('2781')).trackingNo).toBe('SPX0001');
});

test('simulateOrderUpdate changes the status and emits one order.updated', async () => {
  const c = new FakeConnector();
  const events: ConnectorEvent[] = [];
  await c.attach({ shopId: 's', worker: { executeJavaScript: async () => undefined as never, url: () => '', loadURL: async () => {} }, emit: (e) => events.push(e) });
  const before = new Date(Date.now() + 1);
  await new Promise((r) => setTimeout(r, 5));
  await c.simulateOrderUpdate('2781', 'delivered');
  const updates = events.filter((e) => e.type === 'order.updated');
  expect(updates).toHaveLength(1);
  expect(updates[0]).toMatchObject({ order: { platformOrderId: '2781', status: 'delivered', platformStatus: 'delivered' } });
  expect((await c.listOrders({ since: before })).map((o) => o.platformOrderId)).toEqual(['2781']);
});
