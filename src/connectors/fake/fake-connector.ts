import type { Conversation, Message, Order, OrderStatus, PlatformConnector, Product, SendResult, SessionState, ShopContext } from '../types';
import { FAKE_SELLER_ORIGIN } from './fake-origin';

/**
 * In-memory platform used for development, demos and tests. No network, no logins.
 * Spec §6.2 "Fake connector".
 */
export class FakeConnector implements PlatformConnector {
  readonly platform = 'fake' as const;
  readonly urls = { login: `${FAKE_SELLER_ORIGIN}/`, home: `${FAKE_SELLER_ORIGIN}/`, chat: `${FAKE_SELLER_ORIGIN}/#chat` };

  private ctx: ShopContext | null = null;
  private seq = 0;
  private readonly conversations = new Map<string, Conversation>();
  private readonly messages = new Map<string, Message[]>();
  private readonly products: Product[] = [
    { platformProductId: 'p1', name: 'ÁO THUN BASIC', variants: [{ name: 'M', price: 129000, stock: 12 }, { name: 'L', price: 129000, stock: 0 }] },
    { platformProductId: 'p2', name: 'QUẦN JEAN ỐNG SUÔNG', variants: [{ name: '29', price: 289000, stock: 5 }] },
    { platformProductId: 'p3', name: 'NÓN LƯỠI TRAI', variants: [{ name: 'Đen', price: 79000, stock: 30 }] },
  ];
  private readonly orders: Order[] = [
    fakeOrder('2781', 'buyer_1', 'shipping', 2, [{ name: 'ÁO THUN BASIC', variant: 'M', quantity: 1, price: 129000 }], 'SPX0001'),
    fakeOrder('2779', 'buyer_1', 'completed', 9, [{ name: 'NÓN LƯỠI TRAI', variant: 'Đen', quantity: 2, price: 79000 }]),
    fakeOrder('2790', 'buyer_2', 'return_refund', 4, [{ name: 'QUẦN JEAN ỐNG SUÔNG', variant: '29', quantity: 1, price: 289000 }]),
    fakeOrder('2795', 'buyer_9', 'unpaid', 0.1, [{ name: 'ÁO THUN BASIC', variant: 'M', quantity: 1, price: 129000 }]),
  ];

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

  async listOrders(opts: { since?: Date; status?: OrderStatus; limit?: number }): Promise<Order[]> {
    const list = this.orders
      .filter((o) => (!opts.status || o.status === opts.status) && (!opts.since || new Date(o.updatedAt) >= opts.since))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((o) => ({ ...o, items: o.items.map((i) => ({ ...i })) }));
    return opts.limit ? list.slice(0, opts.limit) : list;
  }

  async getOrder(platformOrderId: string): Promise<Order> {
    const o = this.orders.find((x) => x.platformOrderId === platformOrderId);
    if (!o) throw new Error(`order ${platformOrderId} not found`);
    return { ...o, items: o.items.map((i) => ({ ...i })) };
  }

  async listProducts(opts: { query?: string; limit?: number }): Promise<Product[]> {
    const q = opts.query?.toLowerCase();
    const list = this.products.filter((p) => !q || p.name.toLowerCase().includes(q));
    return opts.limit ? list.slice(0, opts.limit) : list;
  }

  /** Test/demo helper: an order changes status on the platform. */
  async simulateOrderUpdate(platformOrderId: string, status: OrderStatus): Promise<void> {
    const o = this.orders.find((x) => x.platformOrderId === platformOrderId);
    if (!o) throw new Error(`order ${platformOrderId} not found`);
    o.status = status;
    o.platformStatus = status;
    o.updatedAt = new Date().toISOString();
    this.ctx?.emit({ type: 'order.updated', order: await this.getOrder(platformOrderId) });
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

function fakeOrder(id: string, buyerId: string, status: OrderStatus, daysAgo: number, items: Order['items'], trackingNo?: string): Order {
  const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
  return {
    platformOrderId: id,
    buyerId,
    status,
    platformStatus: status,
    total: items.reduce((sum, i) => sum + i.price * i.quantity, 0),
    currency: 'VND',
    items,
    trackingNo,
    createdAt: at,
    updatedAt: at,
  };
}
