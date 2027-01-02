import { describe, expect, test, vi } from 'vitest';
import list from '../../../test/fixtures/shopee/conversation-list.json';
import history from '../../../test/fixtures/shopee/history.json';
import income from '../../../test/fixtures/shopee/order-income.json';
import metrics from '../../../test/fixtures/shopee/key-metrics.json';
import detail from '../../../test/fixtures/shopee/order-detail.json';
import meta from '../../../test/fixtures/shopee/order-list-meta.json';
import product from '../../../test/fixtures/shopee/product-list.json';
import returnList from '../../../test/fixtures/shopee/return-list.json';
import text from '../../../test/fixtures/shopee/push-message-text.json';
import { NotLoggedInError, SourceUnavailableError } from '../registry';
import type { ClosablePage, ConnectorEvent, InputPage, Order, PageHandle, ShopReads } from '../types';
import { runConnectorContract } from '../contract';
import type { OrderCards } from './order-page';
import { ShopeeConnector } from './shopee-connector';
import { DRAIN_SCRIPT, INSTALL_SCRIPT, type TapDrain } from './tap-script';

const SHOP_INFO = { status: 200, redirected: false, finalUrl: '', json: { code: 0, data: { shop_id: 1000001, name: 'Shop Test' } } };

/** A pushed frame for a message in the fixture chat; `own` is a copy of the shop's own message. */
function pushFrame(t: string, own = false, id = `m-${Math.random()}`) {
  const c = JSON.parse(text.payload.message_content) as Record<string, unknown>;
  const mine = own ? { from_id: 2000002, to_id: 2000001, from_user_name: 'shop_test', to_user_name: 'khach_test_01', from_shop_id: 1000001, to_shop_id: 0, send_by_yourself: true } : {};
  return { ...text.payload, message_content: JSON.stringify({ ...c, ...mine, id, content: { text: t } }) };
}

/** Seller Center's chat box: any buyer opens, typed text shows, Enter hands the text to `onEnter`. */
function senderPage(onEnter: (text: string) => void, o: { header?: boolean } = {}) {
  let input = '';
  let focus = '';
  const typed: string[] = [];
  const page: InputPage = {
    url: () => 'https://banhang.shopee.vn/new-webchat/conversations',
    loadURL: async () => {},
    onDomReady: () => () => {},
    executeJavaScript: async <T,>(code: string): Promise<T> => {
      if (code.startsWith('/*sd:find:')) return { x: 1, y: code.includes('find:input') ? 2 : 1 } as T;
      if (code.startsWith('/*sd:state*/')) return { header: o.header ?? true, inputValue: input, verification: false } as T;
      return null as T;
    },
    click: async (_x, y) => void (focus = y === 2 ? 'input' : 'search'),
    pressKey: async (k) => {
      if (k === 'Backspace' && focus === 'input') input = '';
      if (k === 'Enter') {
        typed.push(input);
        onEnter(input);
        input = '';
      }
    },
    insertText: async (t) => void (focus === 'input' && (input += t)),
  };
  return { page, typed };
}

function harness(opts: { url?: string; reads?: ShopReads } = {}) {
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
  const connector = new ShopeeConnector({
    every: (fn, ms) => (timers.push({ fn, ms }), () => {}),
    now: () => now,
    log: (m, d) => logs.push([m, d]),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms >= 15_000 ? 30 : 0)),
    stepMs: 0,
    reads: opts.reads,
  });
  const events: ConnectorEvent[] = [];
  /** What Shopee does when Enter is pressed: by default, push a copy of our own message. */
  let onEnter = (t: string) => {
    drains.push({ frames: [pushFrame(t, true)], seen: { url: 'u', name: 'n' }, own: null, dropped: 0 });
    timers.find((x) => x.ms === 1500)?.fn();
  };
  const sender = senderPage((t) => onEnter(t));
  const ctx: { shopId: string; worker: PageHandle; emit: (e: ConnectorEvent) => void; openSender?: () => InputPage } = {
    shopId: 's1',
    worker: page,
    emit: (e: ConnectorEvent) => void events.push(e),
    openSender: () => sender.page,
  };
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
    sender,
    setOnEnter: (f: (t: string) => void) => void (onEnter = f),
    /** Makes the fixture chat known. `own` seeds it with an earlier reply of ours instead of a buyer message. */
    seedChat: async (own = false) => {
      drains.push({ frames: [pushFrame(own ? 'Dạ shop chào bạn ạ' : 'Shop ơi còn hàng không ạ?', own)], seen: { url: 'u', name: 'n' }, own: null, dropped: 0 });
      await tick(1500);
    },
  };
}

