import { expect, test, vi } from 'vitest';
import { runConnectorContract } from '../contract';
import { connectorFor, NotImplementedError } from '../registry';
import type { ConnectorEvent } from '../types';
import { ShopeeConnector } from '../shopee/shopee-connector';
import { FakeConnector } from './fake-connector';

runConnectorContract('fake', async () => {
  const connector = new FakeConnector();
  const events: ConnectorEvent[] = [];
  const ctx = {
    shopId: 'shop-1',
    worker: { executeJavaScript: async () => undefined as never, url: () => 'about:blank', loadURL: async () => {}, onDomReady: () => () => {} },
    emit: (e: ConnectorEvent) => events.push(e),
  };
  return { connector, ctx, events, simulateBuyerMessage: (text) => connector.simulateBuyerMessage(text), simulateUncertainSend: (delivered) => connector.simulateUncertainSend(delivered) };
});

test('the seeded chats come in the same order even when the clock ticks while they are made', async () => {
  let now = Date.parse('2026-12-05T00:00:00.000Z');
  const clock = vi.spyOn(Date.prototype, 'toISOString').mockImplementation(function (this: Date) {
    return `2026-12-05T00:00:00.${String(now++ % 1000).padStart(3, '0')}Z`;
  });
  try {
    expect((await new FakeConnector().listConversations({}))[0]!.platformConversationId).toBe('conv-buyer_1');
  } finally {
    clock.mockRestore();
  }
});

test('fake connector is seeded with cookware conversations and 5 cookware products', async () => {
  const c = new FakeConnector();
  const conversations = await c.listConversations({});
  expect(conversations).toHaveLength(6);
  expect(conversations.map((conv) => [conv.platformConversationId, conv.buyerName])).toEqual(
    expect.arrayContaining([
      ['conv-buyer_1', 'Khách Hà'],
      ['conv-buyer_2', 'Khách Minh'],
      ['conv-buyer_3', 'Chị Lan'],
    ]),
  );
  expect((await c.getMessages('conv-buyer_1')).map((m) => m.text)).toEqual(['Chảo vân đá 28cm dùng được bếp từ không shop?']);
  expect((await c.getMessages('conv-buyer_2')).map((m) => m.text)).toEqual(['Nồi inox 3 đáy rửa máy rửa bát được không ạ']);
  expect((await c.getMessages('conv-buyer_3')).map((m) => m.text)).toEqual(['Shop ơi đơn của chị bao giờ giao vậy?']);

  const products = await c.listProducts({});
  expect(products).toHaveLength(5);
  expect(products.map((p) => p.name)).toEqual([
    'CHẢO CHỐNG DÍNH VÂN ĐÁ',
    'NỒI INOX 3 ĐÁY',
    'QUÁNH INOX CÓ VUNG',
    'BỘ NỒI INOX 5 MÓN',
    'CHẢO SÂU LÒNG CHỐNG DÍNH',
  ]);
  expect(products[0]!.variants).toEqual([
    { name: '24cm', price: 189000, stock: 12 },
    { name: '26cm', price: 219000, stock: 8 },
    { name: '28cm', price: 249000, stock: 0 },
  ]);
  expect(products[1]!.variants.map((v) => [v.name, v.price])).toEqual([
    ['18cm', 259000],
    ['20cm', 289000],
    ['24cm', 349000],
  ]);
  expect(products[2]!.variants.map((v) => [v.name, v.price])).toEqual([
    ['14cm', 149000],
    ['16cm', 169000],
  ]);
  expect(products[3]!.variants.map((v) => [v.name, v.price])).toEqual([['Mặc định', 1290000]]);
  expect(products[4]!.variants.map((v) => [v.name, v.price])).toEqual([['30cm', 299000]]);
});

test('registry: Shopee gets its own connector; TikTok and Lazada are stubs with real login urls', async () => {
  expect(connectorFor('shopee')).toBeInstanceOf(ShopeeConnector);
  expect(connectorFor('shopee').urls.login).toBe('https://banhang.shopee.vn/');
  const tiktok = connectorFor('tiktok');
  expect(tiktok.urls.login).toBe('https://seller-vn.tiktok.com/');
  expect(connectorFor('lazada').urls.login).toBe('https://sellercenter.lazada.vn/');
  await expect(tiktok.listConversations({})).rejects.toThrow(NotImplementedError);
});

test('registry returns a fake connector for the fake platform', () => {
  expect(connectorFor('fake')).toBeInstanceOf(FakeConnector);
});

