import type { ShopProblem } from '../../core/domain';
import { problemFrom } from '../problem';
import { NotImplementedError } from '../registry';
import type { Conversation, ConnectorEvent, Message, Order, OrderItem, PlatformConnector, Product, Review, SendResult, SessionState, ShopContext } from '../types';
import { ShopManagerError, type ShopManagerClient } from './client';
import { tiktokItems, toConversation, toMessage, toOrder, toProduct, toReview } from './map';
import { available } from './reads';
import { SmMessageListSchema, SmOrderSearchSchema, SmProductSearchSchema, SmReplyResultSchema, SmReviewListSchema, SmSearchResultSchema, SmSellersSchema, SmTiktokOrderSchema, type SmSearchRow } from './schema';

/** Failures that say nothing about whether ShopManager sent the reply. */
const UNCERTAIN = new Set<ShopManagerError['code']>(['unreachable', 'bad_response', 'http_error']);
const squash = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim();

export interface SmShopRef {
  platform: 'shopee' | 'tiktok';
  /** ShopManager's local shop UUID. */
  smShopId: string;
  /** The platform's shop id (Shopee sellerId); null when ShopManager hides it (TikTok). */
  sellerId: string | null;
}

export interface ShopManagerConnectorOptions {
  /** Approved sends are reported, never handed to ShopManager. */
  dryRun: boolean;
  onDryRun?: (c: { conversationId: string; chars: number }) => void;
  pollMs?: number;
  /** Also read chats the shop already answered. Off: only chats waiting for a reply, all that answering needs. */
  allChats?: boolean;
  every?: (fn: () => void, ms: number) => () => void;
  sleep?: (ms: number) => Promise<void>;
}

const PAGE = 20;
const MAX_SEARCH_PAGES = 10;
const DEFAULT_POLL_MS = 90_000;
const HEALTH_MS = 60_000;
const RETRY_CHECKS = 5;
/** The health check's own error: Shop Manager stayed silent, not just one call. */
export const SHOP_MANAGER_SILENT = 'health: ShopManager does not answer';
/** Sapo and ShopManager may stamp the same message a little apart. */
const CLOCK_SLACK_MS = 60_000;
const MAX_ROWS = 100;
/** TikTok's compact order rows name one product and no size. This many orders are asked about one by one per read. */
const SIZES_PER_READ = 60;
/** ShopManager shows at most 20 product rows per call, whatever the limit. */
const PRODUCT_PAGE = 20;
/** Ratings are read live from Seller Center: at most this many pages at once, with a breath in between. */
const REVIEW_PAGE = 50;
const MAX_REVIEW_PAGES = 20;
const REVIEW_GAP_MS = 700;
const SM_URL = 'about:blank';

const defaultEvery = (fn: () => void, ms: number) => {
  const t = setInterval(fn, ms);
  return () => clearInterval(t);
};

/**
 * One ShopManager (AutoShopee) shop as a ShopDesk connector: ShopManager is the only source for its
 * chats, and the only way replies leave (docs/2026-12-13-chat-autopilot-discovery.md). New buyer
 * messages are found by polling (backup) or by `detect` when Sapo saw them first.
 */
export class ShopManagerConnector implements PlatformConnector {
  readonly platform: 'shopee' | 'tiktok';
  readonly urls = { login: SM_URL, home: SM_URL, chat: SM_URL };
  private ctx: ShopContext | null = null;
  private readonly rows = new Map<string, SmSearchRow>();
  private readonly byPlatformId = new Map<string, string>();
  private readonly lastSeenTime = new Map<string, string>();
  private readonly seen = new Set<string>();
  private readonly known = new Set<string>();
  /** TikTok orders whose products were read one by one. */
  private readonly sizes = new Map<string, OrderItem[]>();
  private baselined = false;
  private healthy = true;
  private pollFailed = false;
  private failedChecks = 0;
  /** What the last poll that failed said; the health check only knows that something is wrong. */
  private why: ShopProblem = 'shopmanager_closed';
  private stops: (() => void)[] = [];