const LIST_PATH = '/webchat/api/v1.2/mini/conversations';
const HISTORY_PATH = '/webchat/api/v1.2/mini/conversations/3000000000000001/messages';

describe('ShopeeConnector older chats', () => {
  test("lists the shop's conversations from Shopee, not only what arrived since connecting", async () => {
    const h = harness();
    h.api[LIST_PATH] = { status: 200, json: list.body };
    await h.attach();
    const all = await h.connector.listConversations({ limit: 50 });
    expect(all.map((c) => [c.platformConversationId, c.buyerName, c.lastMessageFrom, c.counterpart])).toEqual([
      ['3000000000000001', 'khach_test_01', 'buyer', 'buyer'],
      ['3000000000000002', 'khach_test_02', 'seller_human', 'buyer'],
      ['3000000000000003', 'thuong_hieu_khac', 'buyer', 'non_buyer'],
    ]);
    const script = h.scripts.find((c) => c.includes(LIST_PATH))!;
    expect(script).toContain('"method":"POST"');
    expect(script).toContain('\\"direction\\":\\"older\\"');
  });

  test('reads one page of history for a chat, with the shop id, and merges it with pushed messages', async () => {
    const h = harness();
    h.api[HISTORY_PATH] = { status: 200, json: history.body };
    await h.attach();
    await h.seedChat();
    const msgs = await h.connector.getMessages('3000000000000001', { limit: 30 });
    // The pushed message (sent earlier in the fixture's timeline) stays, oldest first; history adds four.
    expect(msgs).toHaveLength(5);
    expect(msgs[0]!.text).toBe('Shop ơi còn hàng không ạ?');
    expect(msgs.slice(1).map((m) => m.platformMessageId)).toEqual(['90000000000000001', '90000000000000002', '90000000000000003', '90000000000000004']);
    const script = h.scripts.find((c) => c.includes(HISTORY_PATH))!;
    expect(script).toContain('"shop_id","1000001"');
    expect(script).toContain('"limit","20"');
    expect(script).toContain('"direction","older"');
  });

  test('a listed older chat can be replied to after a restart', async () => {
    const h = harness();
    h.api[LIST_PATH] = { status: 200, json: list.body };
    await h.attach();
    await h.connector.listConversations({});
    // Without the listing this was `chat_not_found`; now it gets as far as typing into the chat box.
    expect(await h.connector.sendText('3000000000000002', 'Dạ shop chào bạn ạ')).not.toEqual({ ok: false, error: 'chat_not_found' });
    expect(h.sender.typed).toEqual(['Dạ shop chào bạn ạ']);
  });

  test('a payload Shopee changed is a connector error, never a guess', async () => {
    const h = harness();
    h.api[LIST_PATH] = { status: 200, json: { unexpected: true } };
    await h.attach();
    expect(await h.connector.listConversations({})).toEqual([]);
    expect(h.events.filter((e) => e.type === 'connector.error')).toHaveLength(1);
  });

  test('no chat session in the page: falls back to pushed chats without an error', async () => {
    const h = harness();
    h.api[LIST_PATH] = { status: 0, json: null, error: 'no_chat_session' };
    await h.attach();
    await h.seedChat();
    expect((await h.connector.listConversations({})).map((c) => c.platformConversationId)).toEqual(['3000000000000001']);
    expect(h.events.some((e) => e.type === 'connector.error')).toBe(false);
    expect(h.logs.some(([m]) => m.includes('chat history unavailable'))).toBe(true);
  });

  test('a logged-out shop asks Shopee nothing', async () => {
    const h = harness();
    h.api['/api/selleraccount/shop_info/'] = { status: 401, redirected: false, finalUrl: '', json: null };
    await h.attach();
    await h.connector.listConversations({});
    await h.connector.getMessages('3000000000000001', {});
    expect(h.scripts.some((c) => c.includes('/webchat/'))).toBe(false);
  });
});

