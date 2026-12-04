import type { Conversation, Message, Order, PlatformConnector, Product, SendResult, SessionState, ShopContext } from '../types';
import fakeSellerCenterHtml from './fake-seller-center.html?raw';

const fakeSellerCenterUrl = `data:text/html;charset=utf-8,${encodeURIComponent(fakeSellerCenterHtml)}`;

/**
 * In-memory platform used for development, demos and tests. No network, no logins.
 * Spec §6.2 "Fake connector".
 */
export class FakeConnector implements PlatformConnector {
  readonly platform = 'fake' as const;
  readonly urls = { login: fakeSellerCenterUrl, home: fakeSellerCenterUrl, chat: fakeSellerCenterUrl };

  private ctx: ShopContext | null = null;
  private seq = 0;
  private readonly conversations = new Map<string, Conversation>();
  private readonly messages = new Map<string, Message[]>();
  private readonly products: Product[] = [
    { platformProductId: 'p1', name: 'ÁO THUN BASIC', variants: [{ name: 'M', price: 129000, stock: 12 }, { name: 'L', price: 129000, stock: 0 }] },
    { platformProductId: 'p2', name: 'QUẦN JEAN ỐNG SUÔNG', variants: [{ name: '29', price: 289000, stock: 5 }] },
    { platformProductId: 'p3', name: 'NÓN LƯỠI TRAI', variants: [{ name: 'Đen', price: 79000, stock: 30 }] },
  ];
  private readonly orders: Order[] = [];

  constructor() {
    this.seedConversation('buyer_1', 'Khách Hà', 'Shop ơi áo thun còn size M không ạ?');
    this.seedConversation('buyer_2', 'Khách Minh', 'Cảm ơn shop nhé');
  }

  async attach(ctx: ShopContext): Promise<void> {
    this.ctx = ctx;
  }

  async detach(): Promise<void> {
    this.ctx = null;
  }

  async getSessionState(): Promise<SessionState> {
    return 'ok';
  }

  async getShopIdentity() {
    return { platformShopId: 'fake-shop', name: 'Shop thử nghiệm' };
  }

  async listConversations(opts: { since?: Date; limit?: number }): Promise<Conversation[]> {
    const all = [...this.conversations.values()]
      .filter((c) => !opts.since || new Date(c.lastMessageAt) >= opts.since)
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    return opts.limit ? all.slice(0, opts.limit) : all;
  }

  async getMessages(conversationId: string, opts?: { before?: string; limit?: number }): Promise<Message[]> {
    let list = this.messages.get(conversationId) ?? [];
    if (opts?.before) list = list.filter((m) => m.sentAt < opts.before!);
    return opts?.limit ? list.slice(-opts.limit) : [...list];
  }

  async sendText(conversationId: string, text: string): Promise<SendResult> {
    const conv = this.conversations.get(conversationId);
    if (!conv) return { ok: false, error: `unknown conversation ${conversationId}` };
    const msg = this.push(conversationId, 'seller_human', text);
    this.ctx?.emit({ type: 'message.sent', message: msg });
    return { ok: true, platformMessageId: msg.platformMessageId };
  }

  async listOrders(opts: { status?: Order['status']; limit?: number }): Promise<Order[]> {
    const list = this.orders.filter((o) => !opts.status || o.status === opts.status);
    return opts.limit ? list.slice(0, opts.limit) : list;
  }

  async getOrder(platformOrderId: string): Promise<Order> {
    const o = this.orders.find((x) => x.platformOrderId === platformOrderId);
    if (!o) throw new Error(`order ${platformOrderId} not found`);
    return o;
  }

  async listProducts(opts: { query?: string; limit?: number }): Promise<Product[]> {
    const q = opts.query?.toLowerCase();
    const list = this.products.filter((p) => !q || p.name.toLowerCase().includes(q));
    return opts.limit ? list.slice(0, opts.limit) : list;
  }

  /** Test/demo helper: a buyer writes to the shop (new conversation unless one is given). */
  async simulateBuyerMessage(text: string, conversationId?: string): Promise<void> {
    const id = conversationId ?? this.seedConversation(`buyer_${++this.seq + 100}`, `Khách ${this.seq}`, null);
    const msg = this.push(id, 'buyer', text);
    this.ctx?.emit({ type: 'message.received', message: msg });
  }

  private seedConversation(buyerId: string, buyerName: string, firstMessage: string | null): string {
    const id = `conv-${buyerId}`;
    this.conversations.set(id, {
      platformConversationId: id,
      buyerId,
      buyerName,
      lastMessageAt: new Date().toISOString(),
      lastMessageFrom: 'buyer',
      unreadCount: 0,
    });
    this.messages.set(id, []);
    if (firstMessage) this.push(id, 'buyer', firstMessage);
    return id;
  }

  private push(conversationId: string, sender: Message['sender'], text: string): Message {
    const msg: Message = {
      platformMessageId: `m-${++this.seq}`,
      platformConversationId: conversationId,
      sender,
      kind: 'text',
      text,
      sentAt: new Date().toISOString(),
    };
    this.messages.get(conversationId)!.push(msg);
    const conv = this.conversations.get(conversationId)!;
    conv.lastMessageAt = msg.sentAt;
    conv.lastMessageFrom = sender;
    if (sender === 'buyer') conv.unreadCount += 1;
    return msg;
  }
}