test('fake connector is seeded with 4 orders', async () => {
  const c = new FakeConnector();
  const orders = await c.listOrders({});
  expect(orders.map((o) => o.platformOrderId).sort()).toEqual(['2779', '2781', '2790', '2795']);
  expect(orders.map((o) => o.status).sort()).toEqual(['completed', 'return_refund', 'shipping', 'unpaid']);
  expect(await c.listOrders({ status: 'return_refund' })).toMatchObject([{ platformOrderId: '2790', buyerId: 'buyer_2' }]);
  expect(await c.getOrder('2781')).toMatchObject({
    trackingNo: 'SPX0001',
    items: [expect.objectContaining({ name: 'CHẢO CHỐNG DÍNH VÂN ĐÁ' })],
  });
  expect(await c.getOrder('2795')).toMatchObject({
    buyerId: 'buyer_3',
    items: [expect.objectContaining({ name: 'BỘ NỒI INOX 5 MÓN' })],
  });
});

test('simulateOrderUpdate changes the status and emits one order.updated', async () => {
  const c = new FakeConnector();
  const events: ConnectorEvent[] = [];
  await c.attach({ shopId: 's', worker: { executeJavaScript: async () => undefined as never, url: () => '', loadURL: async () => {}, onDomReady: () => () => {} }, emit: (e) => events.push(e) });
  const before = new Date(Date.now() + 1);
  await new Promise((r) => setTimeout(r, 5));
  await c.simulateOrderUpdate('2781', 'delivered');
  const updates = events.filter((e) => e.type === 'order.updated');
  expect(updates).toHaveLength(1);
  expect(updates[0]).toMatchObject({ order: { platformOrderId: '2781', status: 'delivered', platformStatus: 'delivered' } });
  expect((await c.listOrders({ since: before })).map((o) => o.platformOrderId)).toEqual(['2781']);
});

test('seeded messages keep the same ids across launches, so a restart re-ingests nothing', async () => {
  const ids = async (c: FakeConnector) => (await c.getMessages('conv-buyer_1')).map((m) => m.platformMessageId);
  expect(await ids(new FakeConnector())).toEqual(await ids(new FakeConnector()));
});

test('messages and conversations created at runtime never reuse an id from an earlier launch', async () => {
  const a = new FakeConnector();
  const b = new FakeConnector();
  const seeded = new Set((await a.getMessages('conv-buyer_1')).map((m) => m.platformMessageId));
  await a.simulateBuyerMessage('một', 'conv-buyer_1');
  await b.simulateBuyerMessage('hai', 'conv-buyer_1');
  await a.simulateBuyerMessage('khách mới');
  await b.simulateBuyerMessage('khách mới');
  const fresh = async (c: FakeConnector) => (await c.getMessages('conv-buyer_1')).map((m) => m.platformMessageId).filter((id) => !seeded.has(id));
  const [idA] = await fresh(a);
  const [idB] = await fresh(b);
  expect(idA).toBeDefined();
  expect(idA).not.toBe(idB);
  const newConv = async (c: FakeConnector) => (await c.listConversations({})).map((x) => x.platformConversationId).filter((id) => !id.match(/^conv-buyer_[123]$/));
  expect(await newConv(a)).not.toEqual(await newConv(b));
});

test('like a real inbox, the fake has a non-buyer chat, a locked chat and non-text messages', async () => {
  const c = new FakeConnector();
  const conversations = await c.listConversations({});
  const promo = conversations.find((x) => x.counterpart === 'non_buyer');
  expect(promo?.buyerName).toBe('Gia Dụng Official Store');
  expect(conversations.filter((x) => x.counterpart !== 'non_buyer').every((x) => x.counterpart === undefined || x.counterpart === 'buyer')).toBe(true);

  const kinds = new Set<string>();
  for (const conv of conversations) for (const m of await c.getMessages(conv.platformConversationId)) kinds.add(m.kind);
  expect([...kinds].sort()).toEqual(['image', 'order_card', 'product_card', 'sticker', 'text']);

  expect(await c.sendText('conv-buyer_6', 'Dạ em xem ngay ạ')).toEqual({ ok: false, error: 'conversation_locked' });
  expect(await c.sendText('conv-buyer_4', 'Dạ còn ạ')).toMatchObject({ ok: true });
});

test('demo orders are the same on every launch, and none is in the future', async () => {
  const list = async () => {
    const c = new FakeConnector({ demoOrders: true });
    await c.attach({ shopId: 'shop-1', worker: { executeJavaScript: async () => undefined as never, url: () => '', loadURL: async () => {}, onDomReady: () => () => {} }, emit: () => {} });
    return c.listOrders({});
  };
  const [a, b] = [await list(), await list()];
  expect(a.length).toBeGreaterThan(200);
  expect(new Set(a.map((o) => o.platformOrderId)).size).toBe(a.length);
  expect(b.map((o) => o.platformOrderId).slice(-200)).toEqual(a.map((o) => o.platformOrderId).slice(-200));
  expect(a.every((o) => Date.parse(o.createdAt) <= Date.now())).toBe(true);
});
