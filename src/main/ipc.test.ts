import { beforeEach, describe, expect, test, vi } from 'vitest';
import { AnswersStore } from '../core/answers/answers-store';
import { AuditLog } from '../core/audit';
import { EscalationsStore } from '../core/escalations/escalations-store';
import { EventBus } from '../core/events';
import { HandbookStore } from '../core/handbooks/handbook-store';
import { InboxStore, type InboxItem } from '../core/inbox/inbox-store';
import { OrdersStore } from '../core/orders/orders-store';
import { ProductsStore } from '../core/orders/products-store';
import { Outbox } from '../core/outbox/outbox';
import { ChatHolds } from '../core/replies/chat-holds';
import { ReplyService } from '../core/replies/reply-service';
import { Settings } from '../core/settings';
import { MemorySecretStore } from '../core/secrets';
import { Overview, type OverviewReport } from '../core/stats/overview';
import { ReviewsStore } from '../core/reviews/reviews-store';
import { ShopSyncStore } from '../core/stats/shop-sync-store';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import { CHANNELS } from '../shared/ipc';
import { ConnectorHost } from './connectors/connector-host';
import { DownloadRegistry } from './browser/downloads';
import { registerIpc, type IpcMainLike } from './ipc';
import { ShopManager } from './shops/shop-manager';
import type { ViewHost } from './shops/view-host';

const navCalls: { shopId: string; cmd: unknown; homeUrl: string }[] = [];
const noopViews: ViewHost = {
  navigate: (shopId, cmd, homeUrl) => void navCalls.push({ shopId, cmd, homeUrl }),
  navState: (shopId) => ({ shopId, url: 'fake-seller://center/', title: 'T', canGoBack: false, canGoForward: true, loading: false }),
  createShopViews: async () => {},
  show: () => {},
  destroyShopViews: async () => {},
  clearPartition: async () => {},
  workerPage: () => ({ executeJavaScript: async () => undefined as never, url: () => '', loadURL: async () => {}, onDomReady: () => () => {} }),
  loadWorkspace: async () => {},
};

class FakeIpcMain implements IpcMainLike {
  handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
  handle(channel: string, fn: (event: unknown, ...args: unknown[]) => unknown) {
    this.handlers.set(channel, fn);
  }
  on(channel: string, fn: (event: unknown, ...args: unknown[]) => void) {
    this.handlers.set(channel, fn);
  }
  async invoke(channel: string, ...args: unknown[]) {
    return this.handlers.get(channel)!({}, ...args);
  }
}

let ipc: FakeIpcMain;
let bus: EventBus;
let sent: { channel: string; payload: unknown }[];
let bounds: unknown[];
let db: ReturnType<typeof openDb>;
let downloads: DownloadRegistry;
let holds: ChatHolds;
let revealed: string[];
let opened: string[] = [];

beforeEach(() => {
  db = openDb(':memory:');
  bus = new EventBus();
  downloads = new DownloadRegistry();
  revealed = [];
  const repo = new ShopsRepo(db);
  const audit = new AuditLog(db);
  const inbox = new InboxStore(db);
  const outbox = new Outbox({ db, inbox, bus, audit, platformOf: (id) => repo.get(id)?.platform ?? null });
  const orders = new OrdersStore(db);
  const products = new ProductsStore(db);
  const host = new ConnectorHost({ repo, inbox, outbox, orders, products, reviews: new ReviewsStore(db), sync: new ShopSyncStore(db), bus, views: noopViews, sleep: () => new Promise(() => {}) });
  const settings = new Settings(db, bus);
  holds = new ChatHolds({ bus, inbox, outbox });
  const replies = new ReplyService({
    inbox,
    escalations: new EscalationsStore(db, inbox),
    handbooks: new HandbookStore(db),
    settings,
    orders,
    answers: new AnswersStore(db),
    audit,
    bus,
    shopOf: (id) => repo.get(id),
    send: (req) => host.send(req),
    outbox,
    holds,
  });
  const manager = new ShopManager({
    repo,
    bus,
    audit,
    secrets: new MemorySecretStore(),
    views: noopViews,
    userAgent: 'UA',
    onShopReady: (shop) => host.attach(shop),
    onShopRemoved: (id) => host.detach(id),
  });
  ipc = new FakeIpcMain();
  sent = [];
  bounds = [];
  registerIpc(ipc, manager, bus, {
    send: (channel, payload) => sent.push({ channel, payload }),
    setContentBounds: (b) => bounds.push(b),
  }, { inbox, host, replies, holds, downloads, showItemInFolder: (p) => void revealed.push(p), openPath: async (p) => (opened.push(p), ''), orders, products, overview: new Overview(db), sync: new ShopSyncStore(db), reviews: new ReviewsStore(db) });
});

