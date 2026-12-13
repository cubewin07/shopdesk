import { NotImplementedError } from '../registry';
import type { Conversation, ConnectorEvent, Message, PlatformConnector, SendResult, SessionState, ShopContext } from '../types';
import type { ShopManagerClient } from './client';
import { toConversation, toMessage } from './map';
import { SmMessageListSchema, SmReplyResultSchema, SmSearchResultSchema, type SmSearchRow } from './schema';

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
  every?: (fn: () => void, ms: number) => () => void;
}

const PAGE = 20;
const MAX_SEARCH_PAGES = 10;
const DEFAULT_POLL_MS = 90_000;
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
  private baselined = false;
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
    this.stops.push(every(() => void this.refresh().catch((e: unknown) => this.emit({ type: 'connector.error', error: `poll: ${String(e)}` })), this.o.pollMs ?? DEFAULT_POLL_MS));
    return Promise.resolve();
  }

  detach(): Promise<void> {
    for (const s of this.stops) s();
    this.stops = [];
    this.ctx = null;
    return Promise.resolve();
  }

  async getSessionState(): Promise<SessionState> {
    return (await this.client.health()) ? 'ok' : 'logged_out';
  }

  getShopIdentity(): Promise<{ platformShopId: string; name: string }> {
    return Promise.resolve({ platformShopId: this.shop.sellerId ?? this.shop.smShopId, name: '' });
  }

  async listConversations(opts: { limit?: number } = {}): Promise<Conversation[]> {
    const rows = await this.search('unReply', 0);
    return rows.slice(0, opts.limit ?? PAGE).map(toConversation);
  }

  /** Newest messages, oldest first. Everything returned here counts as seen. */
  async getMessages(conversationId: string, opts: { limit?: number } = {}): Promise<Message[]> {
    const out = await this.readThread(conversationId, opts.limit ?? PAGE);
    for (const m of out) this.seen.add(m.platformMessageId);
    this.known.add(conversationId);
    return out;
  }

  /** One poll pass. The first pass only records what is already there (no replies to old chats). */
  async refresh(): Promise<void> {
    const rows = await this.search('unReply', 0);
    const first = !this.baselined;
    this.baselined = true;
    for (const r of rows) {
      if (this.lastSeenTime.get(r.localId) === r.timeLasted) continue;
      this.lastSeenTime.set(r.localId, r.timeLasted);
      if (first) await this.getMessages(r.localId);
      else await this.emitNew(r.localId);
    }
  }

  /** Sapo saw a buyer message in this platform conversation: read it from ShopManager. */
  async detect(platformConversationId: string): Promise<boolean> {
    const localId = await this.findByPlatformConversationId(platformConversationId);
    if (!localId) return false;
    await this.emitNew(localId);
    return true;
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

  async sendText(conversationId: string, text: string): Promise<SendResult> {
    if (this.o.dryRun) {
      this.o.onDryRun?.({ conversationId, chars: text.length });
      return { ok: false, error: 'dry_run' };
    }
    const row = this.rows.get(conversationId);
    if (!row) return { ok: false, error: 'unknown_conversation' };
    try {
      if (this.platform === 'shopee') await this.client.call('sm_shopee_chat_reply', { shopId: this.shop.smShopId, conversationId: row.conversationId, text }, SmReplyResultSchema);
      else await this.client.call('sm_tiktok_chat_reply', { id: row.localId, shopId: this.shop.smShopId, text }, SmReplyResultSchema);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    await this.emitNew(conversationId).catch(() => {}); // pick up the real echo; the poll catches it otherwise
    return { ok: true, platformMessageId: `sm-send:${Date.now()}` };
  }

  listOrders(_opts: { since?: Date; limit?: number }): Promise<never> {
    return Promise.reject(new NotImplementedError('shopmanager.listOrders'));
  }

  getOrder(_platformOrderId: string): Promise<never> {
    return Promise.reject(new NotImplementedError('shopmanager.getOrder'));
  }

  listProducts(_opts: { query?: string; limit?: number }): Promise<never> {
    return Promise.reject(new NotImplementedError('shopmanager.listProducts'));
  }

  /**
   * Emits messages not seen before. For a conversation ShopDesk has never read, only the buyer
   * messages after the shop's last reply count as new; older history is recorded silently.
   */
  private async emitNew(localId: string): Promise<void> {
    const firstContact = !this.known.has(localId);
    const msgs = await this.readThread(localId, PAGE);
    this.known.add(localId);
    const row = this.rows.get(localId);
    if (row) this.emit({ type: 'conversation.updated', conversation: { ...toConversation(row), lastMessageFrom: msgs.at(-1)?.sender ?? 'buyer' } });
    const lastShop = msgs.map((m) => m.sender).lastIndexOf('seller_human');
    msgs.forEach((m, i) => {
      if (this.seen.has(m.platformMessageId)) return;
      this.seen.add(m.platformMessageId);
      if (firstContact && i <= lastShop) return;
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
