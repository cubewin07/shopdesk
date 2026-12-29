import { describe, expect, test } from 'vitest';
import { ordersForClaude } from '../core/orders/orders-for-claude';
import { replyFixture } from '../core/replies/test-helpers';
import { lookupTools } from './lookup-tools';

const setup = () => {
  const f = replyFixture();
  const other = f.repo.create({ platform: 'fake', displayName: 'Shop khác' });
  f.products.upsert(f.shop.id, { platformProductId: 'p1', name: 'ÁO THUN BASIC', variants: [{ name: 'M', price: 129000, stock: 12 }] });
  f.products.upsert(other.id, { platformProductId: 'p9', name: 'ÁO THUN KHÁC', variants: [{ name: 'M', price: 99000, stock: 3 }] });
  const mine = f.order('c1');
  f.orders.upsert(other.id, { ...mine, platformOrderId: 'o-other' });
  const tools = lookupTools(f.shop.id, { ...f, orders: ordersForClaude(f.orders) }, 'none');
  const run = (name: string, input: unknown) => JSON.parse(tools.find((t) => t.name === name)!.run(input)) as unknown;
  return { f, other, mine, tools, run };
};

describe('lookup tools', () => {
  test('offers exactly the read-only tools', () => {
    expect(setup().tools.map((t) => t.name).sort()).toEqual(['get_conversation_history', 'get_order', 'get_product', 'list_orders', 'search_products']);
  });

  test("lookup tools are scoped to the conversation's shop", () => {
    const { run, mine } = setup();
    expect(run('search_products', { query: 'áo thun' })).toEqual([expect.objectContaining({ platformProductId: 'p1' })]);
    expect(run('get_product', { product_id: 'p9' })).toEqual({ error: 'unknown_product' });
    expect(run('get_order', { order_id: 'o-other' })).toEqual({ error: 'unknown_order' });
    expect((run('list_orders', {}) as { platformOrderId: string }[]).map((o) => o.platformOrderId)).toEqual([mine.platformOrderId]);
  });

  test('no order says who bought it', () => {
    const { f, mine, run } = setup();
    f.orders.upsert(f.shop.id, { ...mine, buyerName: 'Trần Thị Mai', updatedAt: new Date(Date.now() + 1000).toISOString() });
    expect(f.orders.get(f.shop.id, mine.platformOrderId)!.buyerName).toBe('Trần Thị Mai');
    for (const r of [run('list_orders', {}), run('get_order', { order_id: mine.platformOrderId })]) {
      expect(JSON.stringify(r)).toContain(mine.platformOrderId);
      expect(JSON.stringify(r)).not.toMatch(/Mai/);
    }
    // @ts-expect-error the app's own orders have names, so the tools can't be given them
    lookupTools(f.shop.id, f, 'none');
  });

  test('search_products returns price and stock', () => {
    expect(setup().run('search_products', { query: 'ao thun' })).toEqual([expect.objectContaining({ name: 'ÁO THUN BASIC', variants: [{ name: 'M', price: 129000, stock: 12 }] })]);
  });

  test('inputs are validated by schema', () => {
    const t = setup().tools.find((x) => x.name === 'search_products')!;
    expect(t.input.safeParse({ query: 'a'.repeat(101) }).success).toBe(false);
    expect(t.input.safeParse({ query: 'áo' }).success).toBe(true);
  });

  test('get_conversation_history returns the thread oldest first', () => {
    const { f } = setup();
    const { conversationId } = f.buyer('một');
    f.buyer('hai');
    const t = lookupTools(f.shop.id, { ...f, orders: ordersForClaude(f.orders) }, conversationId).find((x) => x.name === 'get_conversation_history')!;
    expect((JSON.parse(t.run({})) as { text: string }[]).map((m) => m.text)).toEqual(['một', 'hai']);
  });
});