describe('registerIpc', () => {
  test('shops:add returns the new shop and shops:list lists it', async () => {
    const res = (await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'Shop thử' })) as { ok: boolean };
    expect(res).toMatchObject({ ok: true, shop: { displayName: 'Shop thử' } });
    expect(await ipc.invoke(CHANNELS.shopsList)).toHaveLength(1);
  });

  test('duplicate name maps to the Vietnamese error', async () => {
    await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'A' });
    expect(await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'A' })).toEqual({ ok: false, error: 'Tên shop đã tồn tại trên sàn này' });
  });

  test('invalid payload maps to the Vietnamese validation error', async () => {
    expect(await ipc.invoke(CHANNELS.shopsAdd, { platform: 'amazon', displayName: '' })).toEqual({ ok: false, error: 'Thông tin shop không hợp lệ' });
    expect(await ipc.invoke(CHANNELS.shopsAdd, 'garbage')).toEqual({ ok: false, error: 'Thông tin shop không hợp lệ' });
  });

  test('shops:remove rejects a non-string id', async () => {
    await expect(ipc.invoke(CHANNELS.shopsRemove, 42, false)).rejects.toThrow();
  });

  test('bus events are forwarded to the renderer', () => {
    bus.emit({ type: 'shop.removed', shopId: 's1' });
    expect(sent).toEqual([{ channel: CHANNELS.events, payload: { type: 'shop.removed', shopId: 's1' } }]);
  });

  test("layout bounds are validated and passed to the view host", async () => {
    await ipc.invoke(CHANNELS.layoutBounds, { x: 220, y: 48, width: 800, height: 600 });
    await ipc.invoke(CHANNELS.layoutBounds, { x: "nope" });
    expect(bounds).toEqual([{ x: 220, y: 48, width: 800, height: 600 }]);
  });
});

