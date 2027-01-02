import type { SettlementRead } from '../../core/finance/settlement-reads';
import { NotImplementedError, NotLoggedInError, SourceUnavailableError } from '../registry';
import type { ClosablePage, Conversation, ConnectorEvent, Message, Order, PlatformConnector, PlatformReturn, Product, SendResult, SessionState, ShopContext, ShopReads, ShopToday } from '../types';
import { chatFetch, type ChatRequest, type ChatResponse } from './chat-api';
import { sendViaChatBox } from './chat-box';
import { mapConversationList, mapHistory } from './history';
import { readIncomes } from './income-reader';
import { decodePush } from './map';
import { OrderPageError, readOrderIds, within, type OrderSort, type OrderTab } from './order-page';
import { OrderDetailError, ShopeeOrderReader } from './order-reader';
import { listShopeeOrders, shopeeOrderCounts } from './orders';
import { MetricsRefusedError, shopeeKeyMetrics, shopeeOpenOrders } from './today';
import { pageFetch, type PageRequest, type PageResponse } from './page-api';
import { listShopeeProducts } from './products';
import { readReturns } from './return-list';
import { identityOf, sessionStateOf, SHOP_INFO } from './session';
import { DRAIN_SCRIPT, INSTALL_SCRIPT, joinScript, type TapDrain } from './tap-script';

const HOME = 'https://banhang.shopee.vn/';
const SELLER_CENTER = /^https:\/\/banhang\.shopee\.vn\//;
const LOGIN = /^https:\/\/accounts\.shopee\.vn\//;
const VERIFY = /\/verify|captcha/i;
/** The chat worker Seller Center VN used on 2026-12-21; the tap prefers the one it sees the page create. */
const DEFAULT_WORKER = { url: 'https://banhang.shopee.vn/chateasy/worker.js?v=0.0.28', name: 'vn_live_seller-push-ws' };

const DRAIN_MS = 1500;
const SESSION_MS = 5 * 60_000;
const JOIN_AFTER_MS = 20_000;
const GIVE_UP_AFTER_MS = 60_000;
/** How long after pressing Enter the pushed copy of our own message may take. */
const CONFIRM_MS = 15_000;
/** Seller Center's own chat calls for the list and history (docs/platforms/shopee.md → Q4). */
const CHAT_LIST = '/webchat/api/v1.2/mini/conversations';
const HISTORY_PAGE = 20;
/** Gap before each history request, so a backfill of many chats is not a burst. */
const HISTORY_GAP_MS = 400;
/** Seller Center's chat logs in a moment after the page loads; the list waits for it this long. */
const CHAT_SESSION_TRIES = 6;
const CHAT_SESSION_WAIT_MS = 5000;
const KEEP_MESSAGES = 50;

export interface ShopeeConnectorOptions {
  every?: (fn: () => void, ms: number) => () => void;
  now?: () => number;
  log?: (msg: string, details?: Record<string, unknown>) => void;
  sleep?: (ms: number) => Promise<void>;
  /** Poll step for the chat-box sender (tests use 0). */
  stepMs?: number;
  /** Reads the orders and ratings instead of ShopDesk itself (the ShopManager bridge). */
  reads?: ShopReads;
}

interface OwnWaiter {
  conversationId: string;
  text: string;
  resolve: (platformMessageId: string | null) => void;
}

const defaultEvery = (fn: () => void, ms: number) => {
  const t = setInterval(fn, ms);
  return () => clearInterval(t);
};

/**
 * Reads and answers Shopee shops from their own logged-in session. Reading happens in the hidden worker
 * view (Phase 9); sending types into Seller Center's chat box in a hidden sender view (Phase 10), with
 * trusted Electron input. Never a debugger (docs/platforms/shopee.md → Bot detection).
 */
