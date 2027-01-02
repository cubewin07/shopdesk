import { describe, expect, test, vi } from 'vitest';
import { NotImplementedError, SourceUnavailableError } from '../registry';
import type { ConnectorEvent, Order, PlatformConnector } from '../types';
import type { OrderTable, PageOrder } from './order-page';
import { TikTokConnector } from './tiktok-connector';

const MIN = 60_000;
const HOUR = 60 * MIN;
const START = Date.parse('2026-12-30T05:00:00.000Z');
const HOME = 'https://seller-vn.tiktok.com/homepage';
const ORDERS = 'https://seller-vn.tiktok.com/order?tab=to_ship';
const LOGIN = 'https://seller-vn.tiktok.com/account/login?redirect_url=x';

const pageOrder = (n: number, status = 111, over: Partial<PageOrder> = {}): PageOrder => ({
  id: `58000000000000000${n}`,
  createdAt: String(START / 1000 - n * 3600),
  total: '100000',
  currency: 'VND',
  status,
  tracking: [],
  lines: [{ name: 'Nắp kính', variant: '16cm', sku: 'NK16', quantity: 1, price: '100000', status }],
  ...over,
});
const table = (orders: PageOrder[], over: Partial<OrderTable> = {}): OrderTable => ({ rows: orders.length, orders, paging: { current: 1, size: 20, total: orders.length }, tab: 'all', loading: false, verification: false, ...over });
/** The same order as Shop Manager tells it: no size, no SKU, no price. */
const spareOrder = (n: number, status: Order['status']): Order => ({
  platformOrderId: `58000000000000000${n}`,
  buyerId: '',
  status,
  platformStatus: `SM_${status}`,
  total: 100000,
  currency: 'VND',
  items: [{ name: 'Nắp kính', quantity: 1, price: 0 }],
  createdAt: new Date(START - n * HOUR).toISOString(),
  updatedAt: new Date(START - n * HOUR).toISOString(),
});

function harness(o: { other?: Partial<PlatformConnector>; workspace?: { url: string; table?: OrderTable | null } } = {}) {
  const st = { now: START, all: table([pageOrder(1)]), landsOn: null as string | null, loads: [] as string[], open: 0, workspace: o.workspace ?? { url: 'about:blank' } };
  const timers: (() => void)[] = [];
  const events: ConnectorEvent[] = [];
  const logs: [string, unknown][] = [];
  const other = o.other && ({ platform: 'tiktok', attach: vi.fn(async () => {}), detach: vi.fn(async () => {}), ...o.other } as unknown as PlatformConnector);
  const connector = new TikTokConnector({ other, now: () => st.now, sleep: async () => {}, every: (fn) => (timers.push(fn), () => {}), log: (m, d) => logs.push([m, d]) });
  const ctx = {
    shopId: 's1',
    worker: { url: () => '', loadURL: vi.fn(), executeJavaScript: vi.fn(), onDomReady: () => () => {} },
    workspace: () => ({ url: () => st.workspace.url, executeJavaScript: async <T,>() => (st.workspace.table ?? null) as T }),
    openOrders: () => {
      st.open += 1;
      let url = '';
      return {
        url: () => st.landsOn ?? url,
        loadURL: async (u: string) => void st.loads.push((url = u)),
        onDomReady: () => () => {},
        executeJavaScript: async <T,>() => ({ ...st.all, tab: new URL(url).searchParams.get('tab') }) as T,
        close: () => void (st.open -= 1),
      };
    },
    emit: (e: ConnectorEvent) => events.push(e),
  };
  const read = async (since = new Date(START - 60 * 24 * HOUR), stored: Order[] = []) => {
    const told = { partial: false, truncated: null as string | null | undefined, unreadable: null as string | null };
    const orders = await connector.listOrders({ since, stored, onPartial: () => (told.partial = true), onTruncated: (from) => (told.truncated = from), onUnreadable: (e) => (told.unreadable = e) });
    return { ...told, orders };
  };
  return {
    st,
    connector,
    events,
    logs,
    other,
    read,
    attach: () => connector.attach(ctx as never),
    watch: async () => {
      for (const t of timers) t();
      await new Promise((r) => setTimeout(r, 0));
    },
    states: () => events.flatMap((e) => (e.type === 'session.changed' ? [e.state] : [])),
    updated: () => events.flatMap((e) => (e.type === 'order.updated' ? [[e.order.platformOrderId.at(-1), e.order.status]] : [])),
  };
}