describe('inbox and outbox ipc', () => {
  async function fakeShopConversation(): Promise<{ shopId: string; item: InboxItem }> {
    const res = (await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'Shop thử' })) as { shop: { id: string } };
    // the connector backfills in the background after add
    const item = await vi.waitFor(async () => {
      const items = (await ipc.invoke(CHANNELS.inboxList, { view: 'needs_reply' })) as InboxItem[];
      const found = items.find((i) => i.buyerName === 'Khách Hà');
      if (!found) throw new Error('not backfilled yet');
      return found;
    });
    return { shopId: res.shop.id, item };
  }
  const latest = async (conversationId: string) =>
    ((await ipc.invoke(CHANNELS.inboxMessages, conversationId)) as { platformMessageId: string }[]).at(-1)!.platformMessageId;

  test('lists backfilled conversations and their messages', async () => {
    const { item } = await fakeShopConversation();
    expect(item.needsReply).toBe(true);
    expect(await ipc.invoke(CHANNELS.inboxMessages, item.id)).toMatchObject([{ sender: 'buyer', text: 'Chảo vân đá 28cm dùng được bếp từ không shop?' }]);
  });

  test('a photo tells the screen its size, never its link', async () => {
    const { shopId, item } = await fakeShopConversation();
    new InboxStore(db).ingestMessage(shopId, { platformMessageId: 'photo1', platformConversationId: item.platformConversationId, sender: 'buyer', kind: 'image', text: null, payload: { url: 'fake-seller://images/noi-mop.png', width: 600, height: 450 }, sentAt: '2030-01-01T00:00:00.000Z' });
    const last = ((await ipc.invoke(CHANNELS.inboxMessages, item.id)) as object[]).at(-1)!;
    expect(last).toMatchObject({ kind: 'image', photo: { width: 600, height: 450 } });
    expect(JSON.stringify(last)).not.toContain('fake-seller');
  });

  test('markRead clears the unread count', async () => {
    const { item } = await fakeShopConversation();
    await ipc.invoke(CHANNELS.inboxMarkRead, item.id);
    const after = (await ipc.invoke(CHANNELS.inboxList, { view: 'unread' })) as InboxItem[];
    expect(after.find((i) => i.id === item.id)).toBeUndefined();
  });

  test('reading a chat, or marking it unread, tells the screens once; reading it again says nothing', async () => {
    const { shopId, item } = await fakeShopConversation();
    const told = () => sent.filter((s) => (s.payload as { type?: string }).type === 'inbox.read').map((s) => s.payload);
    await ipc.invoke(CHANNELS.inboxMarkRead, item.id);
    await ipc.invoke(CHANNELS.inboxMarkRead, item.id);
    expect(told()).toEqual([{ type: 'inbox.read', shopId, conversationId: item.id }]);
    await ipc.invoke(CHANNELS.inboxMarkUnread, item.id);
    expect(told()).toHaveLength(2);
    const unread = (await ipc.invoke(CHANNELS.inboxList, { view: 'unread' })) as InboxItem[];
    expect(unread.some((i) => i.id === item.id)).toBe(true);
    await expect(ipc.invoke(CHANNELS.inboxMarkUnread, '')).rejects.toThrow();
  });

  test('inbox:counts returns SQL counts and validates optional shopId', async () => {
    const { shopId, item } = await fakeShopConversation();
    // 6 seeded chats; the other shop's ad is neither unread nor waiting for a reply
    expect(await ipc.invoke(CHANNELS.inboxCounts)).toEqual({ all: 6, unread: 5, needs_reply: 5, waiting_owner: 0 });
    await ipc.invoke(CHANNELS.inboxMarkRead, item.id);
    expect(await ipc.invoke(CHANNELS.inboxCounts, shopId)).toEqual({ all: 6, unread: 4, needs_reply: 5, waiting_owner: 0 });
    await expect(ipc.invoke(CHANNELS.inboxCounts, 42)).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.inboxCounts, '')).rejects.toThrow();
  });

  test('inbox:unsent lists a reply on its way; inbox:dismiss validates its id', async () => {
    const { item } = await fakeShopConversation();
    await ipc.invoke(CHANNELS.inboxSend, { conversationId: item.id, text: 'Dạ còn ạ', basedOnMessageId: await latest(item.id) });
    expect(await ipc.invoke(CHANNELS.inboxUnsent, item.id)).toEqual([expect.objectContaining({ text: 'Dạ còn ạ', origin: 'human_app', status: expect.stringMatching(/queued|sending/) })]);
    await expect(ipc.invoke(CHANNELS.inboxUnsent, 42)).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.inboxDismiss, '')).rejects.toThrow();
  });

  test('a reply with a phone number is blocked', async () => {
    const { item } = await fakeShopConversation();
    expect(await ipc.invoke(CHANNELS.inboxSend, { conversationId: item.id, text: 'gọi 0901234567 nhé', basedOnMessageId: await latest(item.id) })).toEqual({
      status: 'blocked',
      reasons: ['phone'],
    });
  });

  test('inbox:typing holds the chat, clearing releases it, and garbage is refused', async () => {
    await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'S' });
    const [item] = (await vi.waitFor(async () => {
      const list = (await ipc.invoke(CHANNELS.inboxList, { view: 'all' })) as InboxItem[];
      expect(list.length).toBeGreaterThan(0);
      return list;
    }))!;
    await ipc.invoke(CHANNELS.inboxTyping, item!.id, true);
    expect(holds.active(item!.id)).toBe(true);
    await ipc.invoke(CHANNELS.inboxTyping, item!.id, false);
    expect(holds.active(item!.id)).toBe(false);
    await expect(ipc.invoke(CHANNELS.inboxTyping, item!.id, 'yes')).rejects.toThrow();
  });

  test('an invalid payload is invalid', async () => {
    expect(await ipc.invoke(CHANNELS.inboxSend, { conversationId: 5 })).toMatchObject({ status: 'invalid' });
    expect(await ipc.invoke(CHANNELS.inboxSend, 'garbage')).toMatchObject({ status: 'invalid' });
  });

  test('the renderer cannot choose the origin', async () => {
    const { item } = await fakeShopConversation();
    const res = await ipc.invoke(CHANNELS.inboxSend, { conversationId: item.id, text: 'Dạ còn ạ', basedOnMessageId: await latest(item.id), origin: 'ai_auto' });
    expect(res).toMatchObject({ status: 'queued' });
    expect(db.prepare('SELECT origin FROM outbox').get()).toEqual({ origin: 'human_app' });
  });

  test('dev:simulateBuyer works for fake shops only', async () => {
    const { shopId } = await fakeShopConversation();
    await ipc.invoke(CHANNELS.devSimulateBuyer, shopId, 'Còn màu đen không?');
    const items = (await ipc.invoke(CHANNELS.inboxList, { view: 'all' })) as InboxItem[];
    expect(items.some((i) => i.lastText === 'Còn màu đen không?')).toBe(true);

    const real = (await ipc.invoke(CHANNELS.shopsAdd, { platform: 'shopee', displayName: 'Thật' })) as { shop: { id: string } };
    await new Promise((r) => setTimeout(r, 0)); // let the stub connector attach
    await expect(ipc.invoke(CHANNELS.devSimulateBuyer, real.shop.id, 'x')).rejects.toThrow();
  });
});

