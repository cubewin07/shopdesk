import { SHOP_PROBLEMS, shopProblem, type OnlineShop, type ShopProblem } from '../../core/domain';
import type { EventBus } from '../../core/events';
import type { SettlementReads } from '../../core/finance/settlement-reads';
import type { InboxStore } from '../../core/inbox/inbox-store';
import type { OrdersStore } from '../../core/orders/orders-store';
import type { ProductsStore } from '../../core/orders/products-store';
import type { EnqueueInput, EnqueueResult, Outbox, UnsentMessage } from '../../core/outbox/outbox';
import { OutboxProcessor } from '../../core/outbox/processor';
import { loadPolicy } from '../../core/policy/config';
import { REVIEW_DAYS, type ReviewsStore } from '../../core/reviews/reviews-store';
import type { ChatSyncStore } from '../../core/stats/chat-sync-store';
import type { ShopSyncStore } from '../../core/stats/shop-sync-store';
import type { ShopsRepo } from '../../core/store/shops-repo';
import type { ReturnsStore } from '../../core/tracking/returns-store';
import { problemFrom } from '../../connectors/problem';
import { connectorFor as defaultConnectorFor, FormatChangedError, NotImplementedError, NotLoggedInError, SourceUnavailableError } from '../../connectors/registry';
import type { ConnectorEvent, PlatformConnector } from '../../connectors/types';
import type { ViewHost } from '../shops/view-host';

