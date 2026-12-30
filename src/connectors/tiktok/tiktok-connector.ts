import { ZodError } from 'zod';
import { NotImplementedError, SourceUnavailableError } from '../registry';
import type { ClosablePage, ConnectorEvent, Conversation, Message, Order, OrderStatus, PlatformConnector, Product, SendResult, SessionState, ShopContext } from '../types';
import { LOGIN, lookAt, ORDER_PAGE, OrderPageError, readOrderPage, SELLER_CENTER, type OrderTab, type OrderTable } from './order-page';
import { toTikTokOrder } from './orders';

const HOME = 'https://seller-vn.tiktok.com/';
const MIN = 60_000;
/** How often the owner's own order page is looked at. That loads nothing. */
const WATCH_MS = 30_000;
/**
 * TikTok answers repeated page loads with a slider check, so ShopDesk loads few: one per read. Reads
 * come every 10 minutes, a little early or late, hence a minute less than 20 minutes and two hours.
 */
const ALL_EVERY_MS = 19 * MIN;
const REST_EVERY_MS = 119 * MIN;
/** After starting or a login the owner's own pages load: ShopDesk's page waits. */
const SETTLE_MS = 5 * MIN;
/** For orders that left the first page of all orders, in turn. */
const OTHER_TABS: OrderTab[] = ['shipped', 'cancellation', 'completed'];
/** An order moves only forward here. */
const RANK: OrderStatus[] = ['other', 'unpaid', 'to_confirm', 'to_ship', 'cancel_requested', 'shipping', 'delivered', 'completed', 'cancelled', 'return_refund'];

type ListOrders = Parameters<PlatformConnector['listOrders']>[0];

export interface TikTokConnectorOptions {
  /** Shop Manager's connector for this shop: chats, replies, ratings, and orders the page doesn't show. */
  other?: PlatformConnector;
  log?: (msg: string, details?: Record<string, unknown>) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  every?: (fn: () => void, ms: number) => () => void;
}

const defaultEvery = (fn: () => void, ms: number) => {
  const t = setInterval(fn, ms);
  return () => clearInterval(t);
};

/** A TikTok shop: its orders from TikTok's own order page, the rest from another source where there is one. */
export class TikTokConnector implements PlatformConnector {
  readonly platform = 'tiktok';
  readonly urls = { login: HOME, home: HOME, chat: HOME };
  listReviews?: PlatformConnector['listReviews'];