describe('browser ipc', () => {
  async function addShop() {
    navCalls.length = 0;
    return ((await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'Nav' })) as { shop: { id: string } }).shop.id;
  }

  test('navigate reaches the view host with the platform home url', async () => {
    const id = await addShop();
    await ipc.invoke(CHANNELS.browserNavigate, id, { kind: 'back' });
    expect(navCalls).toEqual([{ shopId: id, cmd: { kind: 'back' }, homeUrl: 'fake-seller://center/' }]);
  });

  test('go is normalized in main', async () => {
    const id = await addShop();
    await ipc.invoke(CHANNELS.browserNavigate, id, { kind: 'go', url: 'shopee.vn' });
    expect(navCalls[0]!.cmd).toEqual({ kind: 'go', url: 'https://shopee.vn/' });
  });

  test('bad commands, bad urls and unknown shops are rejected', async () => {
    const id = await addShop();
    await expect(ipc.invoke(CHANNELS.browserNavigate, id, { kind: 'go', url: 'javascript:x' })).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.browserNavigate, id, { kind: 'explode' })).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.browserNavigate, 'nope', { kind: 'back' })).rejects.toThrow();
    expect(navCalls).toEqual([]);
  });

  test('state comes from the view host', async () => {
    const id = await addShop();
    expect(await ipc.invoke(CHANNELS.browserState, id)).toMatchObject({ shopId: id, canGoForward: true });
  });
});

describe('downloads ipc', () => {
  test('reveals a recorded download by id', async () => {
    const id = downloads.add('/tmp/dl/export.csv');
    await ipc.invoke(CHANNELS.browserShowInFolder, id);
    expect(revealed).toEqual(['/tmp/dl/export.csv']);
  });

  test('never reveals unknown ids or raw paths', async () => {
    await expect(ipc.invoke(CHANNELS.browserShowInFolder, 'nope')).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.browserShowInFolder, '/etc/passwd')).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.browserShowInFolder, 42)).rejects.toThrow();
    // Only PDFs open; a program a page sent never does.
    await ipc.invoke(CHANNELS.browserOpenPdf, downloads.add('/tmp/nhan.pdf'));
    await expect(ipc.invoke(CHANNELS.browserOpenPdf, downloads.add('/tmp/nhan.pdf.command'))).rejects.toThrow('not a PDF');
    await expect(ipc.invoke(CHANNELS.browserOpenPdf, '/tmp/nhan.pdf')).rejects.toThrow('not a PDF');
    expect(opened).toEqual(['/tmp/nhan.pdf']);
    expect(revealed).toEqual([]);
  });
});