describe('TikTok orders without Shop Manager', () => {
  test('a page of its own, not in the first minutes after starting, and closed after each read', async () => {
    const h = harness();
    await h.attach();
    expect(await h.read()).toMatchObject({ orders: [], partial: true });
    expect(h.st.loads).toEqual([]);
    h.st.now += 10 * MIN;
    const r = await h.read();
    expect(r).toMatchObject({ partial: false, truncated: null });
    expect(r.orders).toMatchObject([{ platformOrderId: '580000000000000001', status: 'to_ship', items: [{ variant: '16cm', sku: 'NK16', price: 100000 }] }]);
    expect(h.st.loads).toHaveLength(1);
    expect(h.st.open).toBe(0);
  });

  test('one page per read: all orders every 20 minutes, another tab every two hours in between', async () => {
    const h = harness();
    await h.attach();
    const partial: boolean[] = [];
    for (let i = 0; i < 15; i++) {
      h.st.now += 10 * MIN;
      partial.push((await h.read()).partial);
    }
    expect(h.st.loads.map((u) => new URL(u).searchParams.get('tab'))).toEqual(['all', 'shipped', 'all', 'all', 'all', 'all', 'all', 'all', 'cancellation', 'all']);
    expect(partial.slice(0, 4)).toEqual([false, true, false, true]); // only the newest orders count as a read
  });

  test('a full page counts only back to its oldest order', async () => {
    const h = harness();
    h.st.all = table([pageOrder(1), pageOrder(2)], { paging: { current: 1, size: 2, total: 9 } });
    await h.attach();
    h.st.now += 10 * MIN;
    expect((await h.read()).truncated).toBe(new Date(START - 2 * HOUR).toISOString());
  });

  test("TikTok's check stops the page loads until the owner sees orders again", async () => {
    const h = harness();
    h.st.all = table([], { verification: true });
    await h.attach();
    h.st.now += 10 * MIN;
    expect((await h.read()).partial).toBe(true);
    expect(h.states()).toEqual(['verification_required']);
    h.st.now += 5 * HOUR;
    await h.read();
    expect(h.st.loads).toHaveLength(1);
    expect(h.states()).toEqual(['verification_required']); // said once

    h.st.workspace = { url: ORDERS, table: table([pageOrder(3)]) };
    await h.watch();
    expect(h.states()).toEqual(['verification_required', 'ok']);
    h.st.all = table([pageOrder(1)]);
    h.st.now += 10 * MIN;
    expect((await h.read()).partial).toBe(false);
  });

  test('a logged-out shop asks for a login, and is read again after it', async () => {
    const h = harness({ workspace: { url: LOGIN } });
    await h.attach();
    h.st.now += 10 * MIN;
    expect((await h.read()).partial).toBe(true);
    expect(h.states()).toEqual(['logged_out']);
    expect(h.st.loads).toEqual([]); // the shop's page already says it
    h.st.workspace = { url: HOME };
    await h.watch();
    expect(h.states()).toEqual(['logged_out', 'ok']);
    expect((await h.read()).partial).toBe(true); // the owner's pages come first
    h.st.now += 10 * MIN;
    expect((await h.read()).partial).toBe(false);
  });

  test('its own page landing on the login says the same', async () => {
    const h = harness();
    h.st.landsOn = LOGIN;
    await h.attach();
    h.st.now += 10 * MIN;
    await h.read();
    expect(h.states()).toEqual(['logged_out']);
  });

  test("the owner's page still standing where it was doesn't mean the shop is logged in again", async () => {
    const h = harness({ workspace: { url: HOME } });
    h.st.landsOn = LOGIN;
    await h.attach();
    for (let i = 0; i < 3; i++) {
      h.st.now += 10 * MIN;
      await h.read();
      await h.watch();
    }
    expect(h.states()).toEqual(['logged_out']);
    expect(h.st.loads).toHaveLength(1);
    h.st.workspace = { url: LOGIN };
    await h.watch();
    h.st.workspace = { url: HOME };
    await h.watch();
    expect(h.states()).toEqual(['logged_out', 'ok']);
  });

  test('a good read says so once, which clears a warning from an earlier run; an unread shop says nothing', async () => {
    const h = harness({ workspace: { url: HOME } });
    await h.attach();
    await h.read();
    await h.watch();
    expect(h.states()).toEqual([]);
    h.st.now += 10 * MIN;
    await h.read();
    await h.read();
    expect(h.states()).toEqual(['ok']);
  });

  test('a page it does not know is not loaded again for two hours', async () => {
    const h = harness();
    h.st.all = table([], { orders: null, paging: null });
    await h.attach();
    for (let i = 0; i < 12; i++) {
      h.st.now += 10 * MIN;
      expect((await h.read()).partial).toBe(true);
    }
    expect(h.st.loads).toHaveLength(1);
    h.st.now += 10 * MIN;
    await h.read();
    expect(h.st.loads).toHaveLength(2);
    expect(h.states()).toEqual([]);
  });

  test('one order in another format is reported by its fields, and the others are kept', async () => {
    const h = harness();
    h.st.all = table([pageOrder(1), pageOrder(2, 111, { total: '1.000₫' })]);
    await h.attach();
    h.st.now += 10 * MIN;
    const r = await h.read();
    expect(r.orders.map((o) => o.platformOrderId)).toEqual(['580000000000000001']);
    expect(r.unreadable).toBe('tiktok order: total');
    expect(JSON.stringify(h.logs)).not.toContain('1.000');
    expect(r.truncated).toBe(new Date(START - HOUR).toISOString()); // nothing is promised past the order above it
  });

  test('everything else still waits for its own reader', async () => {
    const h = harness();
    await h.attach();
    await expect(h.connector.listConversations({})).rejects.toBeInstanceOf(NotImplementedError);
    await expect(h.connector.listProducts({})).rejects.toBeInstanceOf(NotImplementedError);
    await expect(h.connector.sendText('c1', 'Dạ')).rejects.toBeInstanceOf(NotImplementedError);
    expect(h.connector.listReviews).toBeUndefined();
  });
});

