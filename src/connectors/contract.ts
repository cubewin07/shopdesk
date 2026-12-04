import { describe, expect, test } from 'vitest';
import { NotImplementedError } from './registry';
import type { ConnectorEvent, Order, PlatformConnector, ShopContext } from './types';

/** Orders/products are optional until a platform's connector implements them (stubs throw). */
async function ordersOrSkip(c: PlatformConnector): Promise<Order[] | null> {
  try {
    return await c.listOrders({});
  } catch (e) {
    if (e instanceof NotImplementedError) return null;
    throw e;
  }
}

export interface ContractHarness {
  connector: PlatformConnector;
  ctx: ShopContext;
  events: ConnectorEvent[];
  simulateBuyerMessage(text: string): Promise<void>;
}

/** Shared behaviour every platform connector must satisfy. */
export function runConnectorContract(name: string, make: () => Promise<ContractHarness>): void {
  describe(`connector contract: ${name}`, () => {
    test('getSessionState returns one of the known states', async () => {
      const h = await make();
      await h.connector.attach(h.ctx);
      expect(['ok', 'logged_out', 'verification_required', 'unknown']).toContain(await h.connector.getSessionState());
    });

    test('a buyer message produces exactly one message.received event from the buyer', async () => {
      const h = await make();
      await h.connector.attach(h.ctx);
      await h.simulateBuyerMessage('Shop ơi còn size M không ạ?');
      const received = h.events.filter((e) => e.type === 'message.received');
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({ type: 'message.received', message: { sender: 'buyer', text: 'Shop ơi còn size M không ạ?' } });
    });

    test('listConversations includes the conversation that received the message', async () => {
      const h = await make();
      await h.connector.attach(h.ctx);
      await h.simulateBuyerMessage('alo');
      const ev = h.events.find((e) => e.type === 'message.received');
      const convs = await h.connector.listConversations({});
      expect(ev && ev.type === 'message.received' && convs.map((c) => c.platformConversationId)).toContain(
        ev && ev.type === 'message.received' ? ev.message.platformConversationId : 'missing',
      );
    });

    test('sendText succeeds and then emits message.sent', async () => {
      const h = await make();
      await h.connector.attach(h.ctx);
      const [conv] = await h.connector.listConversations({});
      expect(conv).toBeDefined();
      const res = await h.connector.sendText(conv!.platformConversationId, 'Dạ còn ạ');
      expect(res).toMatchObject({ ok: true });
      expect(h.events.some((e) => e.type === 'message.sent' && e.message.text === 'Dạ còn ạ')).toBe(true);
    });

    test('listed orders have items and a non-negative total, and getOrder finds them', async () => {
      const h = await make();
      await h.connector.attach(h.ctx);
      const orders = await ordersOrSkip(h.connector);
      if (!orders) return;
      for (const o of orders) {
        expect(o.items.length).toBeGreaterThan(0);
        expect(o.total).toBeGreaterThanOrEqual(0);
      }
      if (orders[0]) expect((await h.connector.getOrder(orders[0].platformOrderId)).platformOrderId).toBe(orders[0].platformOrderId);
    });

    test('listProducts with a query only returns matching names', async () => {
      const h = await make();
      await h.connector.attach(h.ctx);
      if (!(await ordersOrSkip(h.connector))) return;
      const all = await h.connector.listProducts({});
      const word = all[0]?.name.split(' ')[0]?.toLowerCase();
      if (!word) return;
      const found = await h.connector.listProducts({ query: word });
      expect(found.length).toBeGreaterThan(0);
      for (const p of found) expect(p.name.toLowerCase()).toContain(word);
    });
  });
}
