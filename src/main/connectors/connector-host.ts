import type { Shop } from '../../core/domain';
import type { EventBus } from '../../core/events';
import type { InboxStore } from '../../core/inbox/inbox-store';
import type { OrdersStore } from '../../core/orders/orders-store';
import type { ProductsStore } from '../../core/orders/products-store';
import type { EnqueueInput, EnqueueResult, Outbox, UnsentMessage } from '../../core/outbox/outbox';
import { OutboxProcessor } from '../../core/outbox/processor';
import { loadPolicy } from '../../core/policy/config';
import { REVIEW_DAYS, type ReviewsStore } from '../../core/reviews/reviews-store';
import type { ShopSyncStore } from '../../core/stats/shop-sync-store';
import type { ShopsRepo } from '../../core/store/shops-repo';
import { connectorFor as defaultConnectorFor, NotImplementedError, NotLoggedInError, SourceUnavailableError } from '../../connectors/registry';
import type { ConnectorEvent, PlatformConnector } from '../../connectors/types';
import type { ViewHost } from '../shops/view-host';

export interface ConnectorHostDeps {
  repo: ShopsRepo;
  inbox: InboxStore;
  outbox: Outbox;
  orders: OrdersStore;
  products: ProductsStore;
  reviews: ReviewsStore;
  /** What each shop's figures in Tổng quan are based on. */
  sync: ShopSyncStore;
  bus: EventBus;
  views: Pick<ViewHost, 'workerPage' | 'senderPage' | 'ordersPage'>;
  /** Picks the connector for a shop (default: by platform; Sapo shops get the Sapo connector in main). */
  connectorFor?: (shop: Shop) => PlatformConnector;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  log?: (msg: string, details?: unknown) => void;
  /** Repeating timer (injectable for tests); returns a cancel function. */
  every?: (fn: () => void, ms: number) => () => void;
  /** e2e only (SHOPDESK_FAST_PACING=1): near-zero gaps and no typing delay. */
  fastPacing?: boolean;
}

const BACKFILL_CONVERSATIONS = 50;
const BACKFILL_MESSAGES = 30;
/** Two 30-day periods, so Tổng quan can compare them. */
const ORDER_BACKFILL_DAYS = 60;
const ORDER_BACKFILL_LIMIT = 5000;
/** Not every connector pushes order changes: re-read recent orders often (most are delivered within two weeks), and all of them every 6 hours. */
const ORDER_RESYNC_MS = 10 * 60_000;
const ORDER_RESYNC_DAYS = 14;
const ORDER_FULL_RESYNC_EVERY = 36;
const PRODUCT_BACKFILL_LIMIT = 500;
/** Products have no live events: re-read them so Claude never quotes stock or prices for long. */
const PRODUCT_RESYNC_MS = 30 * 60_000;

/** Ratings come live from Seller Center, page by page: the recent ones often, all of them once a day (an answer given later shows up then). */
const REVIEW_RESYNC_DAYS = 7;
const REVIEW_RESYNC_MS = 45 * 60_000;
const REVIEW_FULL_EVERY_MS = 24 * 60 * 60_000;

type SyncPart = 'messages' | 'orders' | 'products';
/** `unsupported`: this platform can't, so don't ask again. `skipped`: not now (logged out, a helper source closed). */
type PartResult = 'ok' | 'unsupported' | 'skipped' | 'failed';

const defaultEvery = (fn: () => void, ms: number) => {
  const t = setInterval(fn, ms);
  return () => clearInterval(t);
};

/** Runs one connector per shop and routes its events into the inbox; sends only via the outbox. */
export class ConnectorHost {
  private readonly connectors = new Map<string, PlatformConnector>();
  private readonly processor: OutboxProcessor;
  private readonly productTimers = new Map<string, () => void>();
  private readonly orderTimers = new Map<string, () => void>();
  private readonly reviewTimers = new Map<string, () => void>();
  /** One shop at a time, so several shops never page through Seller Center at once. */
  private reviewQueue: Promise<void> = Promise.resolve();
  /** Shops degraded by failed syncs, with the parts that failed; not by an error the connector reported. They recover when each part works again, or with the next ok session. */
  private readonly syncFailed = new Map<string, Set<SyncPart>>();
  private readonly log: (msg: string, details?: unknown) => void;