describe("the owner's own order page", () => {
  test('is read while it is open, whichever tab, and only changes are told', async () => {
    const h = harness({ workspace: { url: ORDERS, table: table([pageOrder(1), pageOrder(2)], { tab: 'to_ship' }) } });
    await h.attach();
    await h.watch();
    await h.watch();
    expect(h.updated()).toEqual([['1', 'to_ship'], ['2', 'to_ship']]);
    h.st.workspace.table = table([pageOrder(2, 121)], { tab: 'shipped' });
    await h.watch();
    expect(h.updated().at(-1)).toEqual(['2', 'shipping']);
    expect(h.st.loads).toEqual([]);
  });

  test('left open for hours it is old news: it neither sets an order back nor lifts a stop', async () => {
    const h = harness({ workspace: { url: ORDERS, table: table([pageOrder(1, 111)], { tab: 'to_ship' }) } });
    await h.attach();
    await h.watch();
    h.st.now += 10 * MIN;
    h.st.all = table([pageOrder(1, 121)]);
    await h.read();
    await h.watch();
    expect((await h.read()).orders).toMatchObject([{ status: 'shipping' }]);
    expect(h.updated()).toEqual([['1', 'to_ship']]);
    // Another old tab: what it adds counts, what it says about an order further on doesn't.
    h.st.workspace.table = table([pageOrder(1, 111), pageOrder(2, 111)], { tab: 'to_ship' });
    await h.watch();
    expect(h.updated()).toEqual([['1', 'to_ship'], ['2', 'to_ship']]);

    h.st.all = table([], { verification: true });
    h.st.now += 20 * MIN;
    await h.read();
    expect(h.states().at(-1)).toBe('verification_required');
    await h.watch();
    expect(h.states().at(-1)).toBe('verification_required');
    h.st.workspace.table = table([pageOrder(3)], { tab: 'to_ship' });
    await h.watch();
    expect(h.states().at(-1)).toBe('ok');
  });

  test('other pages are left alone', async () => {
    const h = harness({ workspace: { url: HOME, table: table([pageOrder(1)]) } });
    await h.attach();
    await h.watch();
    expect(h.events).toEqual([]);
  });
});