  constructor(
    private readonly client: Pick<ShopManagerClient, 'call' | 'health'>,
    private readonly shop: SmShopRef,
    private readonly o: ShopManagerConnectorOptions,
  ) {
    this.platform = shop.platform;
  }

  attach(ctx: ShopContext): Promise<void> {
    this.ctx = ctx;
    const every = this.o.every ?? defaultEvery;
    this.stops.push(every(() => void this.poll(), this.o.pollMs ?? DEFAULT_POLL_MS));
    this.stops.push(every(() => void this.checkHealth(), HEALTH_MS));
    return Promise.resolve();
  }

  detach(): Promise<void> {
    for (const s of this.stops) s();
    this.stops = [];
    this.ctx = null;
    return Promise.resolve();
  }

  async getSessionState(): Promise<SessionState> {
    return (await this.client.health()) ? 'ok' : 'unknown';
  }

  getShopIdentity(): Promise<{ platformShopId: string; name: string }> {
    return Promise.resolve({ platformShopId: this.shop.sellerId ?? this.shop.smShopId, name: '' });
  }

  async listConversations(opts: { limit?: number } = {}): Promise<Conversation[]> {
    const limit = opts.limit ?? PAGE;
    const rows = new Map((await this.search('unReply', 0)).map((r) => [r.localId, r]));
    if (!this.o.allChats) return [...rows.values()].slice(0, limit).map(toConversation);
    for (let page = 0; page < MAX_SEARCH_PAGES && rows.size < limit; page++) {
      const found = await this.searchPage('time', page * PAGE);
      for (const r of found.rows) rows.set(r.localId, r);
      if (found.raw < PAGE) break;
    }
    // The caller reads these threads now, so the next poll looks only for what changes from here on.
    for (const r of rows.values()) this.lastSeenTime.set(r.localId, r.timeLasted);
    this.baselined = true;
    return [...rows.values()].slice(0, limit).map(toConversation);
  }

  /** Newest messages, oldest first. Everything returned here counts as seen. */
  async getMessages(conversationId: string, opts: { limit?: number } = {}): Promise<Message[]> {
    const out = await this.readThread(conversationId, opts.limit ?? PAGE);
    for (const m of out) this.seen.add(m.platformMessageId);
    this.known.add(conversationId);
    return out;
  }

  private async poll(): Promise<void> {
    try {
      await this.refresh();
    } catch (e) {
      this.pollFailed = true;
      this.why = problemFrom(e, 'messages');
      return this.emit({ type: 'connector.error', error: `poll: ${String(e)}`, problem: this.why });
    }
    // The error marked the shop as broken: say that it isn't any more.
    if (this.pollFailed && this.healthy) this.emit({ type: 'session.changed', state: 'ok' });
    this.pollFailed = false;
    this.why = 'shopmanager_closed';
  }

  /** One poll pass. The first pass only records what is already there (no replies to old chats). */
  async refresh(): Promise<void> {
    const rows = await this.search('unReply', 0);
    // The newest chats of all: a reply made on another device takes a chat off the waiting list.
    if (this.o.allChats) {
      const listed = new Set(rows.map((r) => r.localId));
      rows.push(...(await this.search('time', 0)).filter((r) => !listed.has(r.localId)));
    }
    const first = !this.baselined;
    this.baselined = true;
    for (const r of rows) {
      if (this.lastSeenTime.get(r.localId) === r.timeLasted) continue;
      this.lastSeenTime.set(r.localId, r.timeLasted);
      if (first) await this.getMessages(r.localId);
      else await this.emitNew(r.localId);
    }
  }

