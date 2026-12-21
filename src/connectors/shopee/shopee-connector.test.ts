import { describe, expect, test } from 'vitest';
import meta from '../../../test/fixtures/shopee/order-list-meta.json';
import product from '../../../test/fixtures/shopee/product-list.json';
import text from '../../../test/fixtures/shopee/push-message-text.json';
import { NotLoggedInError } from '../registry';
import type { ConnectorEvent, PageHandle } from '../types';
import { runConnectorContract } from '../contract';
import { ShopeeConnector } from './shopee-connector';
import { DRAIN_SCRIPT, INSTALL_SCRIPT, type TapDrain } from './tap-script';

const SHOP_INFO = { status: 200, redirected: false, finalUrl: '', json: { code: 0, data: { shop_id: 1000001, name: 'Shop Test' } } };

function harness(opts: { url?: string } = {}) {
  let url = opts.url ?? 'https://banhang.shopee.vn/';
  const scripts: string[] = [];
  const drains: (TapDrain | null)[] = [];
  const domReady: (() => void)[] = [];
  const api: Record<string, unknown> = { '/api/selleraccount/shop_info/': SHOP_INFO };
  const loads: string[] = [];
  const page: PageHandle = {
    url: () => url,
    loadURL: async (u) => {
      loads.push(u);
    },
    onDomReady: (cb) => {
      domReady.push(cb);
      return () => domReady.splice(domReady.indexOf(cb), 1);
    },
    executeJavaScript: async <T>(code: string): Promise<T> => {
      scripts.push(code);
      if (code === INSTALL_SCRIPT) return true as T;
      if (code === DRAIN_SCRIPT) return (drains.shift() ?? { frames: [], seen: { url: 'u', name: 'n' }, own: null, dropped: 0 }) as T;
      const path = /"path":"([^"]+)"/.exec(code)?.[1];
      if (path && path in api) return api[path] as T;
      return undefined as T;
    },
  };
  const timers: { fn: () => void; ms: number }[] = [];
  let now = 0;
  const logs: [string, unknown][] = [];
  const connector = new ShopeeConnector({ every: (fn, ms) => (timers.push({ fn, ms }), () => {}), now: () => now, log: (m, d) => logs.push([m, d]) });
  const events: ConnectorEvent[] = [];
  const ctx = { shopId: 's1', worker: page, emit: (e: ConnectorEvent) => void events.push(e) };
  const tick = async (ms: number) => {
    timers.find((t) => t.ms === ms)!.fn();
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  };
  return {
    connector,
    events,
    scripts,
    drains,
    api,
    loads,
    logs,
    timers,
    tick,
    setUrl: (u: string) => void (url = u),
    advance: (ms: number) => void (now += ms),
    ctx,
    attach: () => connector.attach(ctx),
    domReady: () => domReady.forEach((cb) => cb()),
  };
}

