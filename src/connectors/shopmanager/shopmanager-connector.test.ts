import { describe, expect, test, vi } from 'vitest';
import shopeeSearch from '../../../test/fixtures/shopmanager/shopee_search.json';
import tiktokSearch from '../../../test/fixtures/shopmanager/tiktok_search.json';
import type { ConnectorEvent, ShopContext } from '../types';
import { ShopManagerError, type AllowedTool, type ShopManagerClient } from './client';
import { ShopManagerConnector, type SmShopRef } from './shopmanager-connector';

type Msg = { _id: string; sendBy: string; senderRole?: string; text: string; timeChat: string; type: string };
const buyer = (id: string, t: string, text = 'hỏi'): Msg => ({ _id: id, sendBy: 'customer', senderRole: 'customer', text, timeChat: t, type: 'text' });
const shop = (id: string, t: string): Msg => ({ _id: id, sendBy: 'shop', senderRole: 'shop', text: 'Dạ', timeChat: t, type: 'text' });

/** A fake ShopManager: search rows per platform, messages per local conversation id, and a call log. */
function fakeClient(opts: { search?: unknown; messages?: Record<string, Msg[]>; healthy?: boolean }) {
  const calls: { tool: AllowedTool; args: Record<string, unknown> }[] = [];
  const state = { search: opts.search ?? shopeeSearch, messages: opts.messages ?? {}, healthy: opts.healthy ?? true };
  const client = {
    calls,
    state,
    call: vi.fn(async (tool: AllowedTool, args: Record<string, unknown>, schema: { parse: (x: unknown) => unknown }) => {
      calls.push({ tool, args });
      if (tool.endsWith('_chat_search')) return schema.parse((args.skip as number) > 0 ? { items: [], total: 0 } : state.search);
      if (tool.endsWith('_message_list')) {
        const all = state.messages[String(args.id)] ?? [];
        const offset = (args.offset as number | undefined) ?? 0;
        return schema.parse({ items: all.slice(offset, offset + 20), total: all.length });
      }
      if (tool.endsWith('_chat_reply') || tool === 'sm_shopee_chat_send_card') return schema.parse({ ok: true });
      if (tool === 'sm_chat_unread_list') return schema.parse({ items: [] });
      if (tool === 'sm_shopee_product_search') {
        const f = args.filter as { productId?: string; shopDoc?: string };
        const mine = f.productId === '222' && f.shopDoc === 'sm-shop-shopee-1';
        return schema.parse({ items: mine ? [{ productId: '222', name: 'Nồi inox 304 18cm', priceMin: 100000, stock: 3 }] : [], total: mine ? 1 : 0 });
      }
      throw new Error(`unexpected tool ${tool}`);
    }),
    health: vi.fn(async () => state.healthy),
  };
  return client;
}

const SHOPEE: SmShopRef = { platform: 'shopee', smShopId: 'sm-shop-shopee-1', sellerId: '115905104' };
const TIKTOK: SmShopRef = { platform: 'tiktok', smShopId: 'sm-shop-tiktok-1', sellerId: null };

function harness(client: ReturnType<typeof fakeClient>, ref: SmShopRef = SHOPEE, dryRun = true) {
  const events: ConnectorEvent[] = [];
  const dryRuns: unknown[] = [];
  const connector = new ShopManagerConnector(client as unknown as Pick<ShopManagerClient, 'call' | 'health'>, ref, { dryRun, onDryRun: (c) => dryRuns.push(c), every: () => () => {} });
  const ctx = { shopId: 'local-shop', worker: {} as ShopContext['worker'], emit: (e: ConnectorEvent) => events.push(e) } as ShopContext;
  return { connector, ctx, events, dryRuns, received: () => events.filter((e) => e.type === 'message.received') };
}

