import { describe, expect, test, vi } from 'vitest';
import orders from '../../../test/fixtures/shopmanager/orders.json';
import { NotImplementedError, SourceUnavailableError } from '../registry';
import type { ConnectorEvent, ShopContext } from '../types';
import { ShopManagerError, type AllowedTool, type ShopManagerClient } from './client';
import { ShopManagerConnector, type SmShopRef } from './shopmanager-connector';

const SHOPEE: SmShopRef = { platform: 'shopee', smShopId: 'sm-shop-shopee-1', sellerId: '1' };
const TIKTOK: SmShopRef = { platform: 'tiktok', smShopId: 'sm-shop-tiktok-1', sellerId: null };

function setup(ref: SmShopRef, data: { orders?: unknown[]; products?: unknown[]; lines?: Record<string, unknown[]>; connected?: boolean } = {}) {
  const calls: { tool: AllowedTool; args: Record<string, unknown> }[] = [];
  const health = { ok: true };
  const client = {
    call: vi.fn(async (tool: AllowedTool, args: Record<string, unknown>, schema: { parse: (x: unknown) => unknown }) => {
      calls.push({ tool, args });
      if (tool.endsWith('_order_search')) return schema.parse({ items: data.orders ?? [], total: (data.orders ?? []).length });
      if (tool === 'sm_tiktok_order_get') {
        const listItem = data.lines?.[String(args.orderId)];
        if (!listItem) throw new ShopManagerError('tool_error', 'not found');
        return schema.parse({ data: { listItem } });
      }
      if (tool === 'sm_system_context') return schema.parse({ data: { sellers: { items: [{ id: ref.smShopId, name: 'S', platform: ref.platform, sellerId: '1', connected: data.connected ?? true }] } } });
      if (tool === 'sm_shopee_product_search') return schema.parse({ items: data.products ?? [], total: 0 });
      return schema.parse({ items: [], total: 0 });
    }),
    health: vi.fn(async () => health.ok),
  };
  let tick: (() => void)[] = [];
  const events: ConnectorEvent[] = [];
  const connector = new ShopManagerConnector(client as unknown as Pick<ShopManagerClient, 'call' | 'health'>, ref, {
    dryRun: true,
    every: (fn) => {
      tick.push(fn);
      return () => (tick = tick.filter((f) => f !== fn));
    },
  });
  const ctx = { shopId: 's', worker: {} as ShopContext['worker'], emit: (e: ConnectorEvent) => events.push(e) } as ShopContext;
  const runTimers = async () => {
    for (const f of tick) f();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { connector, ctx, calls, health, events, runTimers };
}

describe('ShopManagerConnector orders, products, health', () => {
  test('listOrders filters by this shop and maps status', async () => {
    const h = setup(TIKTOK, { orders: [orders.tiktok] });
    const since = new Date('2026-12-01T00:00:00Z');
    const out = await h.connector.listOrders({ since, limit: 500 });
    expect(out).toMatchObject([{ platformOrderId: '580000000000000001', status: 'to_ship' }]);
    expect(h.calls[0]).toEqual({ tool: 'sm_tiktok_order_search', args: { filter: { shopDoc: 'sm-shop-tiktok-1', timeOrder: { $gte: since.toISOString() } }, limit: 100, cursor: '' } });
  });

  test('TikTok orders get the size of each product, asked for once; the price there is not one of a piece', async () => {
    const line = { productName: 'Chảo ví dụ', modelName: '28cm, Mặc định', sku: '', quantity: 2, price: 640000 };
    const h = setup(TIKTOK, { orders: [orders.tiktok], lines: { [orders.tiktok.orderId]: [line, { ...line, modelName: '30cm', quantity: 1 }] } });
    for (let i = 0; i < 2; i++)
      expect((await h.connector.listOrders({}))[0]!.items).toEqual([
        { name: 'Chảo ví dụ', variant: '28cm, Mặc định', quantity: 2, price: 0 },
        { name: 'Chảo ví dụ', variant: '30cm', quantity: 1, price: 0 },
      ]);
    expect(h.calls.filter((c) => c.tool === 'sm_tiktok_order_get')).toHaveLength(1);
  });

  test('60 orders are asked about per read, never cancelled or Shopee ones', async () => {
    const rows = Array.from({ length: 70 }, (_, i) => ({ ...orders.tiktok, orderId: `9${i}`, orderSn: `9${i}` }));
    const h = setup(TIKTOK, { orders: rows, lines: Object.fromEntries(rows.map((r) => [r.orderId, [{ productName: 'A', modelName: 'S', quantity: 1 }]])) });
    const asked = () => h.calls.filter((c) => c.tool === 'sm_tiktok_order_get').length;
    await h.connector.listOrders({});
    expect(asked()).toBe(60);
    await h.connector.listOrders({});
    expect(asked()).toBe(70);
    const cancelled = setup(TIKTOK, { orders: [{ ...orders.tiktok, status: 'ORDER_STATUS_CANCELED' }] });
    await cancelled.connector.listOrders({});
    expect(cancelled.calls.map((c) => c.tool)).toEqual(['sm_tiktok_order_search']);
  });

  test('logged out of the shop, ShopManager only has old orders, and says so', async () => {
    const onPartial = vi.fn();
    await setup(TIKTOK, { orders: [orders.tiktok] }).connector.listOrders({ onPartial });
    expect(onPartial).not.toHaveBeenCalled();
    expect(await setup(TIKTOK, { orders: [orders.tiktok], connected: false }).connector.listOrders({ onPartial })).toHaveLength(1);
    expect(onPartial).toHaveBeenCalledTimes(1);
  });

  test('closed, its orders are "not available now"', async () => {
    const h = setup(TIKTOK);
    vi.spyOn(h.connector['client'], 'call').mockRejectedValue(new ShopManagerError('unreachable', 'down'));
    await expect(h.connector.listOrders({})).rejects.toBeInstanceOf(SourceUnavailableError);
  });

  describe('more orders than one page', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ ...orders.tiktok, orderId: `9${i}`, orderSn: `9${i}` }));
    /** Like ShopManager: a page starts where `cursor` says, and the answer names the next one. `skip` is ignored. */
    const paged = (all: unknown[], next: (at: number) => number | null = (at) => (at + 100 < all.length ? at + 100 : null)) => {
      const h = setup(TIKTOK);
      const cursors: unknown[] = [];
      vi.spyOn(h.connector['client'], 'call').mockImplementation((async (t: AllowedTool, a: Record<string, unknown>, schema: { parse: (x: unknown) => unknown }) => {
        if (t === 'sm_tiktok_order_get') throw new ShopManagerError('tool_error', 'not found');
        cursors.push(a.cursor);
        const at = Number(a.cursor || 0);
        const to = next(at);
        return schema.parse({ items: all.slice(at, at + 100), total: all.length, hasMore: to !== null, nextCursor: to === null ? null : String(to) });
      }) as never);
      return { ...h, cursors };
    };

    test('every page is read, following the cursor', async () => {
      const h = paged(rows(250));
      const onTruncated = vi.fn();
      expect(await h.connector.listOrders({ limit: 2000, onTruncated })).toHaveLength(250);
      expect(h.cursors).toEqual(['', '100', '200']);
      expect(onTruncated).not.toHaveBeenCalled();
    });

    test('a list that repeats its first page stops, and says it was cut short', async () => {
      const h = paged(rows(250), () => 0);
      const onTruncated = vi.fn();
      expect(await h.connector.listOrders({ limit: 2000, onTruncated })).toHaveLength(100);
      expect(onTruncated).toHaveBeenCalledTimes(1);
    });

    test('stopping at the limit is cut short too', async () => {
      const h = paged(rows(250));
      const onTruncated = vi.fn();
      expect(await h.connector.listOrders({ limit: 150, onTruncated })).toHaveLength(150);
      expect(onTruncated).toHaveBeenCalledTimes(1);
    });
  });

  test("a line with more products than ShopManager names keeps the named product's own name", async () => {
    const h = setup(TIKTOK, { orders: [{ ...orders.tiktok, itemSummary: 'Chảo 26cm × 2 (+3 món)', totalQty: 6 }] });
    const [o] = await h.connector.listOrders({});
    expect(o!.items).toEqual([
      { name: 'Chảo 26cm', quantity: 2, price: 0 },
      { name: '+3 món khác', quantity: 4, price: 0, unnamed: true },
    ]);
  });

  test('getOrder throws when no row matches', async () => {
    const h = setup(SHOPEE);
    await expect(h.connector.getOrder('123')).rejects.toThrow(/not found/);
    expect(h.calls[0]?.args).toEqual({ keyword: '123', filter: { shopDoc: 'sm-shop-shopee-1' }, limit: 1 });
  });

  test('shopee listProducts passes a $like name filter', async () => {
    const h = setup(SHOPEE, { products: [{ productId: '9', name: 'Nồi 20cm', sku: null, priceMin: 1, priceMax: 2, stock: 3 }] });
    expect(await h.connector.listProducts({ query: 'nồi', limit: 10 })).toHaveLength(1);
    expect(h.calls[0]).toEqual({ tool: 'sm_shopee_product_search', args: { filter: { shopDoc: 'sm-shop-shopee-1', name: { $like: '%nồi%' } }, limit: 20, skip: 0 } });
  });

  test('tiktok listProducts throws NotImplementedError', async () => {
    await expect(setup(TIKTOK).connector.listProducts({})).rejects.toBeInstanceOf(NotImplementedError);
  });

  test('Shop Manager not answering is no logout: said once as what it is, and ok when it is back', async () => {
    const h = setup(SHOPEE);
    await h.connector.attach(h.ctx);
    const sessions = () => h.events.filter((e) => e.type === 'session.changed').map((e) => e.type === 'session.changed' && e.state);
    await h.runTimers();
    expect(sessions()).toEqual([]); // healthy from the start: nothing to report
    h.health.ok = false;
    await h.runTimers();
    await h.runTimers();
    expect(sessions()).toEqual([]);
    expect(h.events.filter((e) => e.type === 'connector.error')).toMatchObject([{ problem: 'shopmanager_closed' }]);
    h.health.ok = true;
    await h.runTimers();
    expect(sessions()).toEqual(['ok']);
  });

  test('a part that failed is asked for again every five minutes, for as long as it fails', async () => {
    const h = setup(TIKTOK);
    let failed = true;
    await h.connector.attach({ ...h.ctx, syncFailed: () => failed });
    for (let i = 0; i < 4; i++) await h.runTimers();
    expect(h.events).toEqual([]);
    await h.runTimers();
    expect(h.events).toEqual([{ type: 'session.changed', state: 'ok' }]);
    failed = false;
    for (let i = 0; i < 6; i++) await h.runTimers();
    expect(h.events).toHaveLength(1);
  });

  test.each([
    ['unreachable', 'shopmanager_closed'],
    ['unauthorized', 'shopmanager_refused'],
    ['tool_error', 'messages'],
  ] as const)('a poll that fails with %s says %s', async (code, problem) => {
    const h = setup(TIKTOK);
    await h.connector.attach(h.ctx);
    vi.spyOn(h.connector['client'], 'call').mockRejectedValue(new ShopManagerError(code, 'x'));
    await h.runTimers();
    expect(h.events).toMatchObject([{ type: 'connector.error', problem }]);
    // The health check knows only that something is wrong: it repeats what the poll learned.
    h.health.ok = false;
    await h.runTimers();
    expect(h.events.every((e) => e.type === 'connector.error' && e.problem === problem)).toBe(true);
  });

  describe('ratings', () => {
    const DAY = 86_400;
    const NOW_S = 1_798_500_000;
    const since = new Date((NOW_S - 90 * DAY) * 1000);
    const row = (n: number, daysAgo: number, tiktok = false) => {
      const s = NOW_S - Math.round(daysAgo * DAY);
      return { rating: 5, comment: null, product: { id: '1', name: 'Chảo' }, orderCode: `O${n}`, replied: true, time: tiktok ? `${s}000` : s };
    };
    const serve = (ref: SmShopRef, page: (a: Record<string, unknown>) => unknown) => {
      const calls: Record<string, unknown>[] = [];
      const client = {
        call: vi.fn(async (_t: AllowedTool, a: Record<string, unknown>, schema: { parse: (x: unknown) => unknown }) => (calls.push(a), schema.parse(page(a)))),
        health: vi.fn(async () => true),
      };
      return { calls, client, c: new ShopManagerConnector(client as unknown as Pick<ShopManagerClient, 'call' | 'health'>, ref, { dryRun: true, sleep: async () => {} }) };
    };

    test('Shopee: seconds, the next page by cursor, and no further than asked', async () => {
      const all = Array.from({ length: 180 }, (_, i) => row(i, i));
      const h = serve(SHOPEE, (a) => {
        const at = (Number(a.page) - 1) * 50;
        return { items: all.slice(at, at + 50), pagination: { page: a.page, limit: 50, nextCursor: String(at + 50) } };
      });
      const onTruncated = vi.fn();
      const out = await h.c.listReviews({ since, onTruncated });
      expect(out).toHaveLength(91);
      expect(out[0]).toEqual({ platformOrderId: 'O0', platformProductId: '1', productName: 'Chảo', rating: 5, comment: '', replied: true, createdAt: new Date(NOW_S * 1000).toISOString() });
      expect(h.calls).toEqual([{ shopId: 'sm-shop-shopee-1', page: 1, limit: 50 }, { shopId: 'sm-shop-shopee-1', page: 2, limit: 50, cursor: '50' }]);
      expect(h.client.call.mock.calls[0]![0]).toBe('sm_shopee_review_list');
      expect(onTruncated).not.toHaveBeenCalled();
    });

    test('TikTok: milliseconds as text, pages counted up to the total', async () => {
      const all = Array.from({ length: 60 }, (_, i) => row(i, i / 10, true));
      const h = serve(TIKTOK, (a) => ({ items: all.slice((Number(a.page) - 1) * 50, Number(a.page) * 50), pagination: { page: a.page, size: 50, total: 60, next_cursor: 'x' } }));
      const out = await h.c.listReviews({ since });
      expect(out).toHaveLength(60);
      expect(out[0]!.createdAt).toBe(new Date(NOW_S * 1000).toISOString());
      expect(h.calls.map((a) => a.page)).toEqual([1, 2]);
    });

    test('it stops after 20 pages and says that older ones are missing', async () => {
      const h = serve(SHOPEE, (a) => ({ items: Array.from({ length: 50 }, (_, i) => row(Number(a.page) * 100 + i, 1)), pagination: { nextCursor: String(a.page) } }));
      const onTruncated = vi.fn();
      expect(await h.c.listReviews({ since, onTruncated })).toHaveLength(1000);
      expect(onTruncated).toHaveBeenCalledTimes(1);
    });
  });

  test('a poll that failed is reported, and the next one that works says the shop is fine again', async () => {
    const h = setup(TIKTOK);
    await h.connector.attach(h.ctx);
    vi.spyOn(h.connector['client'], 'call').mockRejectedValueOnce(new Error('busy'));
    await h.runTimers();
    expect(h.events.map((e) => e.type)).toEqual(['connector.error']);
    await h.runTimers();
    await h.runTimers();
    expect(h.events.slice(1)).toEqual([{ type: 'session.changed', state: 'ok' }]);
  });

  test('listProducts pages 20 rows at a time so a full listing is complete', async () => {
    const many = Array.from({ length: 230 }, (_, i) => ({ productId: String(i), name: `P${i}`, sku: null, priceMin: 1, priceMax: 1, stock: 1 }));
    const calls: Record<string, unknown>[] = [];
    const client = {
      call: vi.fn(async (_t: AllowedTool, args: Record<string, unknown>, schema: { parse: (x: unknown) => unknown }) => {
        calls.push(args);
        const skip = (args.skip as number | undefined) ?? 0;
        // ShopManager shows at most 20 rows per call whatever the limit (seen live 2026-12-13).
        return schema.parse({ items: many.slice(skip, skip + Math.min(20, args.limit as number)), total: many.length, hasMore: skip + 20 < many.length });
      }),
      health: vi.fn(async () => true),
    };
    const c = new ShopManagerConnector(client as unknown as Pick<ShopManagerClient, 'call' | 'health'>, SHOPEE, { dryRun: true });
    expect(await c.listProducts({ limit: 500 })).toHaveLength(230);
    expect(calls.map((a) => a.skip)).toEqual(Array.from({ length: 12 }, (_, i) => i * 20));
  });
});
