import { describe, expect, test, vi } from 'vitest';
import { AuditLog } from '../../core/audit';
import type { OnlinePlatform } from '../../core/domain';
import { EventBus, type AppEvent } from '../../core/events';
import { readKey, SettlementReads } from '../../core/finance/settlement-reads';
import { SettlementsStore } from '../../core/finance/settlements-store';
import { InboxStore } from '../../core/inbox/inbox-store';
import { OrdersStore } from '../../core/orders/orders-store';
import { ProductsStore } from '../../core/orders/products-store';
import { Outbox } from '../../core/outbox/outbox';
import { ReviewsStore } from '../../core/reviews/reviews-store';
import { ChatSyncStore } from '../../core/stats/chat-sync-store';
import { ShopSyncStore } from '../../core/stats/shop-sync-store';
import { openDb } from '../../core/store/db';
import { ShopsRepo } from '../../core/store/shops-repo';
import { ReturnsStore } from '../../core/tracking/returns-store';
import { FakeConnector } from '../../connectors/fake/fake-connector';
import { connectorFor, NotLoggedInError, SourceUnavailableError, UnreachableError } from '../../connectors/registry';
import type { PageHandle, PlatformReturn } from '../../connectors/types';
import { ConnectorHost, type ConnectorHostDeps } from './connector-host';

const page: PageHandle = { executeJavaScript: async () => undefined as never, url: () => 'about:blank', loadURL: async () => {}, onDomReady: () => () => {} };

function setup(platform: OnlinePlatform = 'fake', extra: Partial<ConnectorHostDeps> = {}) {
  const db = openDb(':memory:');
  const repo = new ShopsRepo(db);
  const shop = repo.create({ platform, displayName: 'S' });
  const inbox = new InboxStore(db);
  const bus = new EventBus();
  const events: AppEvent[] = [];
  bus.onAny((e) => events.push(e));
  const outbox = new Outbox({ db, inbox, bus, audit: new AuditLog(db), platformOf: (id) => repo.get(id)?.platform ?? null });
  const fake = new FakeConnector();
  const sendSpy = vi.spyOn(fake, 'sendText');
  const attachSpy = vi.spyOn(fake, 'attach');
  const orders = new OrdersStore(db);
  const products = new ProductsStore(db);
  const reviews = new ReviewsStore(db);
  const host = new ConnectorHost({
    settlements: new SettlementReads(db),
    returns: new ReturnsStore(db),
    repo,
    inbox,
    outbox,
    orders,
    products,
    reviews,
    sync: new ShopSyncStore(db),
    chats: new ChatSyncStore(db),
    bus,
    views: { workerPage: () => page },
    connectorFor: (s) => (s.platform === 'fake' ? fake : connectorFor(s.platform)),
    sleep: async () => {},
    random: () => 0,
    ...extra,
  });
  // attach() returns once the chats are read; most tests are about what the background reads then bring.
  const attachOnly = host.attach.bind(host);
  host.attach = async (s) => {
    await attachOnly(s);
    await flush();
  };
  return { db, repo, shop, inbox, outbox, bus, events, fake, sendSpy, attachSpy, orders, products, reviews, host, attachOnly };
}