describe('with Shop Manager as the second source', () => {
  test('it fills in what the page does not show; the page keeps sizes and SKUs; an order only moves forward', async () => {
    const listOrders = vi.fn(async () => [spareOrder(1, 'shipping'), spareOrder(2, 'shipping'), spareOrder(5, 'completed')]);
    const h = harness({ other: { listOrders } });
    h.st.all = table([pageOrder(1, 111), pageOrder(2, 122)], { paging: { current: 1, size: 2, total: 40 } });
    await h.attach();
    h.st.now += 10 * MIN;
    const r = await h.read();
    expect(r).toMatchObject({ partial: false, truncated: null });
    expect(r.orders.map((o) => [o.platformOrderId.at(-1), o.status, o.items[0]!.sku])).toEqual([
      ['1', 'shipping', 'NK16'],
      ['2', 'delivered', 'NK16'],
      ['5', 'completed', undefined],
    ]);
    expect(r.orders.every((o) => o.updatedAt === new Date(h.st.now).toISOString())).toBe(true);
  });

  test("ShopDesk's own page loads only every two hours then", async () => {
    const h = harness({ other: { listOrders: async () => [] } });
    await h.attach();
    for (let i = 0; i < 26; i++) {
      h.st.now += 10 * MIN;
      await h.read();
    }
    expect(h.st.loads.map((u) => new URL(u).searchParams.get('tab'))).toEqual(['all', 'all', 'all']);
  });

  test('cut off from the shop, its old orders are kept but do not count as a read', async () => {
    const h = harness({ other: { listOrders: async (o) => (o.onPartial?.(), [spareOrder(5, 'shipping')]) }, workspace: { url: LOGIN } });
    await h.attach();
    h.st.now += 10 * MIN;
    const r = await h.read();
    expect(r.partial).toBe(true);
    expect(r.orders).toMatchObject([{ status: 'shipping', updatedAt: new Date(START - 5 * HOUR).toISOString() }]);
    expect(h.states()).toEqual(['logged_out']);
  });

  test('a check on its own page is nothing to log in for while Shop Manager reads the shop', async () => {
    const h = harness({ other: { listOrders: async () => [spareOrder(5, 'shipping')] } });
    h.st.all = table([], { verification: true });
    await h.attach();
    h.st.now += 10 * MIN;
    expect((await h.read()).partial).toBe(false);
    expect(h.states()).toEqual(['ok']);
  });

  test('closed, it is as if it were not there; an answer nobody understands is an error', async () => {
    const h = harness({ other: { listOrders: async () => Promise.reject(new SourceUnavailableError('closed')) } });
    await h.attach();
    expect((await h.read()).partial).toBe(true);
    h.st.now += 10 * MIN;
    expect((await h.read()).orders).toHaveLength(1);
    const bad = harness({ other: { listOrders: async () => Promise.reject(new Error('bad_response')) } });
    await bad.attach();
    await expect(bad.read()).rejects.toThrow('bad_response');
  });

  test('orders read before a restart keep their state', async () => {
    const h = harness({ other: { listOrders: async () => [spareOrder(2, 'shipping')] } });
    await h.attach();
    const stored: Order = { ...spareOrder(2, 'delivered'), items: [{ name: 'Nắp kính', variant: '16cm', sku: 'NK16', quantity: 1, price: 100000 }], sourceId: '580000000000000002' };
    expect((await h.read(undefined, [stored])).orders).toMatchObject([{ status: 'delivered', items: [{ sku: 'NK16' }] }]);
  });

  test('chats, replies and ratings go through it, also its messages; it cannot say the login is fine', async () => {
    const other = { listOrders: async () => Promise.reject(new SourceUnavailableError('closed')), listConversations: vi.fn(async () => []), sendText: vi.fn(async () => ({ ok: false as const, error: 'dry_run' })), listReviews: vi.fn(async () => []) };
    const h = harness({ other, workspace: { url: LOGIN } });
    await h.attach();
    await h.connector.listConversations({});
    expect(await h.connector.sendText('c1', 'Dạ')).toEqual({ ok: false, error: 'dry_run' });
    await h.connector.listReviews!({ since: new Date(START) });
    expect(other.listConversations).toHaveBeenCalled();
    await h.read();
    const { emit } = vi.mocked(h.other!.attach).mock.calls[0]![0];
    emit({ type: 'session.changed', state: 'ok' });
    expect(h.states()).toEqual(['logged_out']);
    emit({ type: 'connector.error', error: 'poll', problem: 'messages' });
    expect(h.events.at(-1)).toEqual({ type: 'connector.error', error: 'poll', problem: 'messages' });
    await h.connector.detach();
    expect(h.other!.detach).toHaveBeenCalled();
  });
});
