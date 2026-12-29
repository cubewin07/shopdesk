import { afterEach, describe, expect, test } from 'vitest';
import { mcpFixture, resultOf } from './test-helpers';

let f: ReturnType<typeof mcpFixture>;
afterEach(() => f?.feed.dispose());

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const client = await f.connectClient();
  return resultOf(await client.callTool({ name, arguments: args }));
};

describe('MCP tools', () => {
  test('lists exactly the 13 tools and the on_duty prompt', async () => {
    f = mcpFixture();
    const client = await f.connectClient();
    const names = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(
      [
        'escalate',
        'get_conversation',
        'get_handbook',
        'get_order',
        'get_overview',
        'get_product',
        'list_conversations',
        'list_orders',
        'mark_handled',
        'propose_handbook_update',
        'search_products',
        'send_reply',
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
    expect(data).toMatchObject({ paused: false, pendingEscalations: 0, shops: [{ id: f.shop.id, name: 'Shop Hà', platform: 'fake', mode: 'auto', dataAccess: 'connected', needsReply: 1, unread: 1 }] });
  });

  test('get_overview marks shops without a data connector as web_only', async () => {
    f = mcpFixture();
    const shopee = f.repo.create({ platform: 'tiktok', displayName: 'TikTok shop' });
    const { data } = await call('get_overview');
    expect((data as { shops: { id: string; dataAccess: string }[] }).shops.find((s) => s.id === shopee.id)).toMatchObject({ dataAccess: 'web_only' });
  });

  test('list_conversations gives the buyer messages since the shop reply; send_reply sends', async () => {
    f = mcpFixture();
    const b = f.buyer('size M còn không ạ');
    const { data } = await call('list_conversations', { filter: 'needs_reply' });
    const items = data as { id: string; latestMessageId: string; buyerMessagesSinceShopReply: { text: string }[] }[];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: b.conversationId, latestMessageId: b.messageId, buyerMessagesSinceShopReply: [{ text: 'size M còn không ạ' }] });
    const sent = await call('send_reply', { conversation_id: b.conversationId, text: 'Dạ còn ạ', based_on_message_id: b.messageId });
    expect(sent.data).toMatchObject({ status: 'sent' });
  });

  test('a refund request is escalated and shows up as waiting_owner', async () => {
    f = mcpFixture();
    const b = f.buyer('em muốn hoàn tiền');
    expect((await call('send_reply', { conversation_id: b.conversationId, text: 'Dạ shop kiểm tra ạ', based_on_message_id: b.messageId })).data).toMatchObject({ status: 'escalated' });
    const waiting = (await call('list_conversations', { filter: 'waiting_owner' })).data as { id: string; pendingEscalation: unknown }[];
    expect(waiting).toEqual([expect.objectContaining({ id: b.conversationId, pendingEscalation: expect.objectContaining({ category: 'returns' }) })]);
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

  test('no order says who bought it', async () => {
    f = mcpFixture();
    const o = f.order('c1');
    f.orders.upsert(f.shop.id, { ...o, buyerName: 'Trần Thị Mai', updatedAt: new Date(Date.now() + 1000).toISOString() });
    const b = f.buyer('đơn của em sao rồi');
    for (const r of [await call('list_orders', {}), await call('get_order', { shop_id: f.shop.id, order_id: o.platformOrderId }), await call('get_conversation', { conversation_id: b.conversationId })]) {
      expect(r.isError).toBe(false);
      expect(JSON.stringify(r.data)).toContain(o.platformOrderId);
      expect(JSON.stringify(r.data)).not.toMatch(/Mai/);
    }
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

  test('escalate, mark_handled and propose_handbook_update', async () => {
    f = mcpFixture();
    const b = f.buyer('giá sỉ bao nhiêu');
    expect((await call('escalate', { conversation_id: b.conversationId, category: 'discounts', reason: 'hỏi giá sỉ', draft_reply: null })).data).toMatchObject({ status: 'escalated', holding: 'scheduled' });
    const c = f.buyer('ok cảm ơn shop', 'c2');
    expect((await call('mark_handled', { conversation_id: c.conversationId, note: 'cảm ơn' })).data).toEqual({ status: 'handled' });
    const p = (await call('propose_handbook_update', { scope: `shop:${f.shop.id}`, text: 'Giá sỉ từ 10 cái', reason: 'khách hay hỏi' })).data as { proposalId: string };
    expect(f.handbooks.proposals().map((x) => x.id)).toEqual([p.proposalId]);
    expect((await call('propose_handbook_update', { scope: 'evil', text: 'x', reason: 'y' })).isError).toBe(true);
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

  test('out-of-range inputs are rejected', async () => {
    f = mcpFixture();
    expect((await call('list_conversations', { filter: 'all', limit: 100000 })).isError).toBe(true);
    expect((await call('wait_for_events', { timeout_s: 3600 })).isError).toBe(true);
    expect((await call('send_reply', { conversation_id: 'x', text: 'a'.repeat(5001), based_on_message_id: null })).isError).toBe(true);
  });
  describe('autopilot shops (duty lock)', () => {
    const second = () => {
      const s2 = f.repo.update(f.repo.create({ platform: 'fake', displayName: 'Shop Tự Động' }).id, { mode: 'auto' });
      f.inbox.ingestConversation(s2.id, { platformConversationId: 'c9', buyerId: 'b9', buyerName: 'Khách 9', lastMessageAt: new Date().toISOString(), lastMessageFrom: 'buyer', unreadCount: 0 });
      const conversationId = f.inbox.ingestMessage(s2.id, f.message({ platformConversationId: 'c9', text: 'còn hàng không' })).conversationId;
      f.deps.duty.set(s2.id, 'autopilot');
      return { s2, conversationId };
    };

    test('list_conversations hides autopilot shops', async () => {
      f = mcpFixture();
      f.buyer('size M còn không ạ');
      second();
      const items = (await call('list_conversations', { filter: 'needs_reply' })).data as { shopId: string }[];
      expect(items.map((i) => i.shopId)).toEqual([f.shop.id]);
    });

    test('get_overview marks duty per shop', async () => {
      f = mcpFixture();
      const { s2 } = second();
      const { data } = (await call('get_overview')) as { data: { shops: { id: string; duty: string }[] } };
      expect(data.shops.map((s) => [s.id, s.duty])).toEqual(expect.arrayContaining([[f.shop.id, 'mcp'], [s2.id, 'autopilot']]));
    });

    test('wait_for_events drops events of autopilot shops', async () => {
      f = mcpFixture();
      const { s2, conversationId } = second();
      const mine = f.buyer('size M còn không ạ').conversationId;
      const start = (await call('wait_for_events', { timeout_s: 1 })).data as { cursor: string };
      const client = await f.connectClient();
      const pending = client.callTool({ name: 'wait_for_events', arguments: { cursor: start.cursor, timeout_s: 5 } });
      setTimeout(() => {
        f.bus.emit({ type: 'inbox.updated', shopId: s2.id, conversationId, live: true });
        f.bus.emit({ type: 'session.changed', shopId: s2.id, state: 'logged_out' });
        f.bus.emit({ type: 'inbox.updated', shopId: f.shop.id, conversationId: mine, live: true });
      }, 20);
      const events = (resultOf(await pending).data as { events: { kind: string; shopId?: string }[] }).events;
      expect(events.map((e) => [e.kind, e.shopId])).toEqual([
        ['session_alert', s2.id],
        ['buyer_message', f.shop.id],
      ]);
    });

    test('write tools refuse autopilot shops', async () => {
      f = mcpFixture();
      const { conversationId } = second();
      const refused = { status: 'invalid', error: 'autopilot_on_duty' };
      expect((await call('send_reply', { conversation_id: conversationId, text: 'Dạ còn ạ', based_on_message_id: null })).data).toEqual(refused);
      expect((await call('escalate', { conversation_id: conversationId, category: 'returns', reason: 'r', draft_reply: null })).data).toEqual(refused);
      expect((await call('mark_handled', { conversation_id: conversationId })).data).toEqual(refused);
      expect(f.sent).toHaveLength(0);
      expect(f.escalations.pending()).toHaveLength(0);
    });
  });
});