export class ShopeeConnector implements PlatformConnector {
  readonly platform = 'shopee' as const;
  readonly urls = { login: HOME, home: HOME, chat: HOME };
  ordersUnreadable?: true;
  /** Only with a helper source: ShopDesk doesn't read Shopee's rating pages itself yet. */
  readonly listReviews?: PlatformConnector['listReviews'];

  private ctx: ShopContext | null = null;
  private stops: (() => void)[] = [];
  private lastState: SessionState | null = null;
  /** The last session check could not tell (no network, a server error). */
  private unclear = false;
  private platformShopId: string | null = null;
  private lastWorker: { url: string; name: string } | null = null;
  private pageSince = 0;
  private joinTried = false;
  private reportedNoWorker = false;
  /** No live messages come in. The page is loaded again at each session check until they do, and each try that fails is said. */
  private chatLost = false;
  private reportedErrors = new Set<string>();
  private reportedChatProblems = new Set<string>();
  private loggedOrderShape = false;
  /** Shopee refused the metrics call: asking again and again would look like a bot. */
  private metricsRefused = false;
  /** What arrived since connecting; history calls are not known yet (Q4). */
  private readonly seenConversations = new Map<string, Conversation>();
  /** New chats waiting for the list read that tells buyers from other shops, with their pushes in order. */
  private readonly classifying = new Map<string, Extract<ReturnType<typeof decodePush>, { kind: 'message' }>[]>();
  private listRead: Promise<void> | null = null;
  private readonly seenMessages = new Map<string, Message[]>();
  private readonly every: NonNullable<ShopeeConnectorOptions['every']>;
  private readonly now: () => number;
  private readonly log: NonNullable<ShopeeConnectorOptions['log']>;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly stepMs: number | undefined;
  /** One send at a time per shop: the chat box is a single shared input. */
  private sendChain: Promise<unknown> = Promise.resolve();
  private readonly ownWaiters = new Set<OwnWaiter>();

  private readonly reads: ShopReads | undefined;
  /** One order read at a time. */
  private orderChain: Promise<unknown> = Promise.resolve();
  private orderReader: ShopeeOrderReader | null = null;
  /** Shopee asked for verification on the order page: opening it again and again would look like a bot. Until the next login. */
  private ordersRefused = false;
  /** The same for what finished orders brought in. */
  private incomeRefused = false;
  /** And for the list of returns. */
  private returnsRefused = false;

  constructor(opts: ShopeeConnectorOptions = {}) {
    this.reads = opts.reads;
    if (!opts.reads) this.ordersUnreadable = true;
    if (opts.reads?.listReviews) this.listReviews = (o) => opts.reads!.listReviews!(o);
    this.every = opts.every ?? defaultEvery;
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? (() => {});
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.stepMs = opts.stepMs;
  }

  async attach(ctx: ShopContext): Promise<void> {
    this.ctx = ctx;
    if (ctx.openOrders) delete this.ordersUnreadable;
    this.stops.push(ctx.worker.onDomReady(() => void this.onPage()));
    await this.load();
    await this.onPage();
    this.stops.push(this.every(() => void this.drain(), DRAIN_MS));
    this.stops.push(this.every(() => void this.checkSession(), SESSION_MS));
    await this.checkSession();
  }

  async detach(): Promise<void> {
    for (const stop of this.stops.splice(0)) stop();
    this.ctx = null;
  }

  async getSessionState(): Promise<SessionState> {
    return (await this.probe()).state;
  }

  async getShopIdentity(): Promise<{ platformShopId: string; name: string }> {
    this.requireSellerCenter('getShopIdentity');
    return identityOf(await this.fetch(SHOP_INFO));
  }

  private async probe(): Promise<{ state: SessionState; res?: PageResponse }> {
    const url = this.worker().url();
    if (VERIFY.test(url)) return { state: 'verification_required' };
    if (LOGIN.test(url)) return { state: 'logged_out' };
    if (!SELLER_CENTER.test(url)) return { state: 'unknown' };
    const res = await this.fetch(SHOP_INFO);
    return { state: sessionStateOf(res), res };
  }