describe('orders and products ipc', () => {
  async function addFake() {
    const res = (await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'Shop thử' })) as { shop: { id: string } };
    await vi.waitFor(async () => {
      if (((await ipc.invoke(CHANNELS.ordersList, {})) as unknown[]).length === 0) throw new Error('not synced yet');
    });
    return res.shop.id;
  }

  test('orders:list filters by status', async () => {
    await addFake();
    expect(((await ipc.invoke(CHANNELS.ordersList, { status: 'return_refund' })) as { platformOrderId: string }[]).map((o) => o.platformOrderId)).toEqual(['2790']);
  });

  test('reviews: listed and counted, and a bad filter is refused', async () => {
    await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'F' });
    await vi.waitFor(async () => expect(await ipc.invoke(CHANNELS.reviewsList, { ratings: [1, 2, 3], replied: false })).toHaveLength(2));
    expect(((await ipc.invoke(CHANNELS.reviewsSummary)) as { counts: unknown[] }).counts).toHaveLength(5);
    await expect(ipc.invoke(CHANNELS.reviewsList, { ratings: [9] })).rejects.toThrow();
  });

  test('orders:reads tells when each shop was read', async () => {
    const res = (await ipc.invoke(CHANNELS.shopsAdd, { platform: 'fake', displayName: 'F' })) as { shop: { id: string } };
    await vi.waitFor(async () => expect(await ipc.invoke(CHANNELS.ordersReads)).toMatchObject([{ shopId: res.shop.id, syncedAt: expect.any(String) }]));
  });

  test('overview:get reports over every shop and refuses an unknown period', async () => {
    const id = await addFake();
    const r = (await ipc.invoke(CHANNELS.overviewGet, { period: { kind: '30d' } })) as OverviewReport;
    expect(r.totals).toMatchObject({ orders: 2, revenue: 557_000, returned: 1 });
    expect(r.shops.map((s) => [s.shopId, s.source])).toEqual([[id, 'orders']]);
    expect(((await ipc.invoke(CHANNELS.overviewGet, { period: { kind: '30d' }, platform: 'shopee' })) as OverviewReport).shops).toEqual([]);
    await expect(ipc.invoke(CHANNELS.overviewGet, { period: { kind: 'forever' } })).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.overviewGet, { period: { kind: 'custom', from: '2026-12-02', to: '2026-12-01' } })).rejects.toThrow();
  });

  test('bad filters are rejected', async () => {
    await expect(ipc.invoke(CHANNELS.ordersList, { status: 'lost' })).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.ordersList, { from: 'yesterday' })).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.ordersList, { limit: 0 })).rejects.toThrow();
  });

  test("orders:forConversation returns the buyer's orders", async () => {
    await addFake();
    const items = (await ipc.invoke(CHANNELS.inboxList, { view: 'all' })) as InboxItem[];
    const ha = items.find((i) => i.buyerName === 'Khách Hà')!;
    const orders = (await ipc.invoke(CHANNELS.ordersForConversation, ha.id)) as { platformOrderId: string }[];
    expect(orders.map((o) => o.platformOrderId).sort()).toEqual(['2779', '2781']);
  });

  test('products:search ignores accents', async () => {
    await addFake();
    expect(((await ipc.invoke(CHANNELS.productsSearch, { query: 'chao chong dinh' })) as { name: string }[]).map((p) => p.name)).toEqual(['CHẢO CHỐNG DÍNH VÂN ĐÁ']);
    await expect(ipc.invoke(CHANNELS.productsSearch, { query: 'x'.repeat(101) })).rejects.toThrow();
  });

  test('dev:simulateOrderUpdate works for fake shops only', async () => {
    const id = await addFake();
    await ipc.invoke(CHANNELS.devSimulateOrderUpdate, id, '2781', 'delivered');
    const all = (await ipc.invoke(CHANNELS.ordersList, { status: 'delivered' })) as { platformOrderId: string }[];
    expect(all.map((o) => o.platformOrderId)).toEqual(['2781']);
    await expect(ipc.invoke(CHANNELS.devSimulateOrderUpdate, id, '2781', 'lost')).rejects.toThrow();
    const real = (await ipc.invoke(CHANNELS.shopsAdd, { platform: 'shopee', displayName: 'Thật' })) as { shop: { id: string } };
    await new Promise((r) => setTimeout(r, 0));
    await expect(ipc.invoke(CHANNELS.devSimulateOrderUpdate, real.shop.id, '2781', 'delivered')).rejects.toThrow();
  });
});

describe('policy ipc', () => {
  test('policy:limits returns maxLength per platform and rejects unknown platforms', async () => {
    expect(await ipc.invoke(CHANNELS.policyLimits, 'shopee')).toEqual({ maxLength: 600 });
    expect(await ipc.invoke(CHANNELS.policyLimits, 'fake')).toEqual({ maxLength: 600 });
    expect(await ipc.invoke(CHANNELS.policyLimits, 'tiktok')).toEqual({ maxLength: 1000 });
    expect(await ipc.invoke(CHANNELS.policyLimits, 'lazada')).toEqual({ maxLength: 1000 });
    await expect(ipc.invoke(CHANNELS.policyLimits, 'amazon')).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.policyLimits, 42)).rejects.toThrow();
    await expect(ipc.invoke(CHANNELS.policyLimits, undefined)).rejects.toThrow();
  });
});