  /**
   * Sapo saw a buyer message in this platform conversation: read it from ShopManager. With `since`
   * (TikTok), false when ShopManager has the chat but nothing as new as that message: it stops
   * updating open TikTok chats, so finding the row alone doesn't mean the buyer was read.
   */
  async detect(platformConversationId: string, since?: string): Promise<boolean> {
    let localId = await this.findByPlatformConversationId(platformConversationId);
    if (!localId) {
      // A brand-new chat is not in ShopManager's list until it fetches unread chats from the platform.
      await this.client.call('sm_chat_unread_list', { shopIds: [this.shop.smShopId] }, SmReplyResultSchema);
      localId = await this.findByPlatformConversationId(platformConversationId);
      if (!localId) return false;
    }
    if (this.platform === 'shopee' && (await this.readThread(localId, 1)).length === 0) {
      // The conversation row exists but its messages were never synced: have ShopManager fetch unread threads.
      await this.client.call('sm_chat_unread_list', { shopIds: [this.shop.smShopId] }, SmReplyResultSchema);
      if ((await this.readThread(localId, 1)).length === 0) return false;
    }
    await this.emitNew(localId);
    if (this.platform !== 'tiktok' || !since) return true;
    const newest = Math.max(...(await this.readThread(localId, PAGE)).map((m) => Date.parse(m.sentAt)));
    return newest >= Date.parse(since) - CLOCK_SLACK_MS;
  }

  /** A conversation's row by local id, searching ShopManager when it is not loaded yet (after a restart). */
  private async findRow(localId: string): Promise<SmSearchRow | undefined> {
    for (let page = 0; page < MAX_SEARCH_PAGES; page++) {
      const { rows, raw } = await this.searchPage('time', page * PAGE);
      const hit = rows.find((r) => r.localId === localId);
      if (hit) return hit;
      if (raw < PAGE) break;
    }
    return undefined;
  }

  async findByPlatformConversationId(cid: string): Promise<string | null> {
    const cached = this.byPlatformId.get(cid);
    if (cached) return cached;
    for (let page = 0; page < MAX_SEARCH_PAGES; page++) {
      const { rows, raw } = await this.searchPage('time', page * PAGE);
      const hit = rows.find((r) => r.conversationId === cid);
      if (hit) return hit.localId;
      if (raw < PAGE) break;
    }
    return null;
  }