  /**
   * The shop's conversations as Seller Center's chat lists them (one page), merged with what pushes
   * delivered since connecting. Remembered, so replies to older chats work after a restart.
   */
  async listConversations(opts: { limit?: number } = {}): Promise<Conversation[]> {
    const shopId = this.loggedInShopId();
    if (shopId) {
      const r = await this.chat({ method: 'POST', path: CHAT_LIST, body: { next_timestamp_nano: '', direction: 'older', biz_id: 0, on_message_received: true } }, CHAT_SESSION_TRIES);
      if (r) {
        const m = mapConversationList(r.json, shopId);
        if (!m.ok) this.mismatch(m.error);
        else for (const c of m.conversations) {
          const seen = this.seenConversations.get(c.platformConversationId);
          if (!seen || seen.lastMessageAt <= c.lastMessageAt) this.seenConversations.set(c.platformConversationId, c);
        }
      }
    }
    const all = [...this.seenConversations.values()].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    return opts.limit ? all.slice(0, opts.limit) : all;
  }

  /** Shopee's ids are numbers; ShopManager's (chats imported before ShopDesk read Shopee itself) are UUIDs. */
  ownsConversation(platformConversationId: string): boolean {
    return /^\d+$/.test(platformConversationId);
  }

  /** One page of history (up to 20, oldest first) merged with pushed messages. Never marks anything read. */
  async getMessages(conversationId: string, opts: { limit?: number } = {}): Promise<Message[]> {
    const shopId = this.loggedInShopId();
    if (shopId && /^\d+$/.test(conversationId)) {
      await this.sleep(HISTORY_GAP_MS);
      const r = await this.chat(
        { method: 'GET', path: `${CHAT_LIST}/${conversationId}/messages`, query: { shop_id: shopId, offset: 0, limit: HISTORY_PAGE, direction: 'older', biz_id: 0, on_message_received: true } },
        1,
      );
      if (r) {
        const m = mapHistory(r.json, conversationId, shopId);
        if (!m.ok) {
          if (m.shape && !this.reportedErrors.has(m.error)) this.log('shopee history shape', m.shape);
          this.mismatch(m.error);
        }
        else this.mergeMessages(conversationId, m.messages);
      }
    }
    const list = this.seenMessages.get(conversationId) ?? [];
    return opts.limit ? list.slice(-opts.limit) : [...list];
  }

  /**
   * Types the reply into Seller Center's own chat box in the hidden sender page (Shopee signs sends;
   * decision log 2026-12-21), then waits for Shopee's pushed copy of our own message as proof.
   * Failures before Enter are safe to retry. After Enter, no copy means `unconfirmed`, never retried.
   * Only the outbox calls this.
   */
  sendText(conversationId: string, text: string): Promise<SendResult> {
    const run = this.sendChain.then(() => this.sendOnce(conversationId, text));
    this.sendChain = run.catch(() => undefined);
    return run;
  }

  private async sendOnce(conversationId: string, text: string): Promise<SendResult> {
    if (!this.ctx) return { ok: false, error: 'not_attached' };
    if (this.lastState !== 'ok') return { ok: false, error: 'logged_out' };
    const conv = this.seenConversations.get(conversationId);
    if (!conv) return { ok: false, error: 'chat_not_found' };
    if (!this.ctx.openSender) return { ok: false, error: 'not_supported_yet' };
    const page = this.ctx.openSender();

    let waiter: OwnWaiter | undefined;
    const confirmed = new Promise<string | null>((resolve) => {
      waiter = { conversationId, text, resolve };
      this.ownWaiters.add(waiter);
    });
    const settle = (id: string | null) => {
      if (!waiter || !this.ownWaiters.has(waiter)) return;
      this.ownWaiters.delete(waiter);
      waiter.resolve(id);
    };

    const r = await sendViaChatBox(page, conv.buyerName, text, { sleep: this.sleep, stepMs: this.stepMs }).catch(() => ({ stage: 'not_sent' as const, error: 'layout_changed' as const, step: 'script' as const }));
    if (r.stage === 'not_sent') {
      settle(null);
      if (r.error === 'verification_required') this.noteVerification();
      else this.log('shopee send not attempted', { error: r.error, ...(r.step && { step: r.step }) });
      return { ok: false, error: r.error };
    }
    const timer = this.sleep(CONFIRM_MS).then(() => settle(null));
    const id = await confirmed;
    void timer;
    if (id) return { ok: true, platformMessageId: id };
    if (r.verification) {
      this.noteVerification();
      return { ok: false, error: 'verification_required' };
    }
    this.log('shopee send unconfirmed', {});
    return { ok: false, error: 'unconfirmed' };
  }