  private ctx: ShopContext | null = null;
  private stop: (() => void) | null = null;
  /** Orders as TikTok's page showed them. */
  private readonly known = new Map<string, Order>();
  private chain: Promise<unknown> = Promise.resolve();
  private loadFrom = 0;
  private allAt = -Infinity;
  private otherTabAt = -Infinity;
  private nextTab = 0;
  /** The owner's order page as it was last looked at. */
  private lastLook = '';
  private signedOut = false;
  /** Where the owner's page stood when the shop turned out to be logged out. */
  private signedOutUrl = '';
  /** TikTok asked for a check: no more page loads until the owner sees orders again. */
  private checked = false;
  /** What the shop was told to need. */
  private state: SessionState = 'unknown';
  private readonly other: PlatformConnector | undefined;
  private readonly log: (msg: string, details?: Record<string, unknown>) => void;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly o: TikTokConnectorOptions = {}) {
    this.other = o.other;
    this.log = o.log ?? (() => {});
    this.now = o.now ?? Date.now;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    if (this.other?.listReviews) this.listReviews = (x) => this.other!.listReviews!(x);
  }

  async attach(ctx: ShopContext): Promise<void> {
    this.ctx = ctx;
    this.loadFrom = this.now() + SETTLE_MS;
    this.stop = (this.o.every ?? defaultEvery)(() => void this.watch(), WATCH_MS);
    await this.other?.attach({ ...ctx, emit: (e) => this.fromOther(e) });
  }

  async detach(): Promise<void> {
    this.stop?.();
    this.stop = null;
    this.ctx = null;
    await this.other?.detach();
  }

  async getSessionState(): Promise<SessionState> {
    return this.signedOut ? 'logged_out' : this.checked ? 'verification_required' : (this.other?.getSessionState() ?? 'unknown');
  }

  getShopIdentity(): Promise<{ platformShopId: string; name: string }> {
    return this.rest('getShopIdentity').getShopIdentity();
  }

  async listConversations(opts: { since?: Date; limit?: number }): Promise<Conversation[]> {
    return this.rest('listConversations').listConversations(opts);
  }

  async getMessages(conversationId: string, opts?: { before?: string; limit?: number }): Promise<Message[]> {
    return this.rest('getMessages').getMessages(conversationId, opts);
  }

  async sendText(conversationId: string, text: string): Promise<SendResult> {
    return this.rest('sendText').sendText(conversationId, text);
  }

  async listProducts(opts: { query?: string; limit?: number }): Promise<Product[]> {
    return this.rest('listProducts').listProducts(opts);
  }

  async getOrder(platformOrderId: string): Promise<Order> {
    return this.known.get(platformOrderId) ?? this.rest('getOrder').getOrder(platformOrderId);
  }

  listOrders(opts: ListOrders = {}): Promise<Order[]> {
    const read = this.chain.then(() => this.readOrders(opts));
    this.chain = read.catch(() => undefined);
    return read;
  }

  private rest(op: string): PlatformConnector {
    if (!this.other) throw new NotImplementedError(`tiktok.${op}`);
    return this.other;
  }

  private async readOrders(opts: ListOrders): Promise<Order[]> {
    for (const o of opts.stored ?? []) if (!this.known.has(o.platformOrderId)) this.known.set(o.platformOrderId, o);
    const spare = await this.readOther(opts);
    this.lookAtSession();
    const tab = this.tabDue(spare.whole);
    const page = tab ? await this.load(tab, opts) : null;
    this.tellSession(spare.whole, page !== null);
    if (spare.failed && !page) throw spare.failed;

    const since = (opts.since ?? new Date(0)).toISOString();
    const orders = this.merge(spare.orders, spare.whole).filter((o) => o.createdAt >= since);
    orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const limit = opts.limit ?? orders.length;
    if (!spare.whole) {
      if (tab !== 'all' || !page) opts.onPartial?.();
      else if (page.completeFrom && page.completeFrom > since) opts.onTruncated?.(page.completeFrom);
    }
    if (orders.length > limit) opts.onTruncated?.();
    return orders.slice(0, limit);
  }

  /** `whole`: every order in the time asked for, as the shop has it now. */
  private async readOther(opts: ListOrders): Promise<{ orders: Order[]; whole: boolean; failed?: unknown }> {
    if (!this.other) return { orders: [], whole: false };
    let whole = true;
    try {
      const { since, status, limit, onTruncated } = opts;
      const orders = await this.other.listOrders({ since, status, limit, onTruncated, onPartial: () => (whole = false) });
      return { orders, whole };
    } catch (e) {
      this.log('tiktok orders not read through the other source', { error: String(e) });
      return { orders: [], whole: false, ...(!(e instanceof SourceUnavailableError) && { failed: e }) };
    }
  }

  /** The page knows sizes, SKUs and prices. The other source only adds orders, and states further on. */
  private merge(spare: Order[], whole: boolean): Order[] {
    const updatedAt = new Date(this.now()).toISOString();
    const rest: Order[] = [];
    for (const s of spare) {
      const own = this.known.get(s.platformOrderId);
      // It gives no time of the last change. What it says of the shop as it is now is newer than what was read before.
      if (!own) rest.push(whole ? { ...s, updatedAt } : s);
      else if (whole) this.known.set(s.platformOrderId, RANK.indexOf(s.status) > RANK.indexOf(own.status) ? { ...own, status: s.status, platformStatus: s.platformStatus, trackingNo: own.trackingNo ?? s.trackingNo, updatedAt } : { ...own, updatedAt });
    }
    return [...this.known.values(), ...rest];
  }

  private tabDue(covered: boolean): OrderTab | null {
    const now = this.now();
    if (!this.ctx?.openOrders || this.signedOut || this.checked || now < this.loadFrom) return null;
    if (now - this.allAt >= (covered ? REST_EVERY_MS : ALL_EVERY_MS)) return 'all';
    return !covered && now - this.otherTabAt >= REST_EVERY_MS ? OTHER_TABS[this.nextTab % OTHER_TABS.length]! : null;
  }

  /** One page, loaded once. Null when it wasn't readable; why is remembered or logged. */
  private async load(tab: OrderTab, opts: ListOrders): Promise<{ completeFrom: string | null } | null> {
    if (tab === 'all') this.allAt = this.now();
    else {
      this.otherTabAt = this.now();
      this.nextTab += 1;
    }
    const page: ClosablePage = this.ctx!.openOrders!();
    try {
      const t = await readOrderPage(page, tab, { sleep: this.sleep });
      const { read, unreadable } = this.take(t, true);
      if (unreadable.length > 0) opts.onUnreadable?.(`tiktok order: ${unreadable.join(', ')}`);
      const oldest = read.reduce<string | null>((min, o) => (min === null || o.createdAt < min ? o.createdAt : min), null);
      const everything = t.paging!.total <= t.orders.length && unreadable.length === 0;
      return { completeFrom: everything ? null : (oldest ?? new Date(this.now()).toISOString()) };
    } catch (e) {
      if (!(e instanceof OrderPageError)) throw e;
      this.log('tiktok order page not read', { tab, reason: e.reason });
      if (e.reason === 'signed_out') this.loggedOut();
      if (e.reason === 'verification') this.checked = true;
      // Perhaps a check that looks different, or a slow page: either way, not again soon.
      if (e.reason === 'layout') this.loadFrom = this.now() + REST_EVERY_MS;
      return null;
    } finally {
      page.close();
    }
  }

  /** Remembers the orders of a table. Newest first, so after one that can't be read nothing older is promised. */
  private take(t: Pick<OrderTable, 'orders'>, fresh: boolean): { read: Order[]; changed: Order[]; unreadable: string[] } {
    const readAt = new Date(this.now()).toISOString();
    const read: Order[] = [];
    const changed: Order[] = [];
    const fields = new Set<string>();
    for (const raw of t.orders ?? []) {
      try {
        const o = toTikTokOrder(raw, readAt);
        const before = this.known.get(o.platformOrderId);
        // A page that has been open for a while may show an order as it was.
        if (!fresh && before && RANK.indexOf(o.status) < RANK.indexOf(before.status)) continue;
        if (!before || before.status !== o.status || before.trackingNo !== o.trackingNo || JSON.stringify(before.items) !== JSON.stringify(o.items)) changed.push(o);
        this.known.set(o.platformOrderId, o);
        if (fields.size === 0) read.push(o);
      } catch (e) {
        if (!(e instanceof ZodError)) throw e;
        for (const i of e.issues) fields.add(i.path.join('.'));
      }
    }
    if (fields.size > 0) this.log('tiktok order not readable', { fields: [...fields] }); // names only, never values
    return { read, changed, unreadable: [...fields] };
  }

  /** The owner's own page: free to look at, so it is read whenever it shows something new. */
  private async watch(): Promise<void> {
    if (!this.ctx) return;
    this.lookAtSession();
    const page = this.ctx.workspace?.();
    if (page && ORDER_PAGE.test(page.url())) {
      const t = await lookAt(page);
      if (!this.ctx) return; // detached while the page answered
      const look = JSON.stringify([page.url(), t?.orders]);
      // The same as last time is a page left open: it says nothing about now.
      if (t && !t.loading && !t.verification && t.orders && t.orders.length > 0 && look !== this.lastLook) {
        this.lastLook = look;
        this.checked = false;
        this.tellSession(false, true);
        for (const order of this.take(t, false).changed) this.ctx.emit({ type: 'order.updated', order });
      }
    }
    if (this.needsOwner() && !this.signedOut && !this.checked) this.tell('ok');
  }

  private ownerUrl(): string {
    return this.ctx?.workspace?.().url() ?? '';
  }

  private loggedOut(): void {
    this.signedOut = true;
    this.signedOutUrl = this.ownerUrl();
  }

  /** What the address of the owner's page says about the login. One that never moved says nothing new. */
  private lookAtSession(): void {
    const url = this.ownerUrl();
    if (LOGIN.test(url)) this.loggedOut();
    else if (this.signedOut && SELLER_CENTER.test(url) && url !== this.signedOutUrl) {
      this.signedOut = false;
      this.allAt = -Infinity;
      this.loadFrom = this.now() + SETTLE_MS;
    }
  }

  /** The owner has to act only when nothing else reads the shop's orders. */
  private tellSession(covered: boolean, read: boolean): void {
    if (covered || (!this.signedOut && !this.checked)) {
      if (covered || read || this.needsOwner()) this.tell('ok');
    } else this.tell(this.signedOut ? 'logged_out' : 'verification_required');
  }

  private tell(state: SessionState): void {
    if (state === this.state) return;
    this.state = state;
    this.ctx?.emit({ type: 'session.changed', state });
  }

  private needsOwner(): boolean {
    return this.state === 'logged_out' || this.state === 'verification_required';
  }

  /** Shop Manager answering again says nothing about the login in ShopDesk. */
  private fromOther(e: ConnectorEvent): void {
    if (e.type === 'session.changed' && e.state === 'ok' && this.needsOwner()) return;
    this.ctx?.emit(e);
  }
}