  constructor(private readonly deps: ConnectorHostDeps) {
    this.log = deps.log ?? (() => {});
    this.processor = new OutboxProcessor({
      outbox: deps.outbox,
      inbox: deps.inbox,
      // The only caller of connector.sendText in the app (AGENTS.md hard rule).
      send: async (shopId, platformConversationId, text) => {
        const c = this.connectors.get(shopId);
        return c ? c.sendText(platformConversationId, text) : { ok: false, error: 'not_attached' };
      },
      policyFor: (shopId) => {
        const policy = loadPolicy().platforms[deps.repo.get(shopId)?.platform ?? 'fake'];
        return deps.fastPacing ? { ...policy, minGapMs: 0, maxGapMs: 50 } : policy;
      },
      typingMsPerChar: deps.fastPacing ? 0 : undefined,
      dryRun: (shopId) => deps.repo.get(shopId)?.dryRun ?? false,
      sleep: deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      random: deps.random ?? Math.random,
    });
  }

  async attach(shop: Shop): Promise<void> {
    if (this.connectors.has(shop.id)) return;
    const connector = this.deps.connectorFor ? this.deps.connectorFor(shop) : defaultConnectorFor(shop.platform);
    this.connectors.set(shop.id, connector);
    if (connector.ownsConversation && this.deps.inbox.retireUnreachable(shop.id, (id) => connector.ownsConversation!(id)) > 0) this.deps.bus.emit({ type: 'shop.updated', shop });
    const views = this.deps.views;
    await connector.attach({
      shopId: shop.id,
      worker: views.workerPage(shop.id),
      ...(views.senderPage ? { openSender: () => views.senderPage!(shop.id) } : {}),
      ...(views.ordersPage ? { openOrders: () => views.ordersPage!(shop.id) } : {}),
      syncFailed: () => this.syncFailed.has(shop.id),
      emit: (e) => this.onEvent(shop.id, e),
    });
    // A warning from an earlier launch says nothing about this one: reading the chats decides again.
    if (shop.status === 'degraded' && this.deps.repo.get(shop.id)?.status === 'degraded') this.syncFailed.set(shop.id, new Set(['messages']));
    await this.safely(shop, 'messages', () => this.backfill(shop.id, connector));
    await this.syncCatalog(shop, connector);
    void this.kick(shop.id); // replies queued before a restart
  }

  /** After sleep or an outage: fetch the chats that arrived meanwhile. A failure is only logged, the session check watches the shop. */
  async catchUp(): Promise<void> {
    await Promise.all(
      [...this.connectors].map(([shopId, connector]) =>
        this.backfill(shopId, connector).catch((e: unknown) => this.log('messages catch-up failed', { shopId, error: String(e) })),
      ),
    );
  }

  /** Orders, then products with a re-sync timer once a listing works. Also re-run after a login. */
  private async syncCatalog(shop: Shop, connector: PlatformConnector): Promise<void> {
    const orders = await this.safely(shop, 'orders', () => this.syncOrders(shop.id, connector, ORDER_BACKFILL_DAYS));
    if (orders !== 'unsupported') this.keepOrdersFresh(shop, connector, orders === 'ok');
    this.keepReviewsFresh(shop.id, connector);
    await this.syncToday(shop.id, connector);
    if ((await this.safely(shop, 'products', () => this.syncProducts(shop.id, connector))) === 'ok' && !this.productTimers.has(shop.id)) {
      const every = this.deps.every ?? defaultEvery;
      this.productTimers.set(
        shop.id,
        every(() => {
          if (this.connectors.get(shop.id) === connector) void this.safely(shop, 'products', () => this.syncProducts(shop.id, connector));
        }, PRODUCT_RESYNC_MS),
      );
    }
    this.deps.bus.emit({ type: 'orders.synced', shopId: shop.id });
  }

  private keepOrdersFresh(shop: Shop, connector: PlatformConnector, complete: boolean): void {
    if (this.orderTimers.has(shop.id)) return;
    const every = this.deps.every ?? defaultEvery;
    let runs = 0;
    let gap = !complete; // orders may be missing since the last good read: the next one goes all the way back
    this.orderTimers.set(
      shop.id,
      every(() => {
        if (this.connectors.get(shop.id) !== connector) return;
        const days = gap || ++runs % ORDER_FULL_RESYNC_EVERY === 0 ? ORDER_BACKFILL_DAYS : ORDER_RESYNC_DAYS;
        gap = true;
        // A refresh that fails is tried again in 10 minutes: no reason to mark the shop as broken.
        this.syncOrders(shop.id, connector, days)
          .then(() => {
            gap = false;
            this.recovered(shop.id, 'orders');
            return this.syncToday(shop.id, connector);
          })
          .then(() => this.deps.bus.emit({ type: 'orders.synced', shopId: shop.id }))
          .catch((e: unknown) => this.log('orders refresh failed', { shopId: shop.id, error: String(e) }));
      }, ORDER_RESYNC_MS),
    );
  }