  private noteVerification(): void {
    if (this.lastState === 'verification_required') return;
    this.lastState = 'verification_required';
    this.emit({ type: 'session.changed', state: 'verification_required' });
  }

  async listOrders(opts: Parameters<ShopReads['listOrders']>[0] = {}): Promise<Order[]> {
    const open = this.ctx?.openOrders;
    if (open) return this.reads ? this.ownOrSpare(this.reads, open, opts) : this.ownOrders(open, opts);
    if (this.reads) return this.reads.listOrders(opts);
    const shopId = this.requireLoggedIn('listOrders');
    return listShopeeOrders(
      (req) => this.fetch(req),
      shopId,
      (msg, details) => {
        if (this.loggedOrderShape) return;
        this.loggedOrderShape = true;
        this.log(msg, details);
      },
    );
  }

  private async ownOrders(open: () => ClosablePage, opts: Parameters<ShopReads['listOrders']>[0]): Promise<Order[]> {
    this.requireLoggedIn('listOrders');
    const read = this.orderChain.then(() => this.readOrders(open, opts));
    this.orderChain = read.catch(() => undefined);
    return read;
  }

  /** The shop's own page says more: every product with its size, SKU and price. The other source names one product per order. */
  private async ownOrSpare(spare: ShopReads, open: () => ClosablePage, opts: Parameters<ShopReads['listOrders']>[0]): Promise<Order[]> {
    try {
      return await this.ownOrders(open, opts);
    } catch (e) {
      const list = await spare.listOrders(opts).catch(() => {
        throw e;
      });
      this.log('shopee orders read through the spare source', { error: String(e), orders: list.length });
      // It gives no time of the last change. What it says now is newer than what ShopDesk read before.
      const updatedAt = new Date(this.now()).toISOString();
      return list.map((o) => ({ ...o, updatedAt }));
    }
  }

  private async readOrders(open: () => ClosablePage, opts: Parameters<ShopReads['listOrders']>[0]): Promise<Order[]> {
    if (this.ordersRefused) throw new SourceUnavailableError('shopee order page asked for verification earlier');
    this.orderReader ??= new ShopeeOrderReader({
      ids: (tab, sort) => this.orderIds(open, tab, sort),
      fetch: (req) => this.fetchInTime(req),
      sleep: this.sleep,
      now: this.now,
      log: this.log,
    });
    const unreadable = (fields: string[]) => fields.length > 0 && opts.onUnreadable?.(`shopee order: ${fields.join(', ')}`);
    try {
      const { orders, completeFrom, unreadable: fields, open: unfinished } = await this.orderReader.read(opts.since ?? new Date(0), opts.stored);
      unreadable(fields);
      if (unfinished && opts.onOpen && (await this.countsAgree(unfinished.length))) opts.onOpen(unfinished);
      const limit = opts.limit ?? orders.length;
      if (completeFrom || orders.length > limit) opts.onTruncated?.(completeFrom ?? undefined);
      return orders.slice(0, limit);
    } catch (e) {
      if (e instanceof OrderDetailError) unreadable(e.fields);
      if (!(e instanceof OrderPageError)) throw e;
      this.log('shopee order page not read', { reason: e.reason });
      if (e.reason === 'signed_out') throw new NotLoggedInError('shopee.listOrders');
      if (e.reason === 'verification') this.ordersRefused = true;
      throw e;
    }
  }

