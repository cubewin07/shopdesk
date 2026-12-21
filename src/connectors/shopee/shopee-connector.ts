import { NotImplementedError, NotLoggedInError } from '../registry';
import type { Conversation, ConnectorEvent, Message, Order, PlatformConnector, Product, SendResult, SessionState, ShopContext } from '../types';
import { decodePush } from './map';
import { listShopeeOrders } from './orders';
import { pageFetch, type PageRequest, type PageResponse } from './page-api';
import { listShopeeProducts } from './products';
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

export interface ShopeeConnectorOptions {
  every?: (fn: () => void, ms: number) => () => void;
  now?: () => number;
  log?: (msg: string, details?: Record<string, unknown>) => void;
}

const defaultEvery = (fn: () => void, ms: number) => {
  const t = setInterval(fn, ms);
  return () => clearInterval(t);
};

/**
 * Reads Kimcook-style Shopee shops from their own logged-in session, in the shop's hidden worker view.
 * No DevTools, no preload, no synthetic input (docs/platforms/shopee.md → Bot detection). Phase 9: reading only.
 */
export class ShopeeConnector implements PlatformConnector {
  readonly platform = 'shopee' as const;
  readonly urls = { login: HOME, home: HOME, chat: HOME };

  private ctx: ShopContext | null = null;
  private stops: (() => void)[] = [];
  private lastState: SessionState | null = null;
  private platformShopId: string | null = null;
  private lastWorker: { url: string; name: string } | null = null;
  private pageSince = 0;
  private joinTried = false;
  private reportedNoWorker = false;
  private reportedErrors = new Set<string>();
  private loggedOrderShape = false;
  /** What arrived since connecting; history calls are not known yet (Q4). */
  private readonly seenConversations = new Map<string, Conversation>();
  private readonly seenMessages = new Map<string, Message[]>();
  private readonly every: NonNullable<ShopeeConnectorOptions['every']>;
  private readonly now: () => number;
  private readonly log: NonNullable<ShopeeConnectorOptions['log']>;

  constructor(opts: ShopeeConnectorOptions = {}) {
    this.every = opts.every ?? defaultEvery;
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? (() => {});
  }

  async attach(ctx: ShopContext): Promise<void> {
    this.ctx = ctx;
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

  /** History calls are not known yet (Q4): only what arrived since connecting. */
  async listConversations(opts: { limit?: number } = {}): Promise<Conversation[]> {
    const all = [...this.seenConversations.values()].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    return opts.limit ? all.slice(0, opts.limit) : all;
  }

  async getMessages(conversationId: string, opts: { limit?: number } = {}): Promise<Message[]> {
    const list = this.seenMessages.get(conversationId) ?? [];
    return opts.limit ? list.slice(-opts.limit) : [...list];
  }

  async sendText(): Promise<SendResult> {
    return { ok: false, error: 'not_supported_yet' };
  }

  async listOrders(): Promise<Order[]> {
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

  async getOrder(): Promise<Order> {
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
    if (!d) return;
    if (d.seen) this.lastWorker = d.seen;
    if (d.dropped) this.log('shopee tap dropped frames', { dropped: d.dropped });
    for (const frame of d.frames) this.handle(frame);
    this.checkTap(d);
  }

  private handle(frame: unknown): void {
    const r = decodePush(frame);
    if (r.kind === 'message') {
      this.remember(r.conversation, r.message);
      this.emit({ type: 'conversation.updated', conversation: r.conversation });
      this.emit({ type: r.message.sender === 'seller_human' ? 'message.sent' : 'message.received', message: r.message });
    } else if (r.kind === 'mismatch' && !this.reportedErrors.has(r.error)) {
      this.reportedErrors.add(r.error);
      this.emit({ type: 'connector.error', error: r.error });
    }
  }

  private remember(c: Conversation, m: Message): void {
    this.seenConversations.set(c.platformConversationId, c);
    const list = this.seenMessages.get(c.platformConversationId) ?? [];
    if (!list.some((x) => x.platformMessageId === m.platformMessageId)) list.push(m);
    this.seenMessages.set(c.platformConversationId, list.slice(-50));
  }

  private checkTap(d: TapDrain): void {
    if (d.seen || (d.own && d.own.connections !== 1)) return;
    const age = this.now() - this.pageSince;
    if (!this.joinTried && age >= JOIN_AFTER_MS) {
      this.joinTried = true;
      void this.worker()
        .executeJavaScript(joinScript(this.lastWorker ?? DEFAULT_WORKER))
        .catch(() => undefined);
    } else if (!this.reportedNoWorker && age >= GIVE_UP_AFTER_MS) {
      this.reportedNoWorker = true;
      this.emit({ type: 'connector.error', error: 'shopee: không đọc được tin (không thấy kênh chat của Seller Center)' });
    }
  }

  private async checkSession(): Promise<void> {
    if (!this.ctx) return;
    if (this.lastState !== null && this.lastState !== 'ok') await this.load(); // the owner may have logged in since
    const { state, res } = await this.probe().catch(() => ({ state: 'unknown' as SessionState, res: undefined }));
    if (state === 'ok' && res) this.platformShopId = identityOf(res).platformShopId;
    // 'unknown' (a network blip, a server error) never raises a login alert; its shape is logged, never values.
    if (state === 'unknown') {
      if (res) this.log('shopee session unclear', { status: res.status, redirect: Boolean(res.redirect), code: (res.json as { code?: unknown } | null)?.code ?? null });
      return;
    }
    if (state === this.lastState) return;
    this.lastState = state;
    this.emit({ type: 'session.changed', state });
  }
}