  private keepReviewsFresh(shopId: string, connector: PlatformConnector): void {
    if (!connector.listReviews || this.reviewTimers.has(shopId)) return;
    const every = this.deps.every ?? defaultEvery;
    const run = () => void (this.reviewQueue = this.reviewQueue.then(() => this.syncReviews(shopId, connector)));
    this.reviewTimers.set(shopId, every(run, REVIEW_RESYNC_MS));
    run();
  }

  /** Ratings are extra: a failure is logged, the page says how old they are, and the shop stays as it is. */
  private async syncReviews(shopId: string, connector: PlatformConnector): Promise<void> {
    if (!connector.listReviews || this.connectors.get(shopId) !== connector) return;
    const at = new Date();
    const lastFull = this.deps.reviews.fullReadAt(shopId);
    const full = !lastFull || at.getTime() - Date.parse(lastFull) >= REVIEW_FULL_EVERY_MS;
    const since = new Date(at.getTime() - (full ? REVIEW_DAYS : REVIEW_RESYNC_DAYS) * 86_400_000);
    let truncated = false;
    try {
      const list = await connector.listReviews({ since, onTruncated: () => (truncated = true) });
      if (this.connectors.get(shopId) !== connector) return; // removed meanwhile
      const from = truncated ? list.reduce((min, r) => (r.createdAt < min ? r.createdAt : min), at.toISOString()) : since.toISOString();
      this.deps.reviews.record(shopId, list, { from, at: at.toISOString(), full });
      this.deps.bus.emit({ type: 'reviews.synced', shopId });
    } catch (e) {
      this.log('ratings not read', { shopId, error: String(e) });
    }
  }

  async detach(shopId: string): Promise<void> {
    // Synchronously first: nothing queued for this shop may reach the platform any more.
    this.deps.outbox.dropShop(shopId, 'shop_removed');
    this.productTimers.get(shopId)?.();
    this.productTimers.delete(shopId);
    this.orderTimers.get(shopId)?.();
    this.orderTimers.delete(shopId);
    this.reviewTimers.get(shopId)?.();
    this.reviewTimers.delete(shopId);
    const connector = this.connectors.get(shopId);
    this.connectors.delete(shopId);
    this.syncFailed.delete(shopId);
    await connector?.detach();
  }

  send(req: EnqueueInput): EnqueueResult {
    const res = this.deps.outbox.enqueue(req);
    const owner = this.deps.inbox.shopOf(req.conversationId);
    if (res.status === 'queued' && owner) void this.kick(owner.shopId);
    return res;
  }

  /** Before a restart for an update: resolves when no reply is on its way. New ones wait in the queue. */
  holdSending(): Promise<void> {
    return this.processor.hold();
  }

  /** The restart didn't happen: send what waited. */
  resumeSending(): void {
    this.processor.release();
    for (const shopId of this.connectors.keys()) void this.kick(shopId);
  }

  unsent(conversationId: string): UnsentMessage[] {
    return this.deps.outbox.unsent(conversationId);
  }

  dismiss(outboxId: string): void {
    this.deps.outbox.dismiss(outboxId);
  }

  connectorOf(shopId: string): PlatformConnector | null {
    return this.connectors.get(shopId) ?? null;
  }

  private kick(shopId: string): Promise<void> {
    return this.processor.kick(shopId).catch((e) => this.log('outbox drain failed', { shopId, error: String(e) }));
  }

  /** Each sync part fails on its own: a platform without orders support still gets its chat. */
  private async safely(shop: Shop, part: SyncPart, run: () => Promise<void>): Promise<PartResult> {
    try {
      await run();
      this.recovered(shop.id, part);
      return 'ok';
    } catch (e) {
      if (e instanceof NotImplementedError) {
        this.log(`${part} sync not available for this platform yet`, { shopId: shop.id, platform: shop.platform });
        this.recovered(shop.id, part);
        return 'unsupported';
      }
      if (e instanceof NotLoggedInError || e instanceof SourceUnavailableError) {
        this.log(e instanceof NotLoggedInError ? `${part} sync skipped: not logged in` : `${part} sync skipped: source not available`, { shopId: shop.id, error: e.message });
        return 'skipped';
      }
      const failed = this.syncFailed.get(shop.id);
      if (failed) failed.add(part);
      else if (this.deps.repo.get(shop.id)?.status !== 'degraded') this.syncFailed.set(shop.id, new Set([part]));
      this.fail(shop.id, `${part} sync failed: ${e instanceof Error ? e.message : String(e)}`);
      return 'failed';
    }
  }

  /** A part works again. The shop's warning goes once no part is failing. */
  private recovered(shopId: string, part: SyncPart): void {
    const failed = this.syncFailed.get(shopId);
    if (!failed?.delete(part) || failed.size > 0) return;
    this.syncFailed.delete(shopId);
    if (this.deps.repo.get(shopId)?.status !== 'degraded') return;
    this.deps.bus.emit({ type: 'shop.updated', shop: this.deps.repo.update(shopId, { status: 'active' }) });
  }