  /** Others are closed on the strength of this list, so Shopee's own count must not know of more. */
  private async countsAgree(unfinished: number): Promise<boolean> {
    try {
      const c = await shopeeOrderCounts((req) => this.fetch(req), this.requireLoggedIn('listOrders'));
      return c.unpaid + c.toShip + c.shipping <= unfinished;
    } catch (e) {
      this.log('shopee order counts not read', { error: String(e) });
      return false;
    }
  }

  /** A new page for every tab: one that is slow to load never shows the tab before it. */
  private async orderIds(open: () => ClosablePage, tab: OrderTab, sort?: OrderSort): Promise<{ ids: string[]; more: boolean }> {
    const page = open();
    try {
      return await readOrderIds(page, tab, { sleep: this.sleep, stepMs: this.stepMs }, sort);
    } finally {
      page.close();
    }
  }

  async readSettlements(platformOrderIds: readonly string[]): Promise<SettlementRead[]> {
    this.requireLoggedIn('readSettlements');
    if (this.incomeRefused || this.ordersRefused) throw new SourceUnavailableError('shopee refused or asked for verification earlier');
    const { reads, refused, everywhere } = await readIncomes(platformOrderIds, { fetch: (req) => this.fetchInTime(req), sleep: this.sleep, log: this.log });
    this.incomeRefused = refused;
    if (everywhere) this.returnsRefused = true;
    return reads;
  }

  async listReturns(opts: { full: boolean }): Promise<{ returns: PlatformReturn[]; complete: boolean }> {
    this.requireLoggedIn('listReturns');
    if (this.returnsRefused || this.ordersRefused) throw new SourceUnavailableError('shopee refused or asked for verification earlier');
    const { returns, complete, refused, everywhere } = await readReturns(opts, { fetch: (req) => this.fetchInTime(req), sleep: this.sleep, log: this.log });
    this.returnsRefused = refused;
    if (everywhere) this.incomeRefused = true;
    return { returns, complete };
  }

  async getShopToday(): Promise<ShopToday> {
    const shopId = this.requireLoggedIn('getShopToday');
    const fetch = (req: PageRequest) => this.fetch(req);
    const open = await shopeeOpenOrders(fetch, shopId);
    if (this.metricsRefused) return open;
    try {
      return { ...open, ...(await shopeeKeyMetrics(fetch)) };
    } catch (e) {
      this.metricsRefused = e instanceof MetricsRefusedError;
      this.log('shopee key metrics not read', { error: String(e), askingAgain: !this.metricsRefused });
      return open;
    }
  }

  async getOrder(platformOrderId: string): Promise<Order> {
    if (this.reads) return this.reads.getOrder(platformOrderId);
    throw new NotImplementedError('shopee.getOrder');
  }

  async listProducts(opts: { query?: string; limit?: number }): Promise<Product[]> {
    this.requireLoggedIn('listProducts');
    const all = await listShopeeProducts((req) => this.fetch(req), { limit: opts.limit ?? 500 });
    const q = opts.query?.trim().toLocaleLowerCase('vi');
    return q ? all.filter((p) => p.name.toLocaleLowerCase('vi').includes(q)) : all;
  }

  private worker() {
    if (!this.ctx) throw new Error('shopee connector is not attached');
    return this.ctx.worker;
  }

  private emit(e: ConnectorEvent): void {
    this.ctx?.emit(e);
  }

  private fetch(req: PageRequest): Promise<PageResponse> {
    return pageFetch(this.worker(), req);
  }

  private async fetchInTime(req: PageRequest): Promise<PageResponse> {
    return (await within(this.fetch(req), 30_000)) ?? { status: 0, redirected: false, error: 'network', finalUrl: '', json: null };
  }