const PRODUCT_RESYNC = 30 * 60_000;
const ORDER_RESYNC = 10 * 60_000;

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('ConnectorHost', () => {
  test('attaching backfills the seeded conversations', async () => {
    const s = setup();
    await s.host.attach(s.shop);
    const items = s.inbox.list({ view: 'all' });
    expect(items.map((i) => i.buyerName).sort()).toEqual(['Anh Tuấn', 'Chị Lan', 'Gia Dụng Official Store', 'Khách Hà', 'Khách Minh', 'nguyenvan_k92']);
    expect(items.find((i) => i.buyerName === 'Gia Dụng Official Store')).toMatchObject({ counterpart: 'non_buyer', needsReply: false });
    expect(s.inbox.list({ view: 'needs_reply' })).toHaveLength(5);
    expect(new ChatSyncStore(s.db).reads()).toMatchObject([{ shopId: s.shop.id }]);
  });

  test('a shop whose chats nobody can read is not counted as read', async () => {
    const s = setup('lazada');
    await s.host.attach(s.shop);
    expect(new ChatSyncStore(s.db).reads()).toEqual([]);
  });

  test("chats under another source's ids stop waiting for a reply when the shop starts", async () => {
    const s = setup();
    s.inbox.ingestMessage(s.shop.id, { platformMessageId: 'x', platformConversationId: 'imported-1', sender: 'buyer', kind: 'text', text: 'alo', sentAt: '2026-12-13T00:00:00.000Z' });
    Object.assign(s.fake, { ownsConversation: (id: string) => id.startsWith('conv-') });
    await s.host.attach(s.shop);
    expect(s.inbox.list({ view: 'needs_reply' }).map((i) => i.platformConversationId)).not.toContain('imported-1');
    // The window may have counted them already.
    expect(s.events[0]).toMatchObject({ type: 'shop.updated' });
    expect(s.inbox.list({ view: 'needs_reply' })).toHaveLength(5);
  });

  test('replies written while sending is held go out once it resumes', async () => {
    const s = setup();
    await s.host.attach(s.shop);
    const item = s.inbox.list({ view: 'all' }).find((i) => i.buyerName === 'Khách Hà')!;
    await s.host.holdSending();
    expect(s.host.send({ conversationId: item.id, text: 'Dạ còn ạ', origin: 'human_app', basedOnMessageId: s.inbox.stats(item.id).latestMessageId }).status).toBe('queued');
    await flush();
    expect(s.sendSpy).not.toHaveBeenCalled();
    s.host.resumeSending();
    await flush();
    expect(s.sendSpy).toHaveBeenCalledOnce();
  });

  test('a live buyer message is ingested and announced', async () => {
    const s = setup();
    await s.host.attach(s.shop);
    await s.fake.simulateBuyerMessage('Còn hàng không shop?');
    const e = s.events.find((x) => x.type === 'inbox.updated' && x.live);
    expect(e).toBeDefined();
    const item = s.inbox.get((e as { conversationId: string }).conversationId)!;
    expect(item.needsReply).toBe(true);
    expect(item.lastText).toBe('Còn hàng không shop?');
  });

  test('send goes through the outbox to the connector and is relabelled as ours', async () => {
    const s = setup();
    await s.host.attach(s.shop);
    const conv = s.inbox.list({ view: 'all' }).find((i) => i.buyerName === 'Khách Hà')!;
    const res = s.host.send({ conversationId: conv.id, text: 'Dạ còn ạ', origin: 'human_app', basedOnMessageId: s.inbox.stats(conv.id).latestMessageId });
    expect(res.status).toBe('queued');
    await flush();
    expect(s.sendSpy).toHaveBeenCalledWith('conv-buyer_1', 'Dạ còn ạ');
    const last = s.inbox.messages(conv.id).at(-1)!;
    expect(last).toMatchObject({ text: 'Dạ còn ạ', sender: 'seller_human', origin: 'sent_by_app' });
    expect(s.inbox.get(conv.id)!.needsReply).toBe(false);
  });

  test('a logged-out session marks the shop needs_login', async () => {
    const s = setup();
    let emit: ((e: { type: 'session.changed'; state: 'logged_out' }) => void) | null = null;
    vi.spyOn(s.fake, 'attach').mockImplementation(async (ctx) => {
      emit = ctx.emit;
    });
    await s.host.attach(s.shop);
    emit!({ type: 'session.changed', state: 'logged_out' });
    expect(s.repo.get(s.shop.id)!.status).toBe('needs_login');
    expect(s.events.some((e) => e.type === 'shop.updated')).toBe(true);
    expect(s.events.some((e) => e.type === 'session.changed' && e.state === 'logged_out')).toBe(true);
  });

  test('detaching fails queued items and never sends them', async () => {
    const s = setup();
    await s.host.attach(s.shop);
    const conv = s.inbox.list({ view: 'all' })[0]!;
    s.host.send({ conversationId: conv.id, text: 'Dạ ạ', origin: 'human_app', basedOnMessageId: s.inbox.stats(conv.id).latestMessageId });
    await s.host.detach(s.shop.id);
    await flush();
    expect(s.sendSpy).not.toHaveBeenCalled();
    expect(s.db.prepare('SELECT status, error FROM outbox').get()).toEqual({ status: 'failed', error: 'shop_removed' });
  });

  test('attaching syncs orders and products, then announces it', async () => {
    const s = setup();
    await s.host.attach(s.shop);
    expect(s.orders.list({}).map((o) => o.platformOrderId).sort()).toEqual(['2779', '2781', '2790', '2795']);
    expect(s.products.search({ query: '' })).toHaveLength(5);
    expect(s.events.some((e) => e.type === 'orders.synced' && e.shopId === s.shop.id)).toBe(true);
  });

  test('a live order update is stored and announced; a stale one is not', async () => {
    const s = setup();
    await s.host.attach(s.shop);
    await s.fake.simulateOrderUpdate('2790', 'completed');
    expect(s.orders.get(s.shop.id, '2790')!.status).toBe('completed');
    expect(s.events.filter((e) => e.type === 'order.updated')).toEqual([{ type: 'order.updated', shopId: s.shop.id, platformOrderId: '2790', status: 'completed' }]);

    const emit = s.attachSpy.mock.calls[0]![0].emit;
    const stale = { ...(await s.fake.getOrder('2790')), status: 'to_ship' as const, updatedAt: '2000-01-01T00:00:00.000Z' };
    emit({ type: 'order.updated', order: stale });
    expect(s.orders.get(s.shop.id, '2790')!.status).toBe('completed');
    expect(s.events.filter((e) => e.type === 'order.updated')).toHaveLength(1);
  });

  test('attaching a stub platform shop does not throw', async () => {
    const s = setup('tiktok');
    await expect(s.host.attach(s.shop)).resolves.toBeUndefined();
    expect(s.orders.list({})).toEqual([]);
    expect(s.host.connectorOf(s.shop.id)?.platform).toBe('tiktok');
  });

  test('products are re-synced on a timer, and products gone from the shop are dropped', async () => {
    const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
    const every = (fn: () => void, ms: number) => {
      const t = { fn, ms, cleared: false };
      timers.push(t);
      return () => void (t.cleared = true);
    };
    const s = setup('fake', { every });
    await s.host.attach(s.shop);
    const productTimer = timers.find((t) => t.ms === PRODUCT_RESYNC)!;

    vi.spyOn(s.fake, 'listProducts').mockResolvedValueOnce([{ platformProductId: 'p1', name: 'ÁO THUN BASIC', variants: [{ name: 'M', price: 139000, stock: 0 }] }]);
    productTimer.fn();
    await flush();
    expect(s.products.search({ query: '' }).map((p) => [p.platformProductId, p.variants[0]!.price, p.variants[0]!.stock])).toEqual([['p1', 139000, 0]]);

    await s.host.detach(s.shop.id);
    expect(timers.every((t) => t.cleared)).toBe(true);
  });

  test('a stub platform schedules no re-sync', async () => {
    const timers: unknown[] = [];
    const s = setup('lazada', { every: (fn, ms) => (timers.push([fn, ms]), () => {}) });
    await s.host.attach(s.shop);
    expect(timers).toEqual([]);
  });

  test('a part that needs a login skips quietly: the shop is not marked degraded and products stay', async () => {
    const logs: string[] = [];
    const s = setup('fake', { log: (m) => logs.push(m) });
    s.products.upsert(s.shop.id, { platformProductId: 'p1', name: 'NỒI INOX', variants: [{ name: '20cm', price: 289000, stock: 6 }] });
    vi.spyOn(s.fake, 'listProducts').mockRejectedValue(new NotLoggedInError('shopee'));
    vi.spyOn(s.fake, 'listOrders').mockRejectedValue(new NotLoggedInError('shopee'));
    await s.host.attach(s.shop);
    expect(s.repo.get(s.shop.id)!.status).not.toBe('degraded');
    expect(s.products.search({ query: '' })).toHaveLength(1);
    expect(logs).toContain('products sync skipped: not logged in');
  });

  test('the sender page is offered lazily, only when the host has one', async () => {
    const none = setup();
    await none.host.attach(none.shop);
    expect(none.attachSpy.mock.calls[0]![0].openSender).toBeUndefined();
    const senderPage = vi.fn(() => ({ ...page, click: vi.fn(), pressKey: vi.fn(), insertText: vi.fn() }));
    const s = setup('fake', { views: { workerPage: () => page, senderPage } });
    await s.host.attach(s.shop);
    expect(senderPage).not.toHaveBeenCalled();
    s.attachSpy.mock.calls[0]![0].openSender!();
    expect(senderPage).toHaveBeenCalledWith(s.shop.id);
  });

  test('connector errors are logged as well as announced', async () => {
    const logs: [string, unknown][] = [];
    const s = setup('fake', { log: (m, d) => logs.push([m, d]) });
    await s.host.attach(s.shop);
    s.attachSpy.mock.calls[0]![0].emit({ type: 'connector.error', error: 'boom', problem: 'messages' });
    expect(logs).toContainEqual(['connector error', { shopId: s.shop.id, error: 'boom' }]);
    expect(s.repo.get(s.shop.id)!.status).toBe('degraded');
  });

  test('a failed sync asks for the ok session again and recovers; an error the connector reported does not', async () => {
    const s = setup('fake');
    vi.spyOn(s.fake, 'listProducts').mockRejectedValueOnce(new Error('timeout'));
    await s.host.attach(s.shop);
    const ctx = s.attachSpy.mock.calls[0]![0];
    expect(s.repo.get(s.shop.id)!.status).toBe('degraded');
    expect(ctx.syncFailed!()).toBe(true);
    ctx.emit({ type: 'session.changed', state: 'ok' });
    await flush();
    expect(s.repo.get(s.shop.id)!.status).toBe('active');
    ctx.emit({ type: 'connector.error', error: 'boom', problem: 'messages' });
    expect(ctx.syncFailed!()).toBe(false);
  });

  describe('why a shop does not work', () => {
    const problem = (s: ReturnType<typeof setup>) => s.repo.get(s.shop.id)!.problem;
    const status = (s: ReturnType<typeof setup>) => s.repo.get(s.shop.id)!.status;

    test('names the part that failed, and the one that is left when the other recovers', async () => {
      const s = setup('fake');
      const products = vi.spyOn(s.fake, 'listProducts').mockRejectedValue(new Error('HTTP 500'));
      const orders = vi.spyOn(s.fake, 'listOrders').mockRejectedValue(new Error('HTTP 500'));
      await s.host.attach(s.shop);
      expect(problem(s)).toBe('orders');
      orders.mockResolvedValue([]);
      const emit = s.attachSpy.mock.calls[0]![0].emit;
      emit({ type: 'session.changed', state: 'ok' });
      // Not fine in between: the time it has been failing would start again.
      expect(status(s)).toBe('degraded');
      await flush();
      expect(problem(s)).toBe('products');
      products.mockResolvedValue([]);
      emit({ type: 'session.changed', state: 'ok' });
      await flush();
      expect([status(s), problem(s)]).toEqual(['active', null]);
    });

    test('without a network no shop is marked, and what was missed is read afterwards', async () => {
      let online = false;
      const s = setup('fake', { isOnline: () => online });
      const products = vi.spyOn(s.fake, 'listProducts').mockRejectedValueOnce(new UnreachableError('products'));
      await s.host.attach(s.shop);
      const { emit, syncFailed } = s.attachSpy.mock.calls[0]![0];
      emit({ type: 'connector.error', error: 'no chat channel', problem: 'messages' });
      expect(status(s)).toBe('active');
      expect(s.events.some((e) => e.type === 'connector.error')).toBe(false);
      expect(syncFailed!()).toBe(true);
      online = true;
      emit({ type: 'session.changed', state: 'ok' });
      await flush();
      expect(products).toHaveBeenCalledTimes(2);
      expect(syncFailed!()).toBe(false);
    });

    test('with a network, a page that can’t make requests is marked as that', async () => {
      const s = setup('fake', { isOnline: () => true });
      vi.spyOn(s.fake, 'listProducts').mockRejectedValue(new UnreachableError('products'));
      await s.host.attach(s.shop);
      expect(problem(s)).toBe('unreachable');
    });

    test('Shop Manager closing is said even offline, but never instead of a login', async () => {
      const s = setup('fake', { isOnline: () => false });
      await s.host.attach(s.shop);
      const emit = s.attachSpy.mock.calls[0]![0].emit;
      const closed = { type: 'connector.error', error: 'x', problem: 'shopmanager_closed' } as const;
      emit(closed);
      expect(problem(s)).toBe('shopmanager_closed');
      emit({ type: 'session.changed', state: 'verification_required' });
      emit(closed);
      expect([status(s), problem(s)]).toEqual(['needs_login', 'verification_required']);
    });
  });

  test('a shop left marked as broken by an earlier launch is cleared once its chats are read', async () => {
    const s = setup('fake');
    s.repo.update(s.shop.id, { status: 'degraded' });
    await s.host.attach(s.repo.get(s.shop.id)!);
    expect(s.repo.get(s.shop.id)!.status).toBe('active');
    const broken = setup('fake');
    broken.repo.update(broken.shop.id, { status: 'degraded' });
    vi.spyOn(broken.fake, 'listConversations').mockRejectedValue(new Error('x'));
    await broken.host.attach(broken.repo.get(broken.shop.id)!);
    expect(broken.repo.get(broken.shop.id)!.status).toBe('degraded');
  });

  test('catching up after sleep fetches missed chats, and a failure leaves the shop as it is', async () => {
    const s = setup('fake');
    await s.host.attach(s.shop);
    const status = s.repo.get(s.shop.id)!.status;
    const listed = vi.spyOn(s.fake, 'listConversations');
    await s.host.catchUp();
    expect(listed).toHaveBeenCalledTimes(1);
    listed.mockRejectedValueOnce(new Error('offline'));
    await s.host.catchUp();
    expect(s.repo.get(s.shop.id)!.status).toBe(status);
  });

  test('after a login, conversations are backfilled again (a logged-out start loaded none)', async () => {
    const s = setup('fake');
    await s.host.attach(s.shop);
    const listed = vi.spyOn(s.fake, 'listConversations');
    const emit = s.attachSpy.mock.calls[0]![0].emit;
    emit({ type: 'session.changed', state: 'logged_out' });
    emit({ type: 'session.changed', state: 'ok' });
    await flush();
    expect(listed).toHaveBeenCalledTimes(1);
  });

  test('after a login, products and orders sync and the product re-sync starts', async () => {
    const timers: { ms: number }[] = [];
    const s = setup('fake', { every: (_fn, ms) => (timers.push({ ms }), () => {}) });
    const list = vi.spyOn(s.fake, 'listProducts').mockRejectedValueOnce(new NotLoggedInError('x'));
    await s.host.attach(s.shop);
    expect(timers.filter((t) => t.ms === PRODUCT_RESYNC)).toHaveLength(0);
    list.mockResolvedValueOnce([{ platformProductId: 'p9', name: 'CHẢO', variants: [{ name: '26cm', price: 219000, stock: 3 }] }]);
    const emit = s.attachSpy.mock.calls[0]![0].emit;
    emit({ type: 'session.changed', state: 'logged_out' });
    emit({ type: 'session.changed', state: 'ok' });
    await flush();
    expect(s.products.search({ query: '' }).map((p) => p.platformProductId)).toEqual(['p9']);
    expect(timers.filter((t) => t.ms === PRODUCT_RESYNC)).toHaveLength(1);
  });

  test('a shop is ready once its chats are read: slow orders hold up neither the next shop nor the products', async () => {
    const s = setup();
    vi.spyOn(s.fake, 'listOrders').mockReturnValue(new Promise(() => {}));
    await s.attachOnly(s.shop);
    expect(s.inbox.list({ view: 'needs_reply' })).toHaveLength(5);
    await flush();
    expect(s.products.search({ query: '' }).length).toBeGreaterThan(0);
  });

  test('a shop whose chats nobody can read keeps its warning', async () => {
    const s = setup('lazada');
    s.repo.update(s.shop.id, { status: 'degraded' });
    await s.host.attach(s.repo.get(s.shop.id)!);
    expect(s.repo.get(s.shop.id)!.status).toBe('degraded');
  });

  describe('ratings', () => {
    const REVIEW_RESYNC = 45 * 60_000;
    const DAY = 86_400_000;
    const daysBack = (call: [{ since: Date }]) => Math.round((Date.now() - call[0].since.getTime()) / DAY);

    test('the last 90 days are read once, then the last week every 45 minutes, and announced', async () => {
      const timers: { fn: () => void; ms: number }[] = [];
      const s = setup('fake', { every: (fn, ms) => (timers.push({ fn, ms }), () => {}) });
      const list = vi.spyOn(s.fake, 'listReviews');
      await s.host.attach(s.shop);
      await flush();
      expect(s.reviews.list({})).toHaveLength(12);
      timers.find((t) => t.ms === REVIEW_RESYNC)!.fn();
      await flush();
      expect(list.mock.calls.map(daysBack)).toEqual([90, 7]);
      expect(s.events.filter((e) => e.type === 'reviews.synced')).toHaveLength(2);
      // Restarted the same day: no need to page through everything again.
      expect(s.reviews.fullReadAt(s.shop.id)).not.toBeNull();
    });

    test('a failure leaves the shop as it is, and a platform without ratings is never asked', async () => {
      const s = setup();
      vi.spyOn(s.fake, 'listReviews').mockRejectedValue(new Error('Seller Center busy'));
      await s.host.attach(s.shop);
      await flush();
      expect(s.repo.get(s.shop.id)!.status).toBe('active');
      expect(s.reviews.summary().reads).toEqual([]);
      const timers: number[] = [];
      const stub = setup('lazada', { every: (_fn, ms) => (timers.push(ms), () => {}) });
      await stub.host.attach(stub.shop);
      expect(timers).not.toContain(REVIEW_RESYNC);
    });

    test('a shop removed while its ratings load gets none', async () => {
      const s = setup();
      let done!: (r: []) => void;
      vi.spyOn(s.fake, 'listReviews').mockReturnValue(new Promise((r) => (done = r)));
      await s.host.attach(s.shop);
      await flush();
      await s.host.detach(s.shop.id);
      done([]);
      await flush();
      expect(s.reviews.summary().reads).toEqual([]);
    });
  });

  describe('returns', () => {
    const RETURNS = 30 * 60_000;
    const ret = (id: string): PlatformReturn => ({ key: `return|${id}`, kind: 'return', platformOrderId: id, code: '', stage: 'coming', stageRaw: 'x', hint: '', reason: '', solution: '', refund: 1, compensation: null, delivered: true, goodsMoving: false, goodsBackAt: null, replyBy: null, items: [] });
    const withReturns = (answer: () => Promise<{ returns: PlatformReturn[]; complete: boolean }>) => {
      const timers: { fn: () => void; ms: number; stop: () => void }[] = [];
      const s = setup('fake', { every: (fn, ms) => (timers.push({ fn, ms, stop: vi.fn() }), timers.at(-1)!.stop) });
      const list = vi.fn<(o: { full: boolean }) => ReturnType<typeof answer>>(answer);
      const fees = vi.fn<(ids: readonly string[]) => Promise<never[]>>(async () => []);
      Object.assign(s.fake, { listReturns: list, readSettlements: fees });
      // Products are read again as often: both timers run.
      const half = () => timers.filter((t) => t.ms === RETURNS);
      return { ...s, list, fees, half, store: new ReturnsStore(s.db), tick: async () => (half().forEach((t) => t.fn()), await flush()) };
    };

    test('are read whole once a day and otherwise shortly; their orders are the first whose money is asked about', async () => {
      const s = withReturns(async () => ({ returns: [ret('R')], complete: true }));
      await s.host.attach(s.shop);
      expect(s.list.mock.calls).toEqual([[{ full: true }]]);
      expect(s.fees.mock.calls[0]![0][0]).toBe('R');
      expect(s.events).toContainEqual({ type: 'returns.changed', shopId: s.shop.id });
      await s.tick();
      expect(s.list).toHaveBeenLastCalledWith({ full: false });
    });

    test('a read that was cut short keeps what came, and the next one is whole again', async () => {
      const s = withReturns(async () => ({ returns: [ret('R')], complete: false }));
      await s.host.attach(s.shop);
      expect(s.store.of(s.shop.id)).toHaveLength(1);
      expect(s.store.readsOf(s.shop.id)).toBeNull();
      await s.tick();
      expect(s.list).toHaveBeenLastCalledWith({ full: true });
    });

    test('a failure is only logged: the shop stays as it is', async () => {
      const s = withReturns(async () => {
        throw new SourceUnavailableError('verification');
      });
      await s.host.attach(s.shop);
      expect(s.repo.get(s.shop.id)!.status).toBe('active');
      await s.tick();
      expect(s.list).toHaveBeenCalledTimes(2);
    });

    test('after the owner logs in again they are read at once, without a second timer', async () => {
      const s = withReturns(async () => ({ returns: [ret('R')], complete: true }));
      await s.host.attach(s.shop);
      const emit = s.attachSpy.mock.calls[0]![0].emit;
      const timers = s.half().length;
      emit({ type: 'session.changed', state: 'logged_out' });
      emit({ type: 'session.changed', state: 'ok' });
      await flush();
      await flush();
      expect(s.list).toHaveBeenCalledTimes(2);
      expect(s.half()).toHaveLength(timers);
    });

    test('a removed shop is not read again', async () => {
      const s = withReturns(async () => ({ returns: [], complete: true }));
      await s.host.attach(s.shop);
      await s.host.detach(s.shop.id);
      for (const t of s.half()) expect(t.stop).toHaveBeenCalled();
      await s.tick();
      expect(s.list).toHaveBeenCalledTimes(1);
    });
  });

  describe('fees of finished orders', () => {
    const at = new Date(Date.now() - 86_400_000).toISOString();
    const finished = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ platformOrderId: `D${i}`, buyerId: '', status: 'completed' as const, platformStatus: '', total: 400_000, currency: 'VND', items: [], createdAt: at, updatedAt: at }));
    const paid = (id: string) => ({ platformOrderId: id, lines: [{ platformOrderId: id, naturalKey: readKey(id), settledAt: at, gross: 400_000, commission: 60_000, net: 340_000 }] });
    const withFees = (orders: number, answer: (ids: readonly string[]) => Promise<ReturnType<typeof paid>[]>) => {
      const timers: { fn: () => void; ms: number }[] = [];
      const s = setup('fake', { every: (fn, ms) => (timers.push({ fn, ms }), () => {}) });
      vi.spyOn(s.fake, 'listOrders').mockResolvedValue(finished(orders));
      const ask = vi.fn(answer);
      Object.assign(s.fake, { readSettlements: ask });
      const known = () => new SettlementsStore(s.db).feesByOrder(s.shop.id).size;
      return { ...s, ask, known, tick: async () => (timers.find((t) => t.ms === ORDER_RESYNC)!.fn(), await flush()) };
    };

    test('are read after the orders, 50 at a time, and the figures are told', async () => {
      const s = withFees(60, async (ids) => ids.map(paid));
      await s.host.attach(s.shop);
      expect(s.ask.mock.calls.map(([ids]) => ids.length)).toEqual([50]);
      expect(s.known()).toBe(50);
      expect(s.events.filter((e) => e.type === 'orders.synced')).toHaveLength(2);
      await s.tick();
      expect(s.known()).toBe(60);
      await s.tick();
      expect(s.ask).toHaveBeenCalledTimes(2); // nothing left to ask
    });

    test('a failure is only logged: the shop stays as it is, and the next read asks again', async () => {
      const s = withFees(1, async () => {
        throw new Error('Seller Center busy');
      });
      await s.host.attach(s.shop);
      expect(s.repo.get(s.shop.id)!.status).toBe('active');
      await s.tick();
      expect(s.ask).toHaveBeenCalledTimes(2);
    });

    test('a slow read is never joined by a second one', async () => {
      let done!: (r: ReturnType<typeof paid>[]) => void;
      const s = withFees(1, () => new Promise((r) => (done = r)));
      await s.host.attach(s.shop);
      await s.tick();
      expect(s.ask).toHaveBeenCalledTimes(1);
      done([paid('D0')]);
      await flush();
      expect(s.known()).toBe(1);
    });

    test('a shop removed meanwhile gets none', async () => {
      let done!: (r: ReturnType<typeof paid>[]) => void;
      const s = withFees(1, () => new Promise((r) => (done = r)));
      await s.host.attach(s.shop);
      await s.host.detach(s.shop.id);
      done([paid('D0')]);
      await flush();
      expect(s.known()).toBe(0);
    });
  });

  describe('orders for Tổng quan', () => {
    const DAY = 86_400_000;
    const completeFrom = (s: ReturnType<typeof setup>) => (s.db.prepare('SELECT complete_from FROM order_sync WHERE shop_id = ?').get(s.shop.id) as { complete_from: string } | undefined)?.complete_from;
    const order = (id: string, daysAgo: number) => {
      const at = new Date(Date.now() - daysAgo * DAY).toISOString();
      return { platformOrderId: id, buyerId: '', status: 'to_ship' as const, platformStatus: '', total: 1, currency: 'VND', items: [], createdAt: at, updatedAt: at };
    };
    const withTimers = () => {
      const timers: { fn: () => void; ms: number }[] = [];
      const s = setup('fake', { every: (fn, ms) => (timers.push({ fn, ms }), () => {}) });
      return { ...s, tick: async () => (timers.find((t) => t.ms === ORDER_RESYNC)!.fn(), await flush()) };
    };

    test('a full read covers the last 60 days', async () => {
      const s = setup();
      await s.host.attach(s.shop);
      expect(Math.round((Date.now() - Date.parse(completeFrom(s)!)) / DAY)).toBe(60);
    });

    test('a read that was cut short covers only what it got', async () => {
      const s = setup();
      const got = [order('1', 1), order('2', 4)];
      vi.spyOn(s.fake, 'listOrders').mockImplementation(async (o) => (o.onTruncated?.(), got));
      await s.host.attach(s.shop);
      expect(completeFrom(s)).toBe(got[1]!.createdAt);
    });

    test('a source that knows how far back it is complete says so, whatever older orders it also has', async () => {
      const s = setup();
      const got = [order('1', 1), order('2', 4), order('old', 30)];
      vi.spyOn(s.fake, 'listOrders').mockImplementation(async (o) => (o.onTruncated?.(got[1]!.createdAt), got));
      await s.host.attach(s.shop);
      expect(completeFrom(s)).toBe(got[1]!.createdAt);
      expect(s.orders.get(s.shop.id, 'old')).not.toBeNull();
    });

    test('recent orders are read again every 10 minutes, and announced', async () => {
      const s = withTimers();
      await s.host.attach(s.shop);
      const list = vi.spyOn(s.fake, 'listOrders').mockResolvedValue([order('new', 0)]);
      const announced = s.events.filter((e) => e.type === 'orders.synced').length;
      await s.tick();
      expect(Math.round((Date.now() - list.mock.calls[0]![0].since!.getTime()) / DAY)).toBe(14);
      expect(s.orders.get(s.shop.id, 'new')).not.toBeNull();
      expect(s.events.filter((e) => e.type === 'orders.synced')).toHaveLength(announced + 1);
      expect(Math.round((Date.now() - Date.parse(completeFrom(s)!)) / DAY)).toBe(60);
    });

    test('orders in an unknown format mark the shop, the others are stored, and the mark goes once all can be read', async () => {
      const s = withTimers();
      const list = vi.spyOn(s.fake, 'listOrders');
      await s.host.attach(s.shop);
      list.mockImplementation(async (o) => (o.onUnreadable?.('total_price'), [order('fine', 1)]));
      await s.tick();
      expect(s.orders.get(s.shop.id, 'fine')).not.toBeNull();
      expect(s.repo.get(s.shop.id)!.status).toBe('degraded');
      await s.tick();
      expect(s.events.filter((e) => e.type === 'connector.error')).toHaveLength(1); // said once, not every 10 minutes
      list.mockResolvedValue([]);
      await s.tick();
      expect(s.repo.get(s.shop.id)!.status).toBe('active');
    });

    test('when no order can be read at all, that marks the shop too', async () => {
      const s = withTimers();
      await s.host.attach(s.shop);
      vi.spyOn(s.fake, 'listOrders').mockImplementation(async (o) => {
        o.onUnreadable?.('total_price');
        throw new Error('no order could be read');
      });
      await s.tick();
      expect(s.repo.get(s.shop.id)!.status).toBe('degraded');
    });

    test('orders of a source that is cut off from the shop are kept, but the shop was not read; the next read goes all the way back', async () => {
      const s = withTimers();
      const real = s.fake.listOrders.bind(s.fake);
      const since: (Date | undefined)[] = [];
      let cutOff = true;
      vi.spyOn(s.fake, 'listOrders').mockImplementation(async (o) => {
        since.push(o?.since);
        if (cutOff) o?.onPartial?.();
        return real(o);
      });
      await s.host.attach(s.shop);
      expect(s.db.prepare('SELECT COUNT(*) FROM orders').pluck().get()).toBeGreaterThan(0);
      expect(completeFrom(s)).toBeUndefined();
      expect(s.repo.get(s.shop.id)!.status).toBe('active');
      cutOff = false;
      await s.tick();
      expect(completeFrom(s)).toBe(since[1]!.toISOString());
      expect(Math.abs(since[1]!.getTime() - since[0]!.getTime())).toBeLessThan(60_000);
    });

    test('the source gets the orders it can ask about again, and names the unfinished ones', async () => {
      const s = setup();
      s.orders.upsert(s.shop.id, { ...order('again', 5), sourceId: '77' });
      s.orders.upsert(s.shop.id, { ...order('imported', 5), status: 'shipping' });
      const list = vi.spyOn(s.fake, 'listOrders').mockImplementation(async (o) => (o.onOpen?.([]), []));
      await s.host.attach(s.shop);
      expect(list.mock.calls[0]![0].stored?.map((o) => o.sourceId)).toEqual(['77']);
      expect(s.orders.get(s.shop.id, 'imported')!.status).toBe('other');
    });

    test('a shop removed while its orders load ends quietly', async () => {
      const s = setup();
      let fail!: (e: Error) => void;
      vi.spyOn(s.fake, 'listOrders').mockReturnValue(new Promise((_, r) => (fail = r)));
      await s.host.attach(s.shop);
      await s.host.detach(s.shop.id);
      s.events.length = 0;
      fail(new Error('gone'));
      await flush();
      expect(s.events).toEqual([]);
    });

    test('orders that could not be read at the start are tried again, all of them, and the shop recovers', async () => {
      const s = withTimers();
      const list = vi.spyOn(s.fake, 'listOrders').mockRejectedValueOnce(new Error('timeout'));
      await s.host.attach(s.shop);
      expect(s.repo.get(s.shop.id)!.status).toBe('degraded');
      await s.tick();
      expect(Math.round((Date.now() - Date.parse(completeFrom(s)!)) / DAY)).toBe(60);
      expect(s.repo.get(s.shop.id)!.status).toBe('active');
      await s.tick();
      expect(Math.round((Date.now() - list.mock.calls.at(-1)![0].since!.getTime()) / DAY)).toBe(14);
    });

    test('a helper source that is closed leaves the shop as it was, and is asked again', async () => {
      const s = withTimers();
      vi.spyOn(s.fake, 'listOrders').mockRejectedValueOnce(new SourceUnavailableError('closed'));
      await s.host.attach(s.shop);
      expect(s.repo.get(s.shop.id)!.status).toBe('active');
      expect(completeFrom(s)).toBeUndefined();
      await s.tick();
      expect(completeFrom(s)).toBeDefined();
    });

    test('while one part still fails, another part working does not clear the warning', async () => {
      const s = withTimers();
      vi.spyOn(s.fake, 'listOrders').mockRejectedValueOnce(new Error('timeout'));
      vi.spyOn(s.fake, 'listProducts').mockRejectedValue(new Error('shape'));
      await s.host.attach(s.shop);
      await s.tick();
      expect(s.repo.get(s.shop.id)!.status).toBe('degraded');
    });

    test('a failed refresh is logged and leaves the shop as it was', async () => {
      const s = withTimers();
      await s.host.attach(s.shop);
      vi.spyOn(s.fake, 'listOrders').mockRejectedValue(new Error('timeout'));
      await s.tick();
      expect(s.repo.get(s.shop.id)!.status).toBe('active');
    });

    test("the platform's own counts are stored; an unreadable order list is not taken for complete", async () => {
      const s = withTimers();
      Object.assign(s.fake, { ordersUnreadable: true, getShopToday: vi.fn(async () => ({ toShip: 3, orders: 4 })) });
      vi.spyOn(s.fake, 'listOrders').mockResolvedValue([]);
      await s.host.attach(s.shop);
      expect(completeFrom(s)).toBeUndefined();
      const row = () => s.db.prepare('SELECT orders, visitors, to_ship FROM shop_today').get();
      expect(row()).toEqual({ orders: 4, visitors: null, to_ship: 3 });
      Object.assign(s.fake, { getShopToday: async () => ({ toShip: 2, orders: 5 }) });
      await s.tick();
      expect(row()).toEqual({ orders: 5, visitors: null, to_ship: 2 });
    });

    test('counts that cannot be read never mark the shop as broken', async () => {
      const s = setup();
      Object.assign(s.fake, { getShopToday: async () => Promise.reject(new Error('HTTP 500')) });
      await s.host.attach(s.shop);
      expect(s.repo.get(s.shop.id)!.status).toBe('active');
    });
  });
});