  /**
   * fresh (default true): refuse a stale reply (the shop answered last, or the buyer wrote since).
   * fresh: false is for text the owner typed himself (Telegram), which he means to send regardless.
   */
  async sendText(conversationId: string, text: string, opts: { fresh?: boolean } = {}): Promise<SendResult> {
    const row = this.rows.get(conversationId) ?? (await this.findRow(conversationId));
    if (row && opts.fresh !== false) {
      // ShopDesk's inbox can lag ShopManager by a poll interval: re-check here, right before sending.
      const stale = await this.staleness(conversationId);
      if (stale) return { ok: false, error: stale };
    }
    if (this.o.dryRun) {
      this.o.onDryRun?.({ conversationId, chars: text.length });
      return { ok: false, error: 'dry_run' };
    }
    if (!row) return { ok: false, error: 'unknown_conversation' };
    const seenBefore = new Set(this.seen);
    try {
      if (this.platform === 'shopee') await this.client.call('sm_shopee_chat_reply', { shopId: this.shop.smShopId, conversationId: row.conversationId, text }, SmReplyResultSchema);
      else await this.client.call('sm_tiktok_chat_reply', { id: row.localId, shopId: this.shop.smShopId, text }, SmReplyResultSchema);
    } catch (e) {
      if (e instanceof ShopManagerError && UNCERTAIN.has(e.code)) return this.confirm(conversationId, text, seenBefore);
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    await this.emitNew(conversationId).catch(() => {}); // pick up the real echo; the poll catches it otherwise
    return { ok: true, platformMessageId: `sm-send:${Date.now()}` };
  }

  /**
   * The reply call failed in a way that says nothing about delivery (timeout, unreadable answer).
   * Retrying could reach the buyer twice, so look instead: our text as the shop's newest message,
   * new since the send, means it went out. Anything else is `unconfirmed`, which is never retried.
   */
  private async confirm(conversationId: string, text: string, seenBefore: Set<string>): Promise<SendResult> {
    try {
      const msgs = await this.readThread(conversationId, PAGE);
      await this.emitNew(conversationId, msgs);
      const lastShop = msgs.filter((m) => m.sender === 'seller_human' || m.sender === 'seller_ai').at(-1);
      if (lastShop && !seenBefore.has(lastShop.platformMessageId) && squash(lastShop.text) === squash(text)) {
        return { ok: true, platformMessageId: lastShop.platformMessageId };
      }
    } catch {
      // ShopManager still can't be read: delivery stays unknown.
    }
    return { ok: false, error: 'unconfirmed' };
  }

  /**
   * Sends a Shopee product card after a reply. Only a product of this shop's own catalogue; no
   * freshness check (the shop's own reply was just sent). TikTok has no card tool in ShopManager.
   */
  async sendProductCard(conversationId: string, productId: string): Promise<SendResult> {
    if (this.platform !== 'shopee') return { ok: false, error: 'unsupported' };
    if (!/^\d+$/.test(productId)) return { ok: false, error: 'bad_product_id' };
    if (this.o.dryRun) return { ok: false, error: 'dry_run' };
    const row = this.rows.get(conversationId) ?? (await this.findRow(conversationId));
    if (!row) return { ok: false, error: 'unknown_conversation' };
    try {
      const found = await this.client.call('sm_shopee_product_search', { filter: { productId, shopDoc: this.shop.smShopId }, limit: 1 }, SmProductSearchSchema);
      if (!found.items.some((p) => p.productId === productId)) return { ok: false, error: 'product_not_in_shop' };
      await this.client.call('sm_shopee_chat_send_card', { shopId: this.shop.smShopId, conversationId: row.conversationId, type: 'product', productId }, SmReplyResultSchema);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    return { ok: true, platformMessageId: `sm-card:${Date.now()}` };
  }

  /** What ShopManager has stored. While it is logged out of the shop that stops growing: `onPartial` says so. */
  async listOrders(opts: { since?: Date; limit?: number; onTruncated?: () => void; onPartial?: () => void }): Promise<Order[]> {
    return available(async () => {
      const orders = await this.storedOrders(opts);
      if (opts.onPartial && !(await this.connected())) opts.onPartial();
      if (this.platform === 'tiktok') await this.addSizes(orders);
      return orders;
    });
  }

  private async connected(): Promise<boolean> {
    const { sellers } = (await this.client.call('sm_system_context', { sections: ['sellers'] }, SmSellersSchema)).data;
    return sellers.items.find((s) => s.id === this.shop.smShopId)?.connected ?? false;
  }

  /** Newest first, some per read. An order that can't be read keeps what its compact row says. */
  private async addSizes(orders: Order[]): Promise<void> {
    let left = SIZES_PER_READ;
    for (const o of orders) {
      let items = this.sizes.get(o.platformOrderId);
      if (!items && o.status !== 'cancelled' && left > 0) {
        left -= 1;
        try {
          items = tiktokItems(await this.client.call('sm_tiktok_order_get', { orderId: o.platformOrderId }, SmTiktokOrderSchema));
          this.sizes.set(o.platformOrderId, items);
        } catch (e) {
          if (!(e instanceof ShopManagerError)) throw e;
          if (e.code === 'unreachable') left = 0;
        }
      }
      if (items) o.items = items;
    }
  }

  private async storedOrders(opts: { since?: Date; limit?: number; onTruncated?: () => void }): Promise<Order[]> {
    const filter: Record<string, unknown> = { shopDoc: this.shop.smShopId };
    if (opts.since) filter.timeOrder = { $gte: opts.since.toISOString() };
    const want = opts.limit ?? MAX_ROWS;
    const out = new Map<string, Order>();
    let total: number | undefined;
    for (let cursor = ''; ; ) {
      const r = await this.client.call(this.orderTool(), { filter, limit: Math.min(want, MAX_ROWS), cursor }, SmOrderSearchSchema);
      const before = out.size;
      for (const row of r.items) {
        const o = toOrder(this.platform, row);
        out.set(o.platformOrderId, o);
      }
      total = r.total ?? total;
      // No new order means the end, or a list that would repeat itself forever.
      if (!r.nextCursor || r.hasMore === false || out.size === before || out.size >= want) break;
      cursor = r.nextCursor;
    }
    if (out.size > want || (total !== undefined && total > Math.min(out.size, want))) opts.onTruncated?.();
    return [...out.values()].slice(0, want);
  }

  /** Accepts the visible order code or the platform order id. */
  async getOrder(platformOrderId: string): Promise<Order> {
    const r = await this.client.call(this.orderTool(), { keyword: platformOrderId, filter: { shopDoc: this.shop.smShopId }, limit: 1 }, SmOrderSearchSchema);
    const row = r.items[0];
    if (!row) throw new Error(`order ${platformOrderId} not found in ShopManager`);
    return toOrder(this.platform, row);
  }

  /** Shopee from ShopManager's local catalogue; TikTok has no local product search in ShopManager. */
  async listProducts(opts: { query?: string; limit?: number }): Promise<Product[]> {
    if (this.platform !== 'shopee') throw new NotImplementedError('shopmanager.tiktok.listProducts');
    const filter: Record<string, unknown> = { shopDoc: this.shop.smShopId };
    if (opts.query) filter.name = { $like: `%${opts.query}%` };
    // ShopManager shows at most 20 rows a call; page so the host's "complete listing" check holds.
    const want = opts.limit ?? MAX_ROWS;
    const out: Product[] = [];
    for (let skip = 0; out.length < want; skip += PRODUCT_PAGE) {
      const r = await this.client.call('sm_shopee_product_search', { filter, limit: PRODUCT_PAGE, skip }, SmProductSearchSchema);
      out.push(...r.items.map(toProduct));
      if (r.items.length < PRODUCT_PAGE || r.hasMore === false) break;
    }
    return out;
  }

  /** Newest first, back to `since`, or until 20 pages (1,000 ratings). */
  async listReviews(opts: { since: Date; onTruncated?: () => void }): Promise<Review[]> {
    const tool = this.platform === 'shopee' ? 'sm_shopee_review_list' : 'sm_tiktok_review_list';
    const since = opts.since.toISOString();
    const sleep = this.o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
    const out = new Map<string, Review>();
    let cursor: string | undefined;
    for (let page = 1; page <= MAX_REVIEW_PAGES; page++) {
      if (page > 1) await sleep(REVIEW_GAP_MS);
      const r = await this.client.call(tool, { shopId: this.shop.smShopId, page, limit: REVIEW_PAGE, ...(cursor && { cursor }) }, SmReviewListSchema);
      const before = out.size;
      const rows = r.items.map(toReview);
      for (const x of rows) if (x.createdAt >= since) out.set(`${x.platformOrderId}|${x.platformProductId}`, x);
      const p = r.pagination;
      const next = this.platform === 'shopee' ? p?.nextCursor : undefined;
      const last = rows.length === 0 || p?.has_more === false || (this.platform === 'shopee' ? !next : p?.total != null && page * REVIEW_PAGE >= p.total);
      // Nothing new means the rest is older than `since`, or a list that repeats itself.
      if (last || out.size === before || rows.some((x) => x.createdAt < since)) return [...out.values()];
      cursor = next ?? undefined;
    }
    opts.onTruncated?.();
    return [...out.values()];
  }

  private orderTool(): 'sm_shopee_order_search' | 'sm_tiktok_order_search' {
    return this.platform === 'shopee' ? 'sm_shopee_order_search' : 'sm_tiktok_order_search';
  }

  /** Reports a change only: once when ShopManager stops answering, ok once when it is back. The shop is still logged in. */
  private async checkHealth(): Promise<void> {
    const ok = await this.client.health();
    if (ok === this.healthy) {
      // A part that failed while Shop Manager was starting is asked for again, as Shopee does at its session checks.
      const retry = ok && !this.pollFailed && this.ctx?.syncFailed?.() === true;
      this.failedChecks = retry ? this.failedChecks + 1 : 0;
      if (retry && this.failedChecks % RETRY_CHECKS === 0) this.emit({ type: 'session.changed', state: 'ok' });
      return;
    }
    this.healthy = ok;
    if (ok) this.emit({ type: 'session.changed', state: 'ok' });
    else this.emit({ type: 'connector.error', error: SHOP_MANAGER_SILENT, problem: this.why });
  }

  /**
   * Re-reads the thread from ShopManager (emitting what is new) and says why a reply would be stale:
   * someone from the shop answered last, or the buyer wrote something ShopDesk had not read yet.
   */
  private async staleness(localId: string): Promise<'stale_shop_replied' | 'stale_buyer_wrote' | null> {
    const before = new Set(this.seen);
    const msgs = await this.readThread(localId, PAGE);
    await this.emitNew(localId, msgs);
    const last = msgs.filter((m) => m.sender === 'buyer' || m.sender === 'seller_human' || m.sender === 'seller_ai').at(-1);
    if (last && last.sender !== 'buyer') return 'stale_shop_replied';
    if (msgs.some((m) => m.sender === 'buyer' && !before.has(m.platformMessageId))) return 'stale_buyer_wrote';
    return null;
  }

  /**
   * Emits messages not seen before. For a conversation ShopDesk has never read, only the buyer
   * messages after the shop's last reply count as new; older history is recorded silently, except
   * where every chat is shown (`allChats`): there it would leave a chat without messages.
   */
  private async emitNew(localId: string, read?: Message[]): Promise<void> {
    const firstContact = !this.known.has(localId);
    const msgs = read ?? (await this.readThread(localId, PAGE));
    this.known.add(localId);
    const row = this.rows.get(localId);
    if (row) this.emit({ type: 'conversation.updated', conversation: { ...toConversation(row), lastMessageFrom: msgs.at(-1)?.sender ?? 'buyer' } });
    const lastShop = msgs.map((m) => m.sender).lastIndexOf('seller_human');
    msgs.forEach((m, i) => {
      if (this.seen.has(m.platformMessageId)) return;
      this.seen.add(m.platformMessageId);
      if (firstContact && i <= lastShop && !this.o.allChats) return;
      this.emit({ type: m.sender === 'buyer' ? 'message.received' : 'message.sent', message: m });
    });
  }

  private async readThread(localId: string, limit: number): Promise<Message[]> {
    const n = Math.min(Math.max(limit, 1), PAGE);
    if (this.platform === 'tiktok') {
      const r = await this.client.call('sm_tiktok_chat_message_list', { id: localId, limit: n, offset: 0 }, SmMessageListSchema);
      return r.items.map((m) => toMessage(localId, m));
    }
    let r = await this.client.call('sm_shopee_chat_message_list', { id: localId }, SmMessageListSchema);
    const total = r.total ?? r.items.length;
    if (total > r.items.length || total > n) r = await this.client.call('sm_shopee_chat_message_list', { id: localId, offset: Math.max(0, total - n) }, SmMessageListSchema);
    return r.items.slice(-n).map((m) => toMessage(localId, m));
  }

  private async search(sort: 'unReply' | 'time', skip: number): Promise<SmSearchRow[]> {
    return (await this.searchPage(sort, skip)).rows;
  }

  /** One page of this platform's chat search, kept to this shop's rows (ShopManager returns all shops). */
  private async searchPage(sort: 'unReply' | 'time', skip: number): Promise<{ rows: SmSearchRow[]; raw: number }> {
    const tool = this.platform === 'shopee' ? 'sm_shopee_chat_search' : 'sm_tiktok_chat_search';
    const r = await this.client.call(tool, { sort, limit: PAGE, skip }, SmSearchResultSchema);
    const rows = r.items.filter((x) => x.shopRef === this.shop.smShopId);
    for (const x of rows) {
      this.rows.set(x.localId, x);
      this.byPlatformId.set(x.conversationId, x.localId);
    }
    return { rows, raw: r.items.length };
  }

  private emit(e: ConnectorEvent): void {
    this.ctx?.emit(e);
  }
}