  private loggedInShopId(): string | null {
    if (!this.ctx || this.lastState !== 'ok' || !this.platformShopId || !SELLER_CENTER.test(this.worker().url())) return null;
    return this.platformShopId;
  }

  /** A usable chat API answer, or null (logged once per kind of problem): pushes still work without it. */
  private async chat(req: ChatRequest, tries: number): Promise<ChatResponse | null> {
    for (let i = 1; ; i++) {
      const r = (await chatFetch(this.worker(), req).catch(() => undefined)) ?? { status: 0, json: null, error: 'network' as const };
      if (r.error === 'no_chat_session' && i < tries) {
        await this.sleep(CHAT_SESSION_WAIT_MS);
        continue;
      }
      if (!r.error && r.status === 200) return r;
      const problem = r.error ?? `status ${r.status}`;
      if (!this.reportedChatProblems.has(problem)) {
        this.reportedChatProblems.add(problem);
        this.log('shopee chat history unavailable', { problem });
      }
      return null;
    }
  }

  private mismatch(error: string): void {
    if (this.reportedErrors.has(error)) return;
    this.reportedErrors.add(error);
    this.emit({ type: 'connector.error', error, problem: 'changed' });
  }

  private mergeMessages(conversationId: string, fetched: Message[]): void {
    const byId = new Map((this.seenMessages.get(conversationId) ?? []).map((m) => [m.platformMessageId, m]));
    for (const m of fetched) if (!byId.has(m.platformMessageId)) byId.set(m.platformMessageId, m);
    const merged = [...byId.values()].sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.platformMessageId.localeCompare(b.platformMessageId));
    this.seenMessages.set(conversationId, merged.slice(-KEEP_MESSAGES));
  }

  private requireSellerCenter(op: string): void {
    if (!SELLER_CENTER.test(this.worker().url())) throw new NotLoggedInError(`shopee.${op}`);
  }

  /** Reading parts wait for a session check that proved the login; returns Shopee's shop id. */
  private requireLoggedIn(op: string): string {
    this.requireSellerCenter(op);
    if (this.lastState !== 'ok' || !this.platformShopId) throw new NotLoggedInError(`shopee.${op}`);
    return this.platformShopId;
  }

  private async load(): Promise<void> {
    // A logged-out session redirects to the login site, which aborts the original navigation.
    await this.worker()
      .loadURL(HOME)
      .catch(() => undefined);
  }

  /** Every new document: reinstall the tap and give the chat SDK time to create its worker. */
  private async onPage(): Promise<void> {
    this.pageSince = this.now();
    this.joinTried = false;
    this.reportedNoWorker = false;
    if (!SELLER_CENTER.test(this.worker().url())) return;
    await this.worker()
      .executeJavaScript(INSTALL_SCRIPT)
      .catch(() => undefined);
  }

  private async drain(): Promise<void> {
    if (!this.ctx || !SELLER_CENTER.test(this.worker().url())) return;
    const d = await this.worker()
      .executeJavaScript<TapDrain | null>(DRAIN_SCRIPT)
      .catch(() => null);
    if (!d || !this.ctx) return; // detached while the page answered
    if (d.seen) this.lastWorker = d.seen;
    if (d.dropped) this.log('shopee tap dropped frames', { dropped: d.dropped });
    for (const frame of d.frames) this.handle(frame);
    this.checkTap(d);
  }

  /** A pushed copy of our own message confirms a pending send: same chat, exactly the same text. */
  private matchOwn(m: Message): void {
    for (const w of this.ownWaiters) {
      if (w.conversationId === m.platformConversationId && w.text === m.text) {
        this.ownWaiters.delete(w);
        w.resolve(m.platformMessageId);
        return;
      }
    }
  }

  private handle(frame: unknown): void {
    const r = decodePush(frame);
    if (r.kind === 'mismatch') return this.mismatch(r.error);
    if (r.kind !== 'message') return;
    if (r.message.sender === 'seller_human') this.matchOwn(r.message);
    const id = r.conversation.platformConversationId;
    const queued = this.classifying.get(id);
    if (queued) return void queued.push(r);
    if (this.seenConversations.has(id)) return this.deliver(r);
    // A chat we haven't seen: pushes carry no roles, so read the list once to learn whether it's a
    // buyer (docs/platforms/shopee.md → Q13) before anyone wakes for it. Delivered either way.
    this.classifying.set(id, [r]);
    void this.readListOnce().finally(() => {
      const q = this.classifying.get(id) ?? [];
      this.classifying.delete(id);
      for (const x of q) this.deliver(x);
    });
  }

  private readListOnce(): Promise<void> {
    this.listRead ??= this.listConversations()
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => (this.listRead = null));
    return this.listRead;
  }

  private deliver(r: Extract<ReturnType<typeof decodePush>, { kind: 'message' }>): void {
    const known = this.seenConversations.get(r.conversation.platformConversationId)?.counterpart;
    const conversation = known && !r.conversation.counterpart ? { ...r.conversation, counterpart: known } : r.conversation;
    this.remember(conversation, r.message);
    this.emit({ type: 'conversation.updated', conversation });
    this.emit({ type: r.message.sender === 'seller_human' ? 'message.sent' : 'message.received', message: r.message });
  }

  private remember(c: Conversation, m: Message): void {
    this.seenConversations.set(c.platformConversationId, c);
    const list = this.seenMessages.get(c.platformConversationId) ?? [];
    if (!list.some((x) => x.platformMessageId === m.platformMessageId)) list.push(m);
    this.seenMessages.set(c.platformConversationId, list.slice(-KEEP_MESSAGES));
  }

  private checkTap(d: TapDrain): void {
    if (d.seen && this.chatLost) {
      this.chatLost = false;
      if (this.lastState === 'ok') this.emit({ type: 'session.changed', state: 'ok' });
    }
    if (d.seen || (d.own && d.own.connections !== 1)) return;
    const age = this.now() - this.pageSince;
    if (!this.joinTried && age >= JOIN_AFTER_MS) {
      this.joinTried = true;
      void this.worker()
        .executeJavaScript(joinScript(this.lastWorker ?? DEFAULT_WORKER))
        .catch(() => undefined);
    } else if (!this.reportedNoWorker && age >= GIVE_UP_AFTER_MS) {
      this.reportedNoWorker = true;
      this.chatLost = true;
      this.emit({ type: 'connector.error', error: 'shopee: không đọc được tin (không thấy kênh chat của Seller Center)', problem: 'messages' });
    }
  }

  private async checkSession(): Promise<void> {
    if (!this.ctx) return;
    if (this.lastState !== null && this.lastState !== 'ok') await this.load(); // the owner may have logged in since
    const check = () => this.probe().catch(() => ({ state: 'unknown' as SessionState, res: undefined }));
    let { state, res } = await check();
    // Unclear twice in a row: the page itself may never have loaded (started offline), so load it again.
    if (state === 'unknown' && this.unclear && this.ctx) {
      await this.load();
      ({ state, res } = await check());
    }
    this.unclear = state === 'unknown';
    if (state === 'ok' && res) this.platformShopId = identityOf(res).platformShopId;
    // 'unknown' (a network blip, a server error) never raises a login alert; its shape is logged, never values.
    if (state === 'unknown') {
      if (res) this.log('shopee session unclear', { status: res.status, redirect: Boolean(res.redirect), code: (res.json as { code?: unknown } | null)?.code ?? null });
      return;
    }
    if (state === 'ok' && this.chatLost) await this.load();
    if (state === this.lastState && !(state === 'ok' && this.ctx?.syncFailed?.())) return;
    if (state === 'ok' && this.lastState !== 'ok') this.ordersRefused = this.incomeRefused = this.returnsRefused = false; // the owner logged in, so any verification is done
    this.lastState = state;
    this.emit({ type: 'session.changed', state });
  }
}
