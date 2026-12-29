import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { OrderStatus } from '../connectors/types';
import { hasDataConnector } from '../core/domain';
import type { InboxItem } from '../core/inbox/inbox-store';
import type { FeedEvent } from '../core/replies/event-feed';
import { fail, ok, UNTRUSTED, type McpDeps } from './deps';

const ORDER_STATUSES = ['unpaid', 'to_confirm', 'to_ship', 'shipping', 'delivered', 'completed', 'cancelled', 'cancel_requested', 'return_refund', 'other'] as const satisfies readonly OrderStatus[];
const Id = z.string().min(1).max(200);

export function registerReadTools(server: McpServer, d: McpDeps): void {
  const shopOf = (id: string) => d.shops.get(id);
  const mcpShop = (shopId: string | undefined) => shopId === undefined || d.duty.holder(shopId) === 'mcp';
  const eventShop = (e: FeedEvent): string | undefined => ('shopId' in e ? e.shopId : 'conversationId' in e ? d.inbox.shopOf(e.conversationId)?.shopId : undefined);

  const summarize = (item: InboxItem) => {
    const shop = shopOf(item.shopId);
    const pending = d.escalations.pendingFor(item.id);
    return {
      id: item.id,
      shopId: item.shopId,
      shopName: shop?.displayName ?? null,
      platform: shop?.platform ?? null,
      buyerId: item.buyerId,
      buyerName: item.buyerName,
      state: item.state,
      needsReply: item.needsReply,
      unreadCount: item.unreadCount,
      lastMessageAt: item.lastMessageAt,
      latestMessageId: d.inbox.stats(item.id).latestMessageId,
      buyerMessagesSinceShopReply: d.inbox.buyerMessagesSinceShopReply(item.id).map((m) => ({ id: m.platformMessageId, kind: m.kind, text: m.text, sentAt: m.sentAt })),
      ownerInstruction: d.escalations.unusedInstruction(item.id)?.ownerText ?? null,
      pendingEscalation: pending ? { id: pending.id, category: pending.category, reason: pending.reason } : null,
    };
  };

  server.registerTool(
    'get_overview',
    {
      description:
        'Start of shift: every shop with platform, status, reply mode, needs-reply and unread counts; pending escalations; whether Claude is paused. ' +
        'dataAccess "web_only" means ShopDesk cannot read that shop yet: its chats are not in the inbox, so zero counts there mean nothing. Never report such a shop as quiet.',
    },
    () => {
      const shops = d.shops.list().map((s) => ({
        id: s.id,
        name: s.displayName,
        platform: s.platform,
        status: s.status,
        dataAccess: hasDataConnector(s) ? ('connected' as const) : ('web_only' as const),
        mode: s.mode,
        duty: d.duty.holder(s.id),
        needsReply: d.inbox.list({ view: 'needs_reply', shopId: s.id }).length,
        unread: d.inbox.list({ view: 'unread', shopId: s.id }).length,
      }));
      const instructions = d.inbox.list({ view: 'all' }).filter((c) => d.escalations.unusedInstruction(c.id)).length;
      return ok({ paused: d.settings.isPaused(), shops, pendingEscalations: d.escalations.pending().length, pendingInstructions: instructions });
    },
  );

  server.registerTool(
    'wait_for_events',
    {
      description:
        'Long-poll for new buyer messages, owner instructions, resolved escalations, delivery failures and session alerts. Returns as soon as something happens, or empty after timeout_s. Pass back the returned cursor. If reset is true, call list_conversations to re-read.',
      inputSchema: { cursor: z.string().max(20).optional(), timeout_s: z.number().int().min(1).max(50).optional() },
    },
    async ({ cursor, timeout_s }, extra) => {
      // Events of autopilot shops are not this session's business; keep waiting if they were all there was.
      const deadline = Date.now() + (timeout_s ?? 50) * 1000;
      for (;;) {
        const r = await d.feed.wait(cursor, Math.max(0, deadline - Date.now()), extra.signal);
        const events = r.events.filter((e) => e.kind === 'paused' || e.kind === 'session_alert' || mcpShop(eventShop(e)));
        if (events.length > 0 || r.events.length === 0 || r.reset || Date.now() >= deadline || extra.signal.aborted) return ok({ ...r, events, paused: d.settings.isPaused() });
        cursor = r.cursor;
      }
    },
  );

  server.registerTool(
    'list_conversations',
    {
      description: `Conversations to work on. filter: needs_reply | unread | waiting_owner | all. Each item has the buyer's messages since the shop's last reply, latestMessageId (pass it as based_on_message_id), any owner instruction to act on, and any pending escalation. ${UNTRUSTED}`,
      inputSchema: { filter: z.enum(['needs_reply', 'unread', 'waiting_owner', 'all']), shop_id: Id.optional(), limit: z.number().int().min(1).max(100).optional() },
    },
    ({ filter, shop_id, limit }) => {
      const items = d.inbox
        .list({ view: filter, shopId: shop_id, limit: 200 })
        .filter((c) => shopOf(c.shopId)?.mode !== 'off' && mcpShop(c.shopId))
        .slice(0, limit ?? 20);
      return ok(items.map(summarize));
    },
  );

  server.registerTool(
    'get_conversation',
    { description: `Full thread (oldest first), buyer info and the buyer's orders in this shop. ${UNTRUSTED}`, inputSchema: { conversation_id: Id, limit: z.number().int().min(1).max(200).optional() } },
    ({ conversation_id, limit }) => {
      const item = d.inbox.get(conversation_id);
      if (!item) return fail('unknown_conversation');
      const messages = d.inbox.messages(conversation_id, limit ?? 50).map((m) => ({ id: m.platformMessageId, sender: m.sender, kind: m.kind, text: m.text, sentAt: m.sentAt }));
      return ok({ conversation: summarize(item), messages, orders: d.orders.forConversation(conversation_id) });
    },
  );

  server.registerTool(
    'list_orders',
    { description: 'Read-only orders, newest first.', inputSchema: { shop_id: Id.optional(), buyer_id: Id.optional(), status: z.enum(ORDER_STATUSES).optional(), limit: z.number().int().min(1).max(200).optional() } },
    ({ shop_id, buyer_id, status, limit }) => ok(d.orders.list({ shopId: shop_id, buyerId: buyer_id, status, limit: limit ?? 50 })),
  );

  server.registerTool('get_order', { description: 'One order by its platform order id.', inputSchema: { shop_id: Id, order_id: Id } }, ({ shop_id, order_id }) => {
    const o = d.orders.get(shop_id, order_id);
    return o ? ok(o) : fail('unknown_order');
  });

  server.registerTool(
    'search_products',
    { description: 'Products of a shop with variants, price and stock. Accent-insensitive. The only source of prices and stock you may quote.', inputSchema: { shop_id: Id, query: z.string().max(100) } },
    ({ shop_id, query }) => ok(d.products.search({ shopId: shop_id, query, limit: 20 })),
  );

  server.registerTool('get_product', { description: 'One product by its platform product id.', inputSchema: { shop_id: Id, product_id: Id } }, ({ shop_id, product_id }) => {
    const p = d.products.get(shop_id, product_id);
    return p ? ok(p) : fail('unknown_product');
  });

  server.registerTool(
    'get_handbook',
    { description: "The shop's handbook: global, platform and shop sections merged, with a version. Follow its tone, rules and facts.", inputSchema: { shop_id: Id } },
    ({ shop_id }) => {
      const shop = shopOf(shop_id);
      return shop ? ok(d.handbooks.merged(shop.id, shop.platform)) : fail('unknown_shop');
    },
  );
}