describe('ShopManagerConnector', () => {
  test("listConversations returns only this shop's rows", async () => {
    const { connector } = harness(fakeClient({}));
    const convs = await connector.listConversations({});
    expect(convs.map((c) => c.platformConversationId)).toEqual(['loc-conv-1']);
  });

  describe('all chats (ShopDesk shows them, not only answers the waiting ones)', () => {
    const row = (n: number, at: string) => ({ ...shopeeSearch.items[0], _id: `loc-${n}`, conversationId: `90${n}`, username: `b${n}`, timeLasted: at });
    const waiting = row(0, '2026-12-01T00:00:00.000Z');
    const answered = Array.from({ length: 30 }, (_, i) => row(i + 1, `2026-12-12T00:00:${String(59 - i).padStart(2, '0')}.000Z`));

    function allChats() {
      const byTime = [...answered, waiting];
      const c = fakeClient({ messages: { 'loc-0': [buyer('w1', '2026-12-01T00:00:00Z')], 'loc-1': [buyer('a1', '2026-12-12T00:00:00Z'), shop('a2', '2026-12-12T00:00:59Z')] } });
      const base = c.call.getMockImplementation()!;
      c.call.mockImplementation(async (tool, args, schema) => {
        if (!tool.endsWith('_chat_search')) return base(tool, args, schema);
        const all = args.sort === 'unReply' ? [waiting, ...byTime.filter((r) => r !== waiting)] : byTime;
        const skip = (args.skip as number) ?? 0;
        return schema.parse({ items: all.slice(skip, skip + 20), total: all.length });
      });
      const events: ConnectorEvent[] = [];
      const connector = new ShopManagerConnector(c as unknown as Pick<ShopManagerClient, 'call' | 'health'>, SHOPEE, { dryRun: true, allChats: true, every: () => () => {} });
      const ctx = { shopId: 's', worker: {} as ShopContext['worker'], emit: (e: ConnectorEvent) => events.push(e) } as ShopContext;
      return { c, connector, ctx, byTime, messages: () => events.flatMap((e) => (e.type === 'message.received' || e.type === 'message.sent' ? [`${e.type}:${e.message.platformMessageId}`] : [])) };
    }

    test('lists answered chats as well, page after page, the waiting ones first in line', async () => {
      const h = allChats();
      expect((await h.connector.listConversations({ limit: 50 })).length).toBe(31);
      const few = await h.connector.listConversations({ limit: 5 });
      expect(few).toHaveLength(5);
      expect(few.map((x) => x.platformConversationId)).toContain('loc-0');
    });

    test("a reply made on another device arrives with the next poll, and what the list already showed isn't new", async () => {
      const h = allChats();
      await h.connector.attach(h.ctx);
      for (const x of await h.connector.listConversations({ limit: 50 })) await h.connector.getMessages(x.platformConversationId);
      await h.connector.refresh();
      expect(h.messages()).toEqual([]);
      h.c.state.messages['loc-1']!.push(shop('a3', '2026-12-13T00:00:00Z'));
      h.byTime[0] = row(1, '2026-12-13T00:00:00.000Z');
      await h.connector.refresh();
      expect(h.messages()).toEqual(['message.sent:a3']);
    });
  });

  test('a new chat that was answered elsewhere before ShopDesk saw it arrives with its messages', async () => {
    const run = async (allChats: boolean) => {
      const c = fakeClient({ messages: { 'loc-conv-1': [] } });
      const events: ConnectorEvent[] = [];
      const connector = new ShopManagerConnector(c as unknown as Pick<ShopManagerClient, 'call' | 'health'>, SHOPEE, { dryRun: true, allChats, every: () => () => {} });
      const base = c.call.getMockImplementation()!;
      let listed = false;
      c.call.mockImplementation(async (tool, args, schema) => (tool.endsWith('_chat_search') && !listed ? schema.parse({ items: [], total: 0 }) : base(tool, args, schema)));
      await connector.attach({ shopId: 's', worker: {} as ShopContext['worker'], emit: (e: ConnectorEvent) => events.push(e) } as ShopContext);
      await connector.refresh();
      listed = true;
      c.state.messages['loc-conv-1'] = [buyer('q', '2026-12-13T00:00:00Z'), shop('a', '2026-12-13T00:01:00Z')];
      await connector.refresh();
      return events.flatMap((e) => (e.type === 'message.received' || e.type === 'message.sent' ? [`${e.type}:${e.message.platformMessageId}`] : []));
    };
    expect(await run(true)).toEqual(['message.received:q', 'message.sent:a']);
    expect(await run(false)).toEqual([]); // the chat agent only wants what waits for an answer
  });

  test('getMessages reads the newest page for shopee', async () => {
    const msgs = Array.from({ length: 25 }, (_, i) => buyer(`m${i}`, `2026-12-13T00:00:${String(i).padStart(2, '0')}.000Z`));
    const c = fakeClient({ messages: { 'loc-conv-1': msgs } });
    const { connector } = harness(c);
    const out = await connector.getMessages('loc-conv-1', { limit: 20 });
    expect(out.map((m) => m.platformMessageId)).toEqual(msgs.slice(5).map((m) => m._id));
    expect(c.calls.at(-1)?.args).toMatchObject({ id: 'loc-conv-1', offset: 5 });
  });

  test('poll emits each message once and the first pass is only a baseline', async () => {
    const c = fakeClient({ messages: { 'loc-conv-1': [buyer('m1', '2026-12-13T01:00:00Z')] } });
    const h = harness(c);
    await h.connector.attach(h.ctx);
    await h.connector.refresh(); // baseline: nothing emitted
    expect(h.received()).toHaveLength(0);
    c.state.messages['loc-conv-1']!.push(buyer('m2', '2026-12-13T02:00:00Z', 'còn hàng không'));
    c.state.search = { ...shopeeSearch, items: [{ ...shopeeSearch.items[0], timeLasted: '2026-12-13T02:00:00.000Z' }, shopeeSearch.items[1]] };
    await h.connector.refresh();
    await h.connector.refresh();
    expect(h.received().map((e) => e.type === 'message.received' && e.message.text)).toEqual(['còn hàng không']);
  });

  test('detect finds a conversation by platform id and emits only its unanswered buyer tail', async () => {
    const c = fakeClient({ messages: { 'loc-conv-1': [buyer('old', '2026-12-01T00:00:00Z'), shop('s1', '2026-12-01T00:01:00Z'), buyer('new', '2026-12-13T02:00:00Z', 'mới')] } });
    const h = harness(c);
    await h.connector.attach(h.ctx);
    expect(await h.connector.detect('900000000000000001')).toBe(true);
    expect(h.received().map((e) => e.type === 'message.received' && e.message.platformMessageId)).toEqual(['new']);
    expect(h.events.some((e) => e.type === 'conversation.updated')).toBe(true);
  });

  test('detect returns false when the conversation is unknown', async () => {
    const h = harness(fakeClient({}));
    await h.connector.attach(h.ctx);
    expect(await h.connector.detect('does-not-exist')).toBe(false);
    expect(await h.connector.findByPlatformConversationId('900000000000000002')).toBeNull(); // another shop's row
  });

  test('dry run never calls a reply tool and returns dry_run', async () => {
    const c = fakeClient({});
    const h = harness(c);
    await h.connector.listConversations({});
    expect(await h.connector.sendText('loc-conv-1', 'Dạ còn ạ')).toEqual({ ok: false, error: 'dry_run' });
    expect(c.calls.some((x) => x.tool.endsWith('_chat_reply'))).toBe(false);
    expect(h.dryRuns).toEqual([{ conversationId: 'loc-conv-1', chars: 8 }]);
  });

  test('live send calls sm_shopee_chat_reply with the platform conversation id', async () => {
    const c = fakeClient({ messages: { 'loc-conv-1': [] } });
    const h = harness(c, SHOPEE, false);
    await h.connector.attach(h.ctx);
    await h.connector.listConversations({});
    const res = await h.connector.sendText('loc-conv-1', 'Dạ còn ạ');
    expect(res).toMatchObject({ ok: true });
    expect(c.calls.find((x) => x.tool === 'sm_shopee_chat_reply')?.args).toEqual({ shopId: 'sm-shop-shopee-1', conversationId: '900000000000000001', text: 'Dạ còn ạ' });
  });

  test('live send to an unknown conversation fails without calling reply', async () => {
    const c = fakeClient({});
    const h = harness(c, SHOPEE, false);
    expect(await h.connector.sendText('nope', 'x')).toEqual({ ok: false, error: 'unknown_conversation' });
    expect(c.calls.some((x) => x.tool.endsWith('_chat_reply'))).toBe(false);
  });

  test('tiktok live send calls sm_tiktok_chat_reply with the local id', async () => {
    const c = fakeClient({ search: tiktokSearch, messages: { 'loc-tt-1': [] } });
    const h = harness(c, TIKTOK, false);
    await h.connector.attach(h.ctx);
    await h.connector.listConversations({});
    await h.connector.sendText('loc-tt-1', 'Dạ');
    expect(c.calls.find((x) => x.tool === 'sm_tiktok_chat_reply')?.args).toEqual({ id: 'loc-tt-1', shopId: 'sm-shop-tiktok-1', text: 'Dạ' });
  });

  test("getSessionState can't tell when Shop Manager doesn't answer", async () => {
    const h = harness(fakeClient({ healthy: false }));
    expect(await h.connector.getSessionState()).toBe('unknown');
  });

  test('detect on a thread ShopManager has not synced asks it to fetch unread chats, then re-reads', async () => {
    const c = fakeClient({ messages: { 'loc-conv-1': [] } });
    const base = c.call.getMockImplementation()!;
    c.call.mockImplementation(async (tool, args, schema) => {
      if (tool === 'sm_chat_unread_list') {
        c.state.messages['loc-conv-1'] = [buyer('n1', '2026-12-13T05:00:00Z', 'alo shop')];
        c.calls.push({ tool, args });
        return schema.parse({ items: [] });
      }
      return base(tool, args, schema);
    });
    const h = harness(c);
    await h.connector.attach(h.ctx);
    expect(await h.connector.detect('900000000000000001')).toBe(true);
    expect(c.calls.find((x) => x.tool === 'sm_chat_unread_list')?.args).toEqual({ shopIds: ['sm-shop-shopee-1'] });
    expect(h.received().map((e) => e.type === 'message.received' && e.message.text)).toEqual(['alo shop']);
  });

  test('detect returns false when the thread stays empty after the unread fetch', async () => {
    const c = fakeClient({ messages: { 'loc-conv-1': [] } });
    const base = c.call.getMockImplementation()!;
    c.call.mockImplementation(async (tool, args, schema) => (tool === 'sm_chat_unread_list' ? schema.parse({ items: [] }) : base(tool, args, schema)));
    const h = harness(c);
    await h.connector.attach(h.ctx);
    expect(await h.connector.detect('900000000000000001')).toBe(false);
  });

  test('send re-reads ShopManager and refuses when the shop already replied', async () => {
    const c = fakeClient({ messages: { 'loc-conv-1': [buyer('b1', '2026-12-13T01:00:00Z')] } });
    const h = harness(c, SHOPEE, false);
    await h.connector.attach(h.ctx);
    await h.connector.listConversations({});
    await h.connector.getMessages('loc-conv-1');
    c.state.messages['loc-conv-1']!.push(shop('s1', '2026-12-13T01:01:00Z')); // owner answered by hand in ShopManager
    expect(await h.connector.sendText('loc-conv-1', 'Dạ')).toEqual({ ok: false, error: 'stale_shop_replied' });
    expect(c.calls.some((x) => x.tool.endsWith('_chat_reply'))).toBe(false);
    expect(h.events.some((e) => e.type === 'message.sent' && e.message.platformMessageId === 's1')).toBe(true);
  });

  test('send refuses when the buyer wrote again since ShopDesk last read the thread', async () => {
    const c = fakeClient({ messages: { 'loc-conv-1': [buyer('b1', '2026-12-13T01:00:00Z')] } });
    const h = harness(c, SHOPEE, false);
    await h.connector.attach(h.ctx);
    await h.connector.listConversations({});
    await h.connector.getMessages('loc-conv-1');
    c.state.messages['loc-conv-1']!.push(buyer('b2', '2026-12-13T01:02:00Z', 'à mà thôi'));
    expect(await h.connector.sendText('loc-conv-1', 'Dạ')).toEqual({ ok: false, error: 'stale_buyer_wrote' });
    expect(c.calls.some((x) => x.tool.endsWith('_chat_reply'))).toBe(false);
  });

  test('dry run also reports a stale reply instead of dry_run', async () => {
    const c = fakeClient({ messages: { 'loc-conv-1': [buyer('b1', '2026-12-13T01:00:00Z')] } });
    const h = harness(c);
    await h.connector.listConversations({});
    await h.connector.getMessages('loc-conv-1');
    c.state.messages['loc-conv-1']!.push(shop('s1', '2026-12-13T01:01:00Z'));
    expect(await h.connector.sendText('loc-conv-1', 'Dạ')).toEqual({ ok: false, error: 'stale_shop_replied' });
    expect(h.dryRuns).toEqual([]);
  });

  describe('send and confirm (a reply must never reach a buyer twice)', () => {
    /** The reply call fails with `code`; `delivered` says whether ShopManager had sent it anyway. */
    async function failingSend(code: ShopManagerError['code'], delivered: boolean, opts: { rereadFails?: boolean } = {}) {
      const c = fakeClient({ messages: { 'loc-conv-1': [buyer('b1', '2026-12-13T01:00:00Z')] } });
      const h = harness(c, SHOPEE, false);
      await h.connector.attach(h.ctx);
      await h.connector.listConversations({});
      await h.connector.getMessages('loc-conv-1');
      const real = c.call.getMockImplementation()!;
      let replied = false;
      c.call.mockImplementation(async (tool, args, schema) => {
        if (tool === 'sm_shopee_chat_reply') {
          replied = true;
          if (delivered) c.state.messages['loc-conv-1']!.push({ _id: 's-echo', sendBy: 'shop', senderRole: 'shop', text: ' Dạ còn  ạ ', timeChat: '2026-12-13T01:05:00Z', type: 'text' });
          throw new ShopManagerError(code, `${code}!`);
        }
        if (replied && opts.rereadFails && tool.endsWith('_message_list')) throw new ShopManagerError('unreachable', 'down');
        return real(tool, args, schema);
      });
      return { h, c, res: await h.connector.sendText('loc-conv-1', 'Dạ còn ạ') };
    }

    test('a timeout whose reply did reach the buyer counts as sent', async () => {
      const { res, h } = await failingSend('unreachable', true);
      expect(res).toMatchObject({ ok: true });
      expect(h.events.some((e) => e.type === 'message.sent' && e.message.platformMessageId === 's-echo')).toBe(true);
    });

    test.each(['unreachable', 'bad_response', 'http_error'] as const)('%s with no sign of the reply is unconfirmed, never a retryable error', async (code) => {
      const { res } = await failingSend(code, false);
      expect(res).toEqual({ ok: false, error: 'unconfirmed' });
    });

    test('an uncertain failure whose re-read also fails is unconfirmed', async () => {
      const { res } = await failingSend('unreachable', false, { rereadFails: true });
      expect(res).toEqual({ ok: false, error: 'unconfirmed' });
    });

    test('ShopManager refusing the reply is a definite failure, kept for the usual retries', async () => {
      const { res } = await failingSend('tool_error', false);
      expect(res).toEqual({ ok: false, error: 'tool_error!' });
    });
  });

  describe('sendProductCard', () => {
    async function live(dryRun = false) {
      const c = fakeClient({ messages: { 'loc-conv-1': [] } });
      const h = harness(c, SHOPEE, dryRun);
      await h.connector.attach(h.ctx);
      await h.connector.listConversations({});
      return { c, h };
    }

    test("sends a card for a product of this shop, by the platform conversation id", async () => {
      const { c, h } = await live();
      expect(await h.connector.sendProductCard('loc-conv-1', '222')).toMatchObject({ ok: true });
      expect(c.calls.find((x) => x.tool === 'sm_shopee_chat_send_card')?.args).toEqual({ shopId: 'sm-shop-shopee-1', conversationId: '900000000000000001', type: 'product', productId: '222' });
    });

    test("refuses a product that is not in this shop's catalogue", async () => {
      const { c, h } = await live();
      expect(await h.connector.sendProductCard('loc-conv-1', '999')).toEqual({ ok: false, error: 'product_not_in_shop' });
      expect(c.calls.some((x) => x.tool === 'sm_shopee_chat_send_card')).toBe(false);
    });

    test('dry run sends no card', async () => {
      const { c, h } = await live(true);
      expect(await h.connector.sendProductCard('loc-conv-1', '222')).toEqual({ ok: false, error: 'dry_run' });
      expect(c.calls.some((x) => x.tool === 'sm_shopee_chat_send_card')).toBe(false);
    });

    test('TikTok has no product cards in ShopManager', async () => {
      const c = fakeClient({ search: tiktokSearch });
      const h = harness(c, TIKTOK, false);
      expect(await h.connector.sendProductCard('loc-tt-1', '222')).toEqual({ ok: false, error: 'unsupported' });
    });
  });

  describe('owner sends (from Telegram)', () => {
    test('a conversation not loaded yet is found by its local id before sending', async () => {
      const c = fakeClient({ messages: { 'loc-conv-1': [] } });
      const h = harness(c, SHOPEE, false);
      expect(await h.connector.sendText('loc-conv-1', 'Dạ', { fresh: false })).toMatchObject({ ok: true });
      expect(c.calls.find((x) => x.tool === 'sm_shopee_chat_reply')?.args).toMatchObject({ conversationId: '900000000000000001' });
    });

    test('fresh: false sends even when the shop replied last (the owner typed it)', async () => {
      const c = fakeClient({ messages: { 'loc-conv-1': [buyer('b1', '2026-12-13T00:00:00.000Z'), shop('s1', '2026-12-13T00:01:00.000Z')] } });
      const h = harness(c, SHOPEE, false);
      await h.connector.attach(h.ctx);
      await h.connector.listConversations({});
      expect(await h.connector.sendText('loc-conv-1', 'Dạ', { fresh: false })).toMatchObject({ ok: true });
      expect(await h.connector.sendText('loc-conv-1', 'Dạ')).toEqual({ ok: false, error: 'stale_shop_replied' });
    });
  });

  test('detect on a TikTok chat ShopManager has not listed yet asks it to fetch unread chats, then finds it', async () => {
    const c = fakeClient({ search: { items: [], total: 0 }, messages: { 'loc-tt-1': [buyer('t1', '2026-12-13T06:43:00Z', 'shop ơi')] } });
    const base = c.call.getMockImplementation()!;
    c.call.mockImplementation(async (tool, args, schema) => {
      if (tool === 'sm_chat_unread_list') {
        c.state.search = tiktokSearch;
        c.calls.push({ tool, args });
        return schema.parse({ items: [] });
      }
      return base(tool, args, schema);
    });
    const h = harness(c, TIKTOK);
    await h.connector.attach(h.ctx);
    expect(await h.connector.detect('7700000000000000001')).toBe(true);
    expect(c.calls.find((x) => x.tool === 'sm_chat_unread_list')?.args).toEqual({ shopIds: ['sm-shop-tiktok-1'] });
  });

  test('a TikTok chat ShopManager has, but without the message Sapo saw, is not a match', async () => {
    const c = fakeClient({ search: tiktokSearch, messages: { 'loc-tt-1': [buyer('t1', '2026-12-13T06:43:00Z', 'shop ơi')] } });
    const h = harness(c, TIKTOK);
    await h.connector.attach(h.ctx);
    expect(await h.connector.detect('7700000000000000001', '2026-12-13T06:43:30Z')).toBe(true);
    expect(await h.connector.detect('7700000000000000001', '2026-12-13T09:00:00Z')).toBe(false);
  });
});
