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
