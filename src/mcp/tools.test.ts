import { afterEach, describe, expect, test } from 'vitest';
import { mcpFixture, resultOf } from './test-helpers';

let f: ReturnType<typeof mcpFixture>;
afterEach(() => f?.feed.dispose());

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const client = await f.connectClient();
  return resultOf(await client.callTool({ name, arguments: args }));
};

describe('MCP tools', () => {
  test('lists exactly the 9 read tools and the on_duty prompt', async () => {
    f = mcpFixture();
    const client = await f.connectClient();
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(
      [
        'get_conversation',
        'get_handbook',
        'get_order',
        'get_overview',
        'get_product',
        'list_conversations',
        'list_orders',
        'search_products',
        'wait_for_events',
      ].sort(),
    );
    const prompt = await client.getPrompt({ name: 'on_duty' });
    const text = (prompt.messages[0]!.content as { text: string }).text;
    expect(text).toContain('wait_for_events');
    expect(text).toContain('get_handbook');
  });

  test('tool descriptions that return buyer text say it is untrusted', async () => {
    f = mcpFixture();
    const tools = (await (await f.connectClient()).listTools()).tools;
    for (const name of ['list_conversations', 'get_conversation']) {
      expect(tools.find((t) => t.name === name)?.description).toMatch(/untrusted data/i);
    }
  });

  test('get_overview shows shops, pause state and counts', async () => {
    f = mcpFixture();
    f.buyer('size M còn không ạ');
    const { data } = await call('get_overview');
    expect(data).toMatchObject({ paused: false, pendingEscalations: 0, shops: [{ id: f.shop.id, name: 'Shop Hà', platform: 'fake', mode: 'auto', needsReply: 1, unread: 1 }] });
  });

  test('off-mode shops are not listed', async () => {
    f = mcpFixture();
    f.buyer('alo');
    f.repo.update(f.shop.id, { mode: 'off' });
    expect((await call('list_conversations', { filter: 'all' })).data).toEqual([]);
  });

  test('get_conversation returns messages and linked orders', async () => {
    f = mcpFixture();
    f.order('c1');
    const b = f.buyer('đơn của em sao rồi');
    const { data } = await call('get_conversation', { conversation_id: b.conversationId });
    expect(data).toMatchObject({ conversation: { id: b.conversationId }, messages: [{ id: b.messageId, sender: 'buyer', text: 'đơn của em sao rồi' }], orders: [{ status: 'shipping' }] });
    expect((await call('get_conversation', { conversation_id: 'nope' })).isError).toBe(true);
  });

  test('orders and products are readable', async () => {
    f = mcpFixture();
    const o = f.order('c1');
    f.products.upsert(f.shop.id, { platformProductId: 'p1', name: 'ÁO THUN BASIC', variants: [{ name: 'M', price: 129000, stock: 12 }] });
    expect((await call('list_orders', { buyer_id: 'buyer_c1' })).data).toEqual([expect.objectContaining({ platformOrderId: o.platformOrderId })]);
    expect((await call('get_order', { shop_id: f.shop.id, order_id: o.platformOrderId })).data).toMatchObject({ total: 129000 });
    expect((await call('get_order', { shop_id: f.shop.id, order_id: 'nope' })).isError).toBe(true);
    expect((await call('search_products', { shop_id: f.shop.id, query: 'ao thun' })).data).toEqual([expect.objectContaining({ name: 'ÁO THUN BASIC' })]);
    expect((await call('get_product', { shop_id: f.shop.id, product_id: 'p1' })).data).toMatchObject({ variants: [{ stock: 12 }] });
  });

  test('get_handbook returns the merged handbook', async () => {
    f = mcpFixture();
    const { data } = await call('get_handbook', { shop_id: f.shop.id });
    expect(data).toMatchObject({ version: 'g1.p0.s0', text: expect.stringContaining('Tin nhắn giữ khách') });
  });

  test('wait_for_events times out empty, and returns an event emitted during the wait', async () => {
    f = mcpFixture();
    const empty = (await call('wait_for_events', { timeout_s: 1 })).data as { cursor: string; events: unknown[]; paused: boolean };
    expect(empty).toMatchObject({ events: [], paused: false, reset: false });
    const client = await f.connectClient();
    const pending = client.callTool({ name: 'wait_for_events', arguments: { cursor: empty.cursor, timeout_s: 5 } });
    setTimeout(() => f.settings.setPaused(true), 20);
    expect(resultOf(await pending).data).toMatchObject({ events: [{ kind: 'paused', paused: true }], paused: true });
  });
});