/** A buyer-side pushed frame for another chat of our shop (fixture list entry 3: another brand's voucher). */
function pushFor(conversationId: string, fromId: number, t: string, id = `m-${Math.random()}`) {
  const c = JSON.parse(text.payload.message_content) as Record<string, unknown>;
  return { ...text.payload, message_content: JSON.stringify({ ...c, conversation_id: conversationId, from_id: fromId, from_user_name: 'thuong_hieu_khac', id, content: { text: t } }) };
}
const drained = (...frames: unknown[]) => ({ frames, seen: { url: 'u', name: 'n' }, own: null, dropped: 0 });

describe('ShopeeConnector classifies a chat it has not seen before delivering it', () => {
  test("another shop's first message is delivered already marked non-buyer", async () => {
    const h = harness();
    h.api[LIST_PATH] = { status: 200, json: list.body };
    await h.attach();
    h.events.length = 0;
    h.drains.push(drained(pushFor('3000000000000003', 2000004, 'Voucher giảm 10% cho bạn')));
    await h.tick(1500);
    expect(h.events.map((e) => e.type)).toEqual(['conversation.updated', 'message.received']);
    const conv = h.events[0] as Extract<ConnectorEvent, { type: 'conversation.updated' }>;
    expect(conv.conversation.counterpart).toBe('non_buyer');
  });

  test('a chat already known is delivered at once, without reading the list again, and keeps its label', async () => {
    const h = harness();
    h.api[LIST_PATH] = { status: 200, json: list.body };
    await h.attach();
    await h.connector.listConversations();
    const reads = h.scripts.filter((c) => c.includes(LIST_PATH)).length;
    h.events.length = 0;
    h.drains.push(drained(pushFor('3000000000000003', 2000004, 'Flash sale')));
    await h.tick(1500);
    expect(h.scripts.filter((c) => c.includes(LIST_PATH))).toHaveLength(reads);
    expect((h.events[0] as Extract<ConnectorEvent, { type: 'conversation.updated' }>).conversation.counterpart).toBe('non_buyer');
  });

  test("two messages of a new chat share one list read and arrive in order", async () => {
    const h = harness();
    h.api[LIST_PATH] = { status: 200, json: list.body };
    await h.attach();
    h.events.length = 0;
    h.drains.push(drained(pushFor('3000000000000003', 2000004, 'một', 'a1'), pushFor('3000000000000003', 2000004, 'hai', 'a2')));
    await h.tick(1500);
    expect(h.scripts.filter((c) => c.includes(LIST_PATH))).toHaveLength(1);
    expect(h.events.filter((e) => e.type === 'message.received').map((e) => (e as Extract<ConnectorEvent, { type: 'message.received' }>).message.text)).toEqual(['một', 'hai']);
  });

  test('if the list cannot be read, the message is still delivered (as a buyer chat)', async () => {
    const h = harness();
    await h.attach();
    h.events.length = 0;
    h.drains.push(drained(pushFor('3000000000000003', 2000004, 'Shop ơi')));
    await h.tick(1500);
    expect(h.events.map((e) => e.type)).toEqual(['conversation.updated', 'message.received']);
    expect((h.events[0] as Extract<ConnectorEvent, { type: 'conversation.updated' }>).conversation.counterpart).toBeUndefined();
  });
});