describe('ShopeeConnector', () => {
  test('attaching loads Seller Center in the worker view, installs the tap and reports the session', async () => {
    const h = harness();
    await h.attach();
    expect(h.loads).toEqual(['https://banhang.shopee.vn/']);
    expect(h.scripts).toContain(INSTALL_SCRIPT);
    expect(h.timers.map((t) => t.ms).sort((a, b) => a - b)).toEqual([1500, 300_000]);
    expect(h.events).toEqual([{ type: 'session.changed', state: 'ok' }]);
  });

  test('the tap is reinstalled on every new document', async () => {
    const h = harness();
    await h.attach();
    h.scripts.length = 0;
    h.domReady();
    await new Promise((r) => setTimeout(r, 0));
    expect(h.scripts).toEqual([INSTALL_SCRIPT]);
  });

  test('a drained buyer message becomes conversation + message events', async () => {
    const h = harness();
    await h.attach();
    h.events.length = 0;
    h.drains.push({ frames: [text.payload], seen: { url: 'u', name: 'n' }, own: null, dropped: 0 });
    await h.tick(1500);
    expect(h.events.map((e) => e.type)).toEqual(['conversation.updated', 'message.received']);
  });

  test('a frame that does not match is reported once, not guessed', async () => {
    const h = harness();
    await h.attach();
    h.events.length = 0;
    const bad = { ...text.payload, message_content: '{oops' };
    h.drains.push({ frames: [bad, bad], seen: { url: 'u', name: 'n' }, own: null, dropped: 0 });
    await h.tick(1500);
    expect(h.events).toEqual([{ type: 'connector.error', error: 'shopee push: message_content is not JSON' }]);
  });

  test('no chat worker after 20 s: joins it by URL and name; still nothing after 60 s: reports it', async () => {
    const h = harness();
    await h.attach();
    h.events.length = 0;
    const none: TapDrain = { frames: [], seen: null, own: null, dropped: 0 };
    h.drains.push(none, none, { frames: [], seen: null, own: { url: 'u', name: 'n', connections: 1 }, dropped: 0 });
    h.advance(21_000);
    await h.tick(1500);
    expect(h.scripts.some((s) => s.includes('calcConnections') && s.includes('vn_live_seller-push-ws'))).toBe(true);
    h.advance(40_000);
    await h.tick(1500);
    expect(h.events).toEqual([{ type: 'connector.error', error: 'shopee: không đọc được tin (không thấy kênh chat của Seller Center)' }]);
  });

  test('on the login site the shop is logged out, and reading parts skip quietly', async () => {
    const h = harness({ url: 'https://accounts.shopee.vn/seller/login?next=x' });
    await h.attach();
    expect(h.scripts).not.toContain(INSTALL_SCRIPT);
    expect(h.events).toEqual([{ type: 'session.changed', state: 'logged_out' }]);
    await expect(h.connector.listProducts({ limit: 10 })).rejects.toBeInstanceOf(NotLoggedInError);
    await expect(h.connector.listOrders()).rejects.toBeInstanceOf(NotLoggedInError);
  });

  test('after logging in elsewhere, the next session check reloads and reports ok', async () => {
    const h = harness({ url: 'https://accounts.shopee.vn/seller/login' });
    await h.attach();
    h.setUrl('https://banhang.shopee.vn/');
    await h.tick(300_000);
    expect(h.loads).toHaveLength(2);
    expect(h.events.at(-1)).toEqual({ type: 'session.changed', state: 'ok' });
  });

  test('an unknown session result never raises an alert, logs only its shape, and reading waits', async () => {
    const h = harness();
    h.api['/api/selleraccount/shop_info/'] = { status: 200, redirected: false, finalUrl: '', json: { code: 9, data: { secret: 'x' } } };
    await h.attach();
    expect(h.events).toEqual([]);
    expect(h.logs).toEqual([['shopee session unclear', { status: 200, redirect: false, code: 9 }]]);
    await expect(h.connector.listProducts({ limit: 1 })).rejects.toBeInstanceOf(NotLoggedInError);
  });

  test('orders come from the counts call for the shop the session check identified', async () => {
    const h = harness();
    h.api['/api/v3/order/get_order_list_meta_v2'] = { status: 200, redirected: false, finalUrl: '', json: meta };
    await h.attach();
    expect(await h.connector.listOrders()).toEqual([]);
    expect(h.scripts.some((s) => s.includes('get_order_list_meta_v2') && s.includes('1000001'))).toBe(true);
    expect(h.scripts.some((s) => s.includes('search_order_list_index'))).toBe(false);
    expect(h.logs.map((l) => l[0])).toContain('shopee orders present; details are not readable yet');
  });

  test('identity, products and a refused send', async () => {
    const h = harness();
    await h.attach();
    expect(await h.connector.getShopIdentity()).toEqual({ platformShopId: '1000001', name: 'Shop Test' });
    h.api['/api/v3/opt/mpsku/list/v2/get_product_list'] = { status: 200, redirected: false, finalUrl: '', json: product };
    expect((await h.connector.listProducts({ limit: 10 })).map((p) => p.platformProductId)).toEqual(['5000001', '5000002']);
    expect(await h.connector.sendText()).toEqual({ ok: false, error: 'not_supported_yet' });
    expect(await h.connector.listConversations()).toEqual([]);
  });

  test('chats and messages seen since connecting are listed', async () => {
    const h = harness();
    await h.attach();
    h.drains.push({ frames: [text.payload, text.payload], seen: { url: 'u', name: 'n' }, own: null, dropped: 0 });
    await h.tick(1500);
    expect((await h.connector.listConversations()).map((c) => c.platformConversationId)).toEqual(['3000000000000001']);
    expect(await h.connector.getMessages('3000000000000001')).toHaveLength(1);
  });

  test('detaching stops the drain and the session checks', async () => {
    const h = harness();
    await h.attach();
    await h.connector.detach();
    h.events.length = 0;
    h.drains.push({ frames: [text.payload], seen: null, own: null, dropped: 0 });
    await h.tick(1500);
    expect(h.events).toEqual([]);
  });
});

runConnectorContract('shopee (fixtures)', async () => {
  const h = harness();
  h.api['/api/v3/opt/mpsku/list/v2/get_product_list'] = { status: 200, redirected: false, finalUrl: '', json: product };
  h.api['/api/v3/order/get_order_list_meta_v2'] = { status: 200, redirected: false, finalUrl: '', json: meta };
  const frame = (t: string) => {
    const c = JSON.parse(text.payload.message_content) as Record<string, unknown>;
    return { ...text.payload, message_content: JSON.stringify({ ...c, id: `m-${t.length}-${Math.random()}`, content: { text: t } }) };
  };
  return {
    connector: h.connector,
    ctx: h.ctx,
    events: h.events,
    readOnly: true,
    simulateBuyerMessage: async (t: string) => {
      h.drains.push({ frames: [frame(t)], seen: { url: 'u', name: 'n' }, own: null, dropped: 0 });
      await h.tick(1500);
    },
  };
});