export interface ConnectorHostDeps {
  repo: ShopsRepo;
  inbox: InboxStore;
  outbox: Outbox;
  orders: OrdersStore;
  products: ProductsStore;
  /** Which orders' fees to ask for, where a connector can read them. */
  settlements?: SettlementReads;
  /** Where returns are kept, for connectors that can read them. */
  returns?: ReturnsStore;
  reviews: ReviewsStore;
  /** What each shop's figures in Tổng quan are based on. */
  sync: ShopSyncStore;
  /** Which shops' chats are read, for the reply figures. */
  chats?: ChatSyncStore;
  bus: EventBus;
  /** Chats a person is typing in. */
  holds?: { active(conversationId: string): boolean };
  views: Pick<ViewHost, 'workerPage' | 'workspacePage' | 'senderPage' | 'ordersPage'>;
  /** Picks the connector for a shop (default: by platform; Sapo shops get the Sapo connector in main). */
  connectorFor?: (shop: OnlineShop) => PlatformConnector;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  log?: (msg: string, details?: unknown) => void;
  /** Whether the Mac has a network. What fails without one says nothing about a shop. */
  isOnline?: () => boolean;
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
/** Finished orders asked about their fees after each read of the orders: about half a minute. A first read of 60 days takes hours. */
const FEES_PER_READ = 50;
const PRODUCT_BACKFILL_LIMIT = 500;
/** Products have no live events: re-read them so Claude never quotes stock or prices for long. */
const PRODUCT_RESYNC_MS = 30 * 60_000;

/** Ratings come live from Seller Center, page by page: the recent ones often, all of them once a day (an answer given later shows up then). */
const REVIEW_RESYNC_DAYS = 7;
const REVIEW_RESYNC_MS = 45 * 60_000;
const REVIEW_FULL_EVERY_MS = 24 * 60 * 60_000;

/** Some returns must be answered within two days. Once a day the last months are read, so that none is missed. */
const RETURN_RESYNC_MS = 30 * 60_000;
const RETURN_FULL_EVERY_MS = 24 * 60 * 60_000;

/** The orders that could be read are stored; the others came in a format ShopDesk doesn't know. */
class UnreadableOrdersError extends FormatChangedError {}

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
  private readonly returnTimers = new Map<string, () => void>();
  private readonly readingFees = new WeakSet<PlatformConnector>();
  /** One shop at a time, so several shops never page through Seller Center at once. */
  private reviewQueue: Promise<void> = Promise.resolve();
  private returnQueue: Promise<void> = Promise.resolve();
  /** The parts of a shop that failed, and why; not an error the connector reported. Each is tried again with the next ok session, and the shop recovers when all work. */
  private readonly syncFailed = new Map<string, Map<SyncPart, ShopProblem>>();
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
      chatHeld: (conversationId) => deps.holds?.active(conversationId) ?? false,
      sleep: deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      random: deps.random ?? Math.random,
    });
  }

  async attach(shop: OnlineShop): Promise<void> {
    if (this.connectors.has(shop.id)) return;
    const connector = this.deps.connectorFor ? this.deps.connectorFor(shop) : defaultConnectorFor(shop.platform);
    this.connectors.set(shop.id, connector);
    if (connector.ownsConversation && this.deps.inbox.retireUnreachable(shop.id, (id) => connector.ownsConversation!(id)) > 0) this.deps.bus.emit({ type: 'shop.updated', shop });
    const views = this.deps.views;
    await connector.attach({
      shopId: shop.id,
      worker: views.workerPage(shop.id),
      ...(views.workspacePage ? { workspace: () => views.workspacePage!(shop.id) } : {}),
      ...(views.senderPage ? { openSender: () => views.senderPage!(shop.id) } : {}),
      ...(views.ordersPage ? { openOrders: () => views.ordersPage!(shop.id) } : {}),
      syncFailed: () => this.syncFailed.has(shop.id),
      emit: (e) => this.onEvent(shop.id, e),
    });
    // A warning from an earlier launch says nothing about this one: reading the chats decides again.
    if (shop.status === 'degraded' && this.deps.repo.get(shop.id)?.status === 'degraded') this.syncFailed.set(shop.id, new Map([['messages', shopProblem(shop) ?? 'messages']]));
    await this.safely(shop, 'messages', () => this.backfill(shop.id, connector));
    void this.kick(shop.id); // replies queued before a restart
    // Reading orders can take minutes: the next shop and the replies don't wait for it.
    void this.syncCatalog(shop, connector);
  }

  /** After sleep or an outage: fetch the chats that arrived meanwhile. A failure is only logged, the session check watches the shop. */
  async catchUp(): Promise<void> {
    await Promise.all(
      [...this.connectors].map(([shopId, connector]) =>
        this.backfill(shopId, connector).catch((e: unknown) => this.log('messages catch-up failed', { shopId, error: String(e) })),
      ),
    );
  }

  /** Orders and products, each with a re-sync timer. Also re-run after a login. */
  private async syncCatalog(shop: OnlineShop, connector: PlatformConnector): Promise<void> {
    await Promise.all([this.firstOrders(shop, connector), this.firstProducts(shop, connector)]).catch((e: unknown) => this.log('catalog sync failed', { shopId: shop.id, error: String(e) }));
  }

  private async firstOrders(shop: OnlineShop, connector: PlatformConnector): Promise<void> {
    let complete = false;
    const orders = await this.safely(shop, 'orders', async () => void (complete = await this.syncOrders(shop.id, connector, ORDER_BACKFILL_DAYS)));
    if (this.connectors.get(shop.id) !== connector) return; // removed meanwhile
    if (orders !== 'unsupported') this.keepOrdersFresh(shop, connector, complete);
    this.keepReviewsFresh(shop.id, connector);
    await this.syncToday(shop.id, connector);
    this.deps.bus.emit({ type: 'orders.synced', shopId: shop.id });
    await this.keepReturnsFresh(shop.id, connector);
    await this.syncFees(shop.id, connector);
  }

  private async firstProducts(shop: OnlineShop, connector: PlatformConnector): Promise<void> {
    if ((await this.safely(shop, 'products', () => this.syncProducts(shop.id, connector))) === 'ok' && this.connectors.get(shop.id) === connector && !this.productTimers.has(shop.id)) {
      const every = this.deps.every ?? defaultEvery;
      this.productTimers.set(
        shop.id,
        every(() => {
          if (this.connectors.get(shop.id) === connector) void this.safely(shop, 'products', () => this.syncProducts(shop.id, connector));
        }, PRODUCT_RESYNC_MS),
      );
    }
  }

  private keepOrdersFresh(shop: OnlineShop, connector: PlatformConnector, complete: boolean): void {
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
          .then(
            (whole) => {
              gap = !whole;
              this.recovered(shop.id, 'orders');
            },
            (e: unknown) => {
              // Waiting doesn't help against a changed format, so that one does.
              if (!(e instanceof UnreadableOrdersError)) throw e;
              if (this.connectors.get(shop.id) === connector && !this.marked(shop.id, 'orders')) this.partFailed(shop.id, 'orders', e);
            },
          )
          .then(() => this.syncToday(shop.id, connector))
          .then(() => this.deps.bus.emit({ type: 'orders.synced', shopId: shop.id }))
          .then(() => this.syncFees(shop.id, connector))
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

  /** Resolves when they were read a first time, so that the fees of those orders are asked for first. */
  private async keepReturnsFresh(shopId: string, connector: PlatformConnector): Promise<void> {
    if (!connector.listReturns || !this.deps.returns || this.connectors.get(shopId) !== connector) return;
    const every = this.deps.every ?? defaultEvery;
    const run = () => (this.returnQueue = this.returnQueue.then(() => this.syncReturns(shopId, connector)));
    // Already running after a new login: only the reading that the login had stopped is due.
    if (!this.returnTimers.has(shopId)) this.returnTimers.set(shopId, every(() => void run().then(() => this.syncFees(shopId, connector)), RETURN_RESYNC_MS));
    await run();
  }

  /** Like ratings: a failure is logged, and the page says since when nothing was read. */
  private async syncReturns(shopId: string, connector: PlatformConnector): Promise<void> {
    const store = this.deps.returns;
    if (!connector.listReturns || !store || this.connectors.get(shopId) !== connector) return;
    const lastFull = store.readsOf(shopId)?.fullAt;
    const full = !lastFull || Date.now() - Date.parse(lastFull) >= RETURN_FULL_EVERY_MS;
    try {
      const { returns, complete } = await connector.listReturns({ full });
      if (this.connectors.get(shopId) !== connector) return; // removed meanwhile
      store.record(shopId, returns, { full, complete });
      this.deps.bus.emit({ type: 'returns.changed', shopId });
    } catch (e) {
      this.log('returns not read', { shopId, error: String(e) });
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
    this.returnTimers.get(shopId)?.();
    this.returnTimers.delete(shopId);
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
  private async safely(shop: OnlineShop, part: SyncPart, run: () => Promise<void>): Promise<PartResult> {
    const connector = this.connectors.get(shop.id);
    try {
      await run();
      this.recovered(shop.id, part);
      return 'ok';
    } catch (e) {
      if (this.connectors.get(shop.id) !== connector) return 'skipped'; // removed meanwhile
      if (e instanceof NotImplementedError) {
        this.log(`${part} sync not available for this platform yet`, { shopId: shop.id, platform: shop.platform });
        // Orders or products can be missing; a shop whose chats nobody reads is not fine.
        if (part !== 'messages') this.recovered(shop.id, part);
        return 'unsupported';
      }
      if (e instanceof NotLoggedInError || e instanceof SourceUnavailableError) {
        this.log(e instanceof NotLoggedInError ? `${part} sync skipped: not logged in` : `${part} sync skipped: source not available`, { shopId: shop.id, error: e.message });
        return 'skipped';
      }
      this.partFailed(shop.id, part, e);
      return 'failed';
    }
  }

  private partFailed(shopId: string, part: SyncPart, e: unknown): void {
    const error = `${part} sync failed: ${e instanceof Error ? e.message : String(e)}`;
    const before = this.deps.repo.get(shopId);
    let failed = this.syncFailed.get(shopId);
    if (!failed && before?.status !== 'degraded') this.syncFailed.set(shopId, (failed = new Map()));
    failed?.set(part, problemFrom(e, part));
    // Remembered, so that it is read again once there is a network.
    if (this.offline()) return this.log('not read: the Mac is offline', { shopId, error });
    this.fail(shopId, error, failed ? worst(failed) : ((before && shopProblem(before)) ?? part));
  }

  private offline(): boolean {
    return this.deps.isOnline?.() === false;
  }

  /** The shop already carries a warning that covers this part. */
  private marked(shopId: string, part: SyncPart): boolean {
    return this.deps.repo.get(shopId)?.status === 'degraded' && (this.syncFailed.get(shopId)?.has(part) ?? true);
  }

  /** A part works again. The shop's warning goes once no part is failing; until then it names what still does. */
  private recovered(shopId: string, part: SyncPart): void {
    const failed = this.syncFailed.get(shopId);
    if (!failed?.delete(part)) return;
    if (failed.size === 0) this.syncFailed.delete(shopId);
    if (this.deps.repo.get(shopId)?.status !== 'degraded') return;
    this.deps.bus.emit({ type: 'shop.updated', shop: this.deps.repo.update(shopId, failed.size === 0 ? { status: 'active' } : { problem: worst(failed) }) });
  }

  /** Whether every order up to now was read: false when newer ones may be missing. */
  private async syncOrders(shopId: string, connector: PlatformConnector, days: number): Promise<boolean> {
    const startedAt = new Date();
    const daysAgo = (n: number) => new Date(startedAt.getTime() - n * 86_400_000);
    const since = daysAgo(days);
    let truncated = false;
    let completeFrom: string | undefined;
    let unreadable: string | undefined;
    let partial = false;
    let open: string[] | undefined;
    const reading = connector.listOrders({
      since,
      limit: ORDER_BACKFILL_LIMIT,
      stored: this.deps.orders.withSource(shopId, daysAgo(ORDER_BACKFILL_DAYS).toISOString()),
      onUnreadable: (error) => (unreadable = error),
      onOpen: (ids) => (open = ids),
      onPartial: () => (partial = true),
      onTruncated: (from) => {
        truncated = true;
        completeFrom = from;
      },
    });
    const list = await reading.catch((e: unknown) => {
      throw unreadable ? new UnreadableOrdersError(unreadable) : e;
    });
    if (this.connectors.get(shopId) !== connector) return false; // removed meanwhile
    for (const o of list) this.deps.orders.upsert(shopId, o);
    if (open) this.deps.orders.closeOthers(shopId, open, startedAt.toISOString());
    if (connector.ordersUnreadable) return true;
    // Lists are newest first, so one cut short is complete back to its oldest order, unless the source knows better.
    const from = truncated ? completeFrom ?? list.reduce((min, o) => (o.createdAt < min ? o.createdAt : min), startedAt.toISOString()) : since.toISOString();
    // With newer orders missing the shop keeps the time of its last full read, so its figures warn once that is old.
    if (!partial) this.deps.sync.recordOrders(shopId, from, startedAt.toISOString());
    if (unreadable) throw new UnreadableOrdersError(unreadable);
    return !partial;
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

  /** What the platform took off finished orders, a few at a time. Extra, like the counts: a failure is logged, and the page says which fees are missing. */
  private async syncFees(shopId: string, connector: PlatformConnector): Promise<void> {
    const store = this.deps.settlements;
    if (!store || !connector.readSettlements || this.readingFees.has(connector) || this.connectors.get(shopId) !== connector) return;
    const due = store.due(shopId, FEES_PER_READ);
    if (due.length === 0) return;
    this.readingFees.add(connector);
    try {
      const reads = await connector.readSettlements(due);
      if (this.connectors.get(shopId) !== connector) return; // removed meanwhile
      if (store.record(shopId, reads) > 0) this.deps.bus.emit({ type: 'orders.synced', shopId });
      // Asked again and nothing new is news too: a return whose money hadn't been read since it changed.
      else if (reads.length > 0) this.deps.bus.emit({ type: 'returns.changed', shopId });
    } catch (e) {
      this.log('fees not read', { shopId, error: String(e) });
    } finally {
      this.readingFees.delete(connector);
    }
  }

  private async syncProducts(shopId: string, connector: PlatformConnector): Promise<void> {
    const list = await connector.listProducts({ limit: PRODUCT_BACKFILL_LIMIT });
    // Only a complete listing proves a product is gone; a capped one just refreshes what it has.
    if (list.length < PRODUCT_BACKFILL_LIMIT) this.deps.products.replaceAll(shopId, list);
    else for (const p of list) this.deps.products.upsert(shopId, p);
  }

  private async backfill(shopId: string, connector: PlatformConnector): Promise<void> {
    const read = this.deps.chats?.start(shopId);
    const conversations = await connector.listConversations({ limit: BACKFILL_CONVERSATIONS });
    for (const c of conversations) {
      const conversationId = this.deps.inbox.ingestConversation(shopId, c);
      for (const m of await connector.getMessages(c.platformConversationId, { limit: BACKFILL_MESSAGES })) this.deps.inbox.ingestMessage(shopId, m);
      this.deps.bus.emit({ type: 'inbox.updated', shopId, conversationId, live: false });
    }
    if (this.connectors.get(shopId) === connector) read?.(conversations);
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
        const ok = e.state === 'ok';
        const retry = ok && this.syncFailed.has(shopId);
        // Parts that failed keep their warning until they are read: a working login doesn't solve them.
        const stays = retry && before === 'degraded';
        if (!retry) this.syncFailed.delete(shopId);
        const problem = ok ? null : e.state === 'verification_required' ? 'verification_required' : 'logged_out';
        const shop = stays ? this.deps.repo.get(shopId)! : this.deps.repo.update(shopId, { status: ok ? 'active' : 'needs_login', problem });
        this.deps.bus.emit({ type: 'shop.updated', shop });
        this.deps.bus.emit({ type: 'session.changed', shopId, state: e.state });
        // Logged in again (or for the first time since launch): catch up on chats and the catalog a logged-out start skipped.
        const connector = this.connectors.get(shopId);
        if (ok && (before !== 'active' || retry) && connector) {
          void this.safely(shop, 'messages', () => this.backfill(shopId, connector)).then(() => this.syncCatalog(shop, connector));
        }
        return;
      }
      case 'connector.error':
        // Without a network only what runs on this Mac can be told apart; the connector says the rest again.
        if (this.offline() && !e.problem.startsWith('shopmanager_')) return this.log('not read: the Mac is offline', { shopId, error: e.error });
        this.syncFailed.delete(shopId);
        this.fail(shopId, e.error, e.problem);
        return;
      case 'order.updated': {
        if (this.deps.orders.upsert(shopId, e.order) === 'ignored') return;
        this.deps.bus.emit({ type: 'order.updated', shopId, platformOrderId: e.order.platformOrderId, status: e.order.status });
        return;
      }
    }
  }

  private fail(shopId: string, error: string, problem: ShopProblem): void {
    this.log('connector error', { shopId, error });
    // The login comes first: with it missing, other failures say nothing new.
    if (this.deps.repo.get(shopId)?.status === 'needs_login') return;
    const shop = this.deps.repo.update(shopId, { status: 'degraded', problem });
    this.deps.bus.emit({ type: 'shop.updated', shop });
    this.deps.bus.emit({ type: 'connector.error', shopId, error });
  }
}

/** What to say about several parts that failed. */
const worst = (failed: ReadonlyMap<SyncPart, ShopProblem>): ShopProblem => SHOP_PROBLEMS.find((p) => [...failed.values()].includes(p))!;