describe('ShopeeConnector sending', () => {
  test('types into the chat box and is confirmed by the pushed copy', async () => {
    const h = harness();
    await h.attach();
    await h.seedChat();
    const r = await h.connector.sendText('3000000000000001', 'Dạ còn hàng ạ');
    expect(r).toMatchObject({ ok: true });
    expect(h.sender.typed).toEqual(['Dạ còn hàng ạ']);
    expect(h.events.filter((e) => e.type === 'message.sent' && e.message.text === 'Dạ còn hàng ạ')).toHaveLength(1);
  });

  test('no pushed copy after Enter is unconfirmed, never retried', async () => {
    const h = harness();
    await h.attach();
    await h.seedChat();
    h.setOnEnter(() => {});
    expect(await h.connector.sendText('3000000000000001', 'Dạ ạ')).toEqual({ ok: false, error: 'unconfirmed' });
    expect(h.sender.typed).toEqual(['Dạ ạ']);
  });

  test('a copy with different text does not confirm', async () => {
    const h = harness();
    await h.attach();
    await h.seedChat();
    h.setOnEnter((t) => {
      h.drains.push({ frames: [pushFrame(`${t} khác`, true)], seen: { url: 'u', name: 'n' }, own: null, dropped: 0 });
      h.timers.find((x) => x.ms === 1500)!.fn();
    });
    expect(await h.connector.sendText('3000000000000001', 'Dạ ạ')).toEqual({ ok: false, error: 'unconfirmed' });
  });

  test('an unknown chat, a logged-out shop or no sender page are refused before typing', async () => {
    const h = harness();
    await h.attach();
    expect(await h.connector.sendText('nope', 'x')).toEqual({ ok: false, error: 'chat_not_found' });
    await h.seedChat();
    delete h.ctx.openSender;
    expect(await h.connector.sendText('3000000000000001', 'x')).toEqual({ ok: false, error: 'not_supported_yet' });
    const out = harness();
    out.api['/api/selleraccount/shop_info/'] = { status: 401, redirected: false, finalUrl: '', json: null };
    await out.attach();
    expect(await out.connector.sendText('3000000000000001', 'x')).toEqual({ ok: false, error: 'logged_out' });
    expect(h.sender.typed).toEqual([]);
  });

  test('sends run one at a time', async () => {
    const h = harness();
    await h.attach();
    await h.seedChat();
    const [a, b] = await Promise.all([h.connector.sendText('3000000000000001', 'một'), h.connector.sendText('3000000000000001', 'hai')]);
    expect(a).toMatchObject({ ok: true });
    expect(b).toMatchObject({ ok: true });
    expect(h.sender.typed).toEqual(['một', 'hai']);
  });
});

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
    expect(h.events).toEqual([{ type: 'connector.error', error: 'shopee push: message_content is not JSON', problem: 'changed' }]);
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
    expect(h.events).toEqual([{ type: 'connector.error', error: 'shopee: không đọc được tin (không thấy kênh chat của Seller Center)', problem: 'messages' }]);
  });

  test('a lost chat channel is tried again at each session check, and said to be back', async () => {
    const h = harness();
    await h.attach();
    h.events.length = 0;
    const none: TapDrain = { frames: [], seen: null, own: null, dropped: 0 };
    const giveUp = async () => {
      h.drains.push(none, none);
      h.advance(61_000);
      await h.tick(1500);
      await h.tick(1500);
    };
    await giveUp();
    expect(h.events).toMatchObject([{ type: 'connector.error', problem: 'messages' }]);
    await h.tick(300_000);
    expect(h.loads).toHaveLength(2);
    h.domReady();
    await new Promise((r) => setTimeout(r, 0));
    await giveUp();
    expect(h.events).toHaveLength(2);
    await h.tick(1500); // the channel shows up
    expect(h.events.slice(2)).toEqual([{ type: 'session.changed', state: 'ok' }]);
    await h.tick(300_000);
    expect(h.loads).toHaveLength(2);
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

  test('a session that stayed ok is announced again only while the shop is degraded by a failed sync', async () => {
    const h = harness();
    let failed = false;
    await h.connector.attach({ ...h.ctx, syncFailed: () => failed });
    const check = async () => {
      h.timers.find((t) => t.ms === 5 * 60_000)!.fn();
      await new Promise((r) => setTimeout(r, 5));
    };
    await check();
    expect(h.events).toHaveLength(1);
    failed = true;
    await check();
    expect(h.events).toEqual([{ type: 'session.changed', state: 'ok' }, { type: 'session.changed', state: 'ok' }]);
  });

  test('started without a network: the page is loaded again at the next check, and the shop connects', async () => {
    const h = harness();
    delete h.api['/api/selleraccount/shop_info/'];
    const load = h.ctx.worker.loadURL;
    let online = false;
    h.ctx.worker.loadURL = async (u) => {
      await load(u);
      if (online) h.api['/api/selleraccount/shop_info/'] = SHOP_INFO;
    };
    await h.attach();
    expect(h.loads).toHaveLength(1);
    expect(h.events).toEqual([]);
    online = true;
    await h.tick(300_000);
    expect(h.loads).toHaveLength(2);
    expect(h.events).toEqual([{ type: 'session.changed', state: 'ok' }]);
  });

  test('one unclear check does not reload a page that works', async () => {
    const h = harness();
    await h.attach();
    h.api['/api/selleraccount/shop_info/'] = { status: 500, redirected: false, finalUrl: '', json: null };
    await h.tick(300_000);
    h.api['/api/selleraccount/shop_info/'] = SHOP_INFO;
    await h.tick(300_000);
    expect(h.loads).toHaveLength(1);
    expect(h.events).toEqual([{ type: 'session.changed', state: 'ok' }]);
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

  describe('orders read by ShopDesk itself', () => {
    const DETAIL = '/api/v3/order/get_one_order';
    const ok = (json: unknown) => ({ status: 200, redirected: false, finalUrl: '', json });
    /** Seller Center's order page: one order on the first tab, the others empty. */
    function ordersPage(over: Partial<OrderCards> = {}) {
      const st = { opened: 0, closed: 0, loads: [] as string[], open: 0, most: 0 };
      const openOrders = (): ClosablePage => {
        st.opened += 1;
        st.most = Math.max(st.most, ++st.open);
        let url = '';
        return {
          url: () => url,
          loadURL: async (u) => void st.loads.push((url = u)),
          onDomReady: () => () => {},
          executeJavaScript: async <T,>() => {
            const first = !url.includes('type=');
            return { cards: first ? 1 : 0, ids: first ? ['200000000000001'] : [], unreadable: 0, empty: !first, failed: false, verification: false, ...over } as T;
          },
          close: () => void ((st.closed += 1), (st.open -= 1)),
        };
      };
      return { st, openOrders };
    }

    test('order numbers come from its own hidden page, details from the shop page; the hidden page is closed', async () => {
      const h = harness();
      h.api[DETAIL] = ok(detail);
      const o = ordersPage();
      await h.connector.attach({ ...h.ctx, openOrders: o.openOrders });
      expect(h.connector.ordersUnreadable).toBeUndefined();
      const onTruncated = vi.fn();
      const list = await h.connector.listOrders({ since: new Date('2026-12-01'), onTruncated });
      expect(list.map((x) => [x.platformOrderId, x.buyerId, x.status])).toEqual([['261225TEST0001', '3000001', 'shipping']]);
      expect(list[0]!.sourceId).toBe('200000000000001');
      expect(onTruncated).not.toHaveBeenCalled();
      expect(o.st).toMatchObject({ opened: 4, closed: 4, most: 1 }); // a page for each tab
      expect(h.loads.some((u) => u.includes('/portal/sale/order'))).toBe(false); // the chat page stays where it is
    });

    test('two reads at once take turns', async () => {
      const h = harness();
      h.api[DETAIL] = ok(detail);
      const o = ordersPage();
      await h.connector.attach({ ...h.ctx, openOrders: o.openOrders });
      await Promise.all([h.connector.listOrders({}), h.connector.listOrders({})]);
      expect(o.st).toMatchObject({ opened: 5, closed: 5, most: 1 });
    });

    test('after a captcha ShopDesk stops opening the page', async () => {
      const h = harness();
      const o = ordersPage({ verification: true });
      await h.connector.attach({ ...h.ctx, openOrders: o.openOrders });
      await expect(h.connector.listOrders({})).rejects.toThrow(/verification/);
      await expect(h.connector.listOrders({})).rejects.toBeInstanceOf(SourceUnavailableError);
      expect(o.st).toMatchObject({ opened: 1, closed: 1 });
    });

    test('nor does it ask for fees then', async () => {
      const h = harness();
      await h.connector.attach({ ...h.ctx, openOrders: ordersPage({ verification: true }).openOrders });
      await expect(h.connector.listOrders({})).rejects.toThrow(/verification/);
      await expect(h.connector.readSettlements(['A'])).rejects.toBeInstanceOf(SourceUnavailableError);
    });

    test('after the owner logged in again the page is opened again', async () => {
      const h = harness();
      h.api[DETAIL] = ok(detail);
      const refused = ordersPage({ verification: true });
      const fine = ordersPage();
      let open = refused.openOrders;
      await h.connector.attach({ ...h.ctx, openOrders: () => open() });
      await expect(h.connector.listOrders({})).rejects.toThrow(/verification/);
      open = fine.openOrders;
      await expect(h.connector.listOrders({})).rejects.toBeInstanceOf(SourceUnavailableError);
      h.api['/api/selleraccount/shop_info/'] = { status: 401, redirected: false, finalUrl: '', json: null };
      await h.tick(5 * 60_000);
      h.api['/api/selleraccount/shop_info/'] = SHOP_INFO;
      await h.tick(5 * 60_000);
      expect(await h.connector.listOrders({})).toHaveLength(1);
    });

    test("stored orders are asked for again; the unfinished ones are named only when Shopee's own counts agree", async () => {
      const h = harness();
      h.api[DETAIL] = ok(detail);
      const counts = (shipping: number) => {
        const l1 = (n: number) => ({ l1_meta: n });
        h.api['/api/v3/order/get_order_list_meta_v2'] = ok({ code: 0, data: { OrderListTabMeta: [{ all_tab_meta: l1(9), unpaid_tab_meta: l1(0), to_ship_tab_meta: l1(0), shipping_tab_meta: l1(shipping), completed_tab_meta: l1(9) }] } });
      };
      await h.connector.attach({ ...h.ctx, openOrders: ordersPage({ cards: 0, ids: [], empty: true }).openOrders });
      const onOpen = vi.fn();
      const stored: Order = { platformOrderId: '261225TEST0001', sourceId: '200000000000001', buyerId: '', status: 'to_ship', platformStatus: '', total: 1, currency: 'VND', items: [], createdAt: '2026-12-25T00:00:00.000Z', updatedAt: '2026-12-25T00:00:00.000Z' };
      counts(1); // the tabs looked empty, but Shopee counts one
      expect((await h.connector.listOrders({ stored: [stored], onOpen })).map((o) => o.status)).toEqual(['shipping']);
      expect(onOpen).not.toHaveBeenCalled();
      counts(0);
      h.advance(6 * 60 * 60_000);
      await h.connector.listOrders({ onOpen });
      expect(onOpen).toHaveBeenCalledWith([]);
    });

    describe('with Shop Manager as the spare', () => {
      const spare = (list: Order[] = [{ platformOrderId: 'A1', updatedAt: '2026-12-01T00:00:00.000Z' } as Order]) => ({ listOrders: vi.fn(async () => list), getOrder: vi.fn() }) satisfies ShopReads;

      test('it is not asked while ShopDesk can read the orders itself', async () => {
        const reads = spare();
        const h = harness({ reads });
        h.api[DETAIL] = ok(detail);
        await h.connector.attach({ ...h.ctx, openOrders: ordersPage().openOrders });
        expect((await h.connector.listOrders({})).map((o) => o.platformOrderId)).toEqual(['261225TEST0001']);
        expect(reads.listOrders).not.toHaveBeenCalled();
      });

      test('it steps in when the order page asks for verification, with what it says now', async () => {
        const reads = spare();
        const h = harness({ reads });
        await h.connector.attach({ ...h.ctx, openOrders: ordersPage({ verification: true }).openOrders });
        h.advance(60_000);
        expect(await h.connector.listOrders({})).toEqual([{ platformOrderId: 'A1', updatedAt: '1970-01-01T00:01:00.000Z' }]);
        expect(await h.connector.listOrders({})).toHaveLength(1);
        expect(h.logs.filter(([m]) => m === 'shopee orders read through the spare source')).toHaveLength(2);
      });

      test('when it fails too, the reason is the one of the shop itself', async () => {
        const reads = spare();
        reads.listOrders.mockRejectedValue(new SourceUnavailableError('ShopManager (unreachable)'));
        const h = harness({ reads });
        await h.connector.attach({ ...h.ctx, openOrders: ordersPage({ verification: true }).openOrders });
        await expect(h.connector.listOrders({})).rejects.toThrow(/verification/);
      });
    });

    test('an order in an unknown format is reported by field name', async () => {
      const h = harness();
      h.api[DETAIL] = ok({ code: 0, data: { ...detail.data, total_price: 'abc' } });
      await h.connector.attach({ ...h.ctx, openOrders: ordersPage().openOrders });
      const onUnreadable = vi.fn();
      await expect(h.connector.listOrders({ onUnreadable })).rejects.toThrow();
      expect(onUnreadable).toHaveBeenCalledTimes(1);
      expect(onUnreadable.mock.calls[0]![0]).toContain('data.total_price');
      expect(onUnreadable.mock.calls[0]![0]).not.toContain('abc');
    });
  });

  test('where there is no hidden page, orders come from the helper source, even before the login check', async () => {
    const order = { platformOrderId: 'A1' } as Order;
    const reads = { listOrders: vi.fn(async () => [order]), getOrder: vi.fn(async () => order) };
    const c = new ShopeeConnector({ reads });
    expect(c.ordersUnreadable).toBeUndefined();
    const since = new Date();
    expect(await c.listOrders({ since, limit: 5 })).toEqual([order]);
    expect(reads.listOrders).toHaveBeenCalledWith({ since, limit: 5 });
    expect(await c.getOrder('A1')).toBe(order);
  });

  describe('counts for today', () => {
    const META = '/api/v3/order/get_order_list_meta_v2';
    const METRICS = '/api/mydata/v2/homepage/key-metrics/';
    const ok = (json: unknown) => ({ status: 200, redirected: false, finalUrl: '', json });

    test('order counts and today\'s orders and visitors, never the sales figure', async () => {
      const h = harness();
      h.api[META] = ok(meta);
      h.api[METRICS] = ok(metrics);
      await h.attach();
      expect(await h.connector.getShopToday()).toEqual({ unpaid: 0, toShip: 1, shipping: 1, orders: 4, visitors: 57 });
      expect(h.connector.ordersUnreadable).toBe(true);
    });

    test('when Shopee refuses the metrics, the order counts stay and it is not asked again', async () => {
      const h = harness();
      h.api[META] = ok(meta);
      h.api[METRICS] = { status: 403, redirected: false, finalUrl: '', json: null };
      await h.attach();
      expect(await h.connector.getShopToday()).toEqual({ unpaid: 0, toShip: 1, shipping: 1 });
      await h.connector.getShopToday();
      expect(h.scripts.filter((s) => s.includes('key-metrics'))).toHaveLength(1);
    });

    test('logged out, nothing is asked', async () => {
      const h = harness({ url: 'https://accounts.shopee.vn/seller/login' });
      await h.attach();
      await expect(h.connector.getShopToday()).rejects.toBeInstanceOf(NotLoggedInError);
      expect(h.scripts.some((s) => s.includes('key-metrics'))).toBe(false);
    });
  });

  describe('fees of finished orders', () => {
    const INCOME = '/api/v4/accounting/pc/seller_income/income_detail/get_order_income_components';
    const CODE = '261210FAKE0001';
    const asked = (h: ReturnType<typeof harness>) => h.scripts.filter((s) => s.includes(INCOME)).length;

    test("are read in the shop's own page", async () => {
      const h = harness();
      h.api[INCOME] = { status: 200, redirected: false, finalUrl: '', json: income };
      await h.attach();
      expect((await h.connector.readSettlements([CODE])).map((r) => r.lines?.map((l) => l.net))).toEqual([[265_300, -149_000]]);
    });

    test('after a refusal Shopee is left alone until the owner logs in again', async () => {
      const h = harness();
      h.api[INCOME] = { status: 403, redirected: false, finalUrl: '', json: null };
      await h.attach();
      expect(await h.connector.readSettlements([CODE])).toEqual([]);
      await expect(h.connector.readSettlements([CODE])).rejects.toBeInstanceOf(SourceUnavailableError);
      expect(asked(h)).toBe(1);
      h.api['/api/selleraccount/shop_info/'] = { status: 401, redirected: false, finalUrl: '', json: null };
      await h.tick(5 * 60_000);
      h.api['/api/selleraccount/shop_info/'] = SHOP_INFO;
      await h.tick(5 * 60_000);
      await h.connector.readSettlements([CODE]);
      expect(asked(h)).toBe(2);
    });

    test('logged out, nothing is asked', async () => {
      const h = harness({ url: 'https://accounts.shopee.vn/seller/login' });
      await h.attach();
      await expect(h.connector.readSettlements([CODE])).rejects.toBeInstanceOf(NotLoggedInError);
      expect(asked(h)).toBe(0);
    });
  });

  describe('returns', () => {
    const RETURNS = '/api/v4/seller_center/return/return_list/get_exceptional_case_list';
    const asked = (h: ReturnType<typeof harness>) => h.scripts.filter((s) => s.includes(RETURNS)).length;

    test("are read in the shop's own page", async () => {
      const h = harness();
      h.api[RETURNS] = { status: 200, redirected: false, finalUrl: '', json: returnList };
      await h.attach();
      const { returns, complete } = await h.connector.listReturns({ full: false });
      expect(complete).toBe(true);
      expect(returns.map((r) => r.platformOrderId)).toEqual(['261220FAKE0001', '261218FAKE0002', '261215FAKE0003']);
    });

    test('after a refusal Shopee is left alone until the owner logs in again', async () => {
      const h = harness();
      h.api[RETURNS] = { status: 418, redirected: false, finalUrl: '', json: null };
      await h.attach();
      expect(await h.connector.listReturns({ full: true })).toEqual({ returns: [], complete: false });
      await expect(h.connector.listReturns({ full: true })).rejects.toBeInstanceOf(SourceUnavailableError);
      expect(asked(h)).toBe(1);
      h.api['/api/selleraccount/shop_info/'] = { status: 401, redirected: false, finalUrl: '', json: null };
      await h.tick(5 * 60_000);
      h.api['/api/selleraccount/shop_info/'] = SHOP_INFO;
      await h.tick(5 * 60_000);
      await h.connector.listReturns({ full: false });
      expect(asked(h)).toBe(2);
    });

    test('logged out, nothing is asked', async () => {
      const h = harness({ url: 'https://accounts.shopee.vn/seller/login' });
      await h.attach();
      await expect(h.connector.listReturns({ full: false })).rejects.toBeInstanceOf(NotLoggedInError);
      expect(asked(h)).toBe(0);
    });
  });

  test('a verification asked for by one kind of read stops the other too; a refusal stops only its own', async () => {
    const INCOME = '/api/v4/accounting/pc/seller_income/income_detail/get_order_income_components';
    const RETURNS = '/api/v4/seller_center/return/return_list/get_exceptional_case_list';
    const answer = (status: number, json: unknown = null) => ({ status, redirected: false, finalUrl: '', json });
    const asked = (h: ReturnType<typeof harness>, path: string) => h.scripts.filter((s) => s.includes(path)).length;
    for (const [bad, stops] of [[answer(200, { code: 90309999 }), true], [answer(429), true], [answer(403), false]] as const) {
      const h = harness();
      h.api[INCOME] = bad;
      h.api[RETURNS] = answer(200, returnList);
      await h.attach();
      await h.connector.readSettlements(['A']);
      await h.connector.listReturns({ full: false }).catch(() => undefined);
      expect(asked(h, RETURNS) === 0).toBe(stops);
    }
    const h = harness();
    h.api[RETURNS] = answer(200, { error: 90309999 });
    await h.attach();
    await h.connector.listReturns({ full: false });
    await expect(h.connector.readSettlements(['A'])).rejects.toBeInstanceOf(SourceUnavailableError);
    expect(asked(h, INCOME)).toBe(0);
  });

  test('identity and products', async () => {
    const h = harness();
    await h.attach();
    expect(await h.connector.getShopIdentity()).toEqual({ platformShopId: '1000001', name: 'Shop Test' });
    h.api['/api/v3/opt/mpsku/list/v2/get_product_list'] = { status: 200, redirected: false, finalUrl: '', json: product };
    expect((await h.connector.listProducts({ limit: 10 })).map((p) => p.platformProductId)).toEqual(['5000001', '5000002']);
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
  // The contract lists conversations right after attach: Shopee only knows chats seen since connecting.
  const attach = h.connector.attach.bind(h.connector);
  h.connector.attach = async (ctx) => {
    await attach(ctx);
    await h.seedChat(true);
  };
  let delivered = true;
  h.setOnEnter((t) => {
    if (!delivered) return;
    h.drains.push({ frames: [pushFrame(t, true)], seen: { url: 'u', name: 'n' }, own: null, dropped: 0 });
    h.timers.find((x) => x.ms === 1500)!.fn();
  });
  return {
    connector: h.connector,
    ctx: h.ctx,
    events: h.events,
    simulateUncertainSend: (d: boolean) => void (delivered = d),
    simulateBuyerMessage: async (t: string) => {
      h.drains.push({ frames: [pushFrame(t)], seen: { url: 'u', name: 'n' }, own: null, dropped: 0 });
      await h.tick(1500);
    },
  };
});