  private async syncOrders(shopId: string, connector: PlatformConnector, days: number): Promise<void> {
    const startedAt = new Date();
    const since = new Date(startedAt.getTime() - days * 86_400_000);
    let truncated = false;
    let completeFrom: string | undefined;
    const list = await connector.listOrders({
      since,
      limit: ORDER_BACKFILL_LIMIT,
      onTruncated: (from) => {
        truncated = true;
        completeFrom = from;
      },
    });
    if (this.connectors.get(shopId) !== connector) return; // removed meanwhile
    for (const o of list) this.deps.orders.upsert(shopId, o);
    if (connector.ordersUnreadable) return;
    // Lists are newest first, so one cut short is complete back to its oldest order, unless the source knows better.
    const from = truncated ? completeFrom ?? list.reduce((min, o) => (o.createdAt < min ? o.createdAt : min), startedAt.toISOString()) : since.toISOString();
    this.deps.sync.recordOrders(shopId, from, startedAt.toISOString());
  }

  /** Extra figures only: a failure is logged and the last reading stays, with its time. */
  private async syncToday(shopId: string, connector: PlatformConnector): Promise<void> {
    if (!connector.getShopToday) return;
    try {
      const today = await connector.getShopToday();
      if (this.connectors.get(shopId) === connector) this.deps.sync.recordToday(shopId, today, new Date().toISOString());
    } catch (e) {
      this.log('counts for today not read', { shopId, error: String(e) });
    }
  }

  private async syncProducts(shopId: string, connector: PlatformConnector): Promise<void> {
    const list = await connector.listProducts({ limit: PRODUCT_BACKFILL_LIMIT });
    // Only a complete listing proves a product is gone; a capped one just refreshes what it has.
    if (list.length < PRODUCT_BACKFILL_LIMIT) this.deps.products.replaceAll(shopId, list);
    else for (const p of list) this.deps.products.upsert(shopId, p);
  }

  private async backfill(shopId: string, connector: PlatformConnector): Promise<void> {
    const conversations = await connector.listConversations({ limit: BACKFILL_CONVERSATIONS });
    for (const c of conversations) {
      const conversationId = this.deps.inbox.ingestConversation(shopId, c);
      for (const m of await connector.getMessages(c.platformConversationId, { limit: BACKFILL_MESSAGES })) this.deps.inbox.ingestMessage(shopId, m);
      this.deps.bus.emit({ type: 'inbox.updated', shopId, conversationId, live: false });
    }
  }

  private onEvent(shopId: string, e: ConnectorEvent): void {
    if (!this.connectors.has(shopId)) return; // late event from a detached connector
    switch (e.type) {
      case 'message.received':
      case 'message.sent': {
        const { conversationId, inserted } = this.deps.inbox.ingestMessage(shopId, e.message);
        if (inserted) this.deps.bus.emit({ type: 'inbox.updated', shopId, conversationId, live: true });
        return;
      }
      case 'conversation.updated': {
        const conversationId = this.deps.inbox.ingestConversation(shopId, e.conversation);
        this.deps.bus.emit({ type: 'inbox.updated', shopId, conversationId, live: true });
        return;
      }
      case 'session.changed': {
        const before = this.deps.repo.get(shopId)?.status;
        this.syncFailed.delete(shopId);
        const shop = this.deps.repo.update(shopId, { status: e.state === 'ok' ? 'active' : 'needs_login' });
        this.deps.bus.emit({ type: 'shop.updated', shop });
        this.deps.bus.emit({ type: 'session.changed', shopId, state: e.state });
        // Logged in again (or for the first time since launch): catch up on chats and the catalog a logged-out start skipped.
        const connector = this.connectors.get(shopId);
        if (e.state === 'ok' && before !== 'active' && connector) {
          void this.safely(shop, 'messages', () => this.backfill(shopId, connector)).then(() => this.syncCatalog(shop, connector));
        }
        return;
      }
      case 'connector.error':
        this.syncFailed.delete(shopId);
        this.fail(shopId, e.error);
        return;
      case 'order.updated': {
        if (this.deps.orders.upsert(shopId, e.order) === 'ignored') return;
        this.deps.bus.emit({ type: 'order.updated', shopId, platformOrderId: e.order.platformOrderId, status: e.order.status });
        return;
      }
    }
  }

  private fail(shopId: string, error: string): void {
    this.log('connector error', { shopId, error });
    const shop = this.deps.repo.update(shopId, { status: 'degraded' });
    this.deps.bus.emit({ type: 'shop.updated', shop });
    this.deps.bus.emit({ type: 'connector.error', shopId, error });
  }
}
