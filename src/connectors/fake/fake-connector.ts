import type { Conversation, Counterpart, Message, MessageKind, Order, OrderStatus, PlatformConnector, Product, Review, SendResult, SessionState, ShopContext } from '../types';

interface SeedMessage {
  kind: MessageKind;
  text: string | null;
  payload?: unknown;
}
import { demoOrders } from './demo-orders';
import { DemoReturns } from './demo-returns';
import { demoReviews } from './demo-reviews';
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
  /**
   * Different on every launch. Real platforms never reuse a message id, and the store
   * dedupes on it, so runtime ids must not repeat ones saved by an earlier launch.
   */
  private readonly launch = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  private readonly conversations = new Map<string, Conversation>();
  /** Conversations the platform no longer lets the shop write to (Shopee shows "Đã bị khóa"). */
  private readonly locked = new Set<string>();
  /** One time for every seeded chat, so their order never depends on how fast they were made. */
  private readonly seededAt = new Date().toISOString();
  /** Test hook: the next send's outcome is unknown; `delivered` is what really happened. */
  private uncertainSend: { delivered: boolean } | null = null;
  private readonly messages = new Map<string, Message[]>();
  private readonly products: Product[] = [
    {
      platformProductId: 'p1',
      name: 'CHẢO CHỐNG DÍNH VÂN ĐÁ',
      variants: [
        { name: '24cm', price: 189000, stock: 12 },
        { name: '26cm', price: 219000, stock: 8 },
        { name: '28cm', price: 249000, stock: 0 },
      ],
    },
    {
      platformProductId: 'p2',
      name: 'NỒI INOX 3 ĐÁY',
      variants: [
        { name: '18cm', price: 259000, stock: 10 },
        { name: '20cm', price: 289000, stock: 6 },
        { name: '24cm', price: 349000, stock: 4 },
      ],
    },
    {
      platformProductId: 'p3',
      name: 'QUÁNH INOX CÓ VUNG',
      variants: [
        { name: '14cm', price: 149000, stock: 15 },
        { name: '16cm', price: 169000, stock: 9 },
      ],
    },
    {
      platformProductId: 'p4',
      name: 'BỘ NỒI INOX 5 MÓN',
      variants: [{ name: 'Mặc định', price: 1290000, stock: 3 }],
    },
    {
      platformProductId: 'p5',
      name: 'CHẢO SÂU LÒNG CHỐNG DÍNH',
      variants: [{ name: '30cm', price: 299000, stock: 7 }],
    },
  ];
  private readonly orders: Order[] = [
    fakeOrder('2781', 'buyer_1', 'shipping', 2, [{ name: 'CHẢO CHỐNG DÍNH VÂN ĐÁ', variant: '26cm', quantity: 1, price: 219000 }], 'SPX0001'),
    fakeOrder('2779', 'buyer_1', 'completed', 9, [{ name: 'QUÁNH INOX CÓ VUNG', variant: '16cm', quantity: 2, price: 169000 }]),
    fakeOrder('2790', 'buyer_2', 'return_refund', 4, [{ name: 'NỒI INOX 3 ĐÁY', variant: '20cm', quantity: 1, price: 289000 }]),
    fakeOrder('2795', 'buyer_3', 'unpaid', 0.1, [{ name: 'BỘ NỒI INOX 5 MÓN', variant: 'Mặc định', quantity: 1, price: 1290000 }]),
  ];

  /** Only with `demoReturns`: without them this platform has no page of returns, like TikTok. */
  listReturns?: PlatformConnector['listReturns'];
  readSettlements?: PlatformConnector['readSettlements'];

  constructor(private readonly opts: { demoOrders?: boolean; demoReturns?: boolean } = {}) {
    this.seedConversation('buyer_1', 'Khách Hà', 'Chảo vân đá 28cm dùng được bếp từ không shop?');
    this.seedConversation('buyer_2', 'Khách Minh', 'Nồi inox 3 đáy rửa máy rửa bát được không ạ');
    this.seedConversation('buyer_3', 'Chị Lan', 'Shop ơi đơn của chị bao giờ giao vậy?');
    // What real inboxes also hold (seen on the owner's Shopee shop, 2026-12-21):
    // a product card before the question, a usernamed buyer with a photo and an order card in a
    // chat the platform has locked, and another shop's ad that is not a buyer at all.
    this.seedConversation('buyer_4', 'Anh Tuấn', [
      { kind: 'product_card', text: 'CHẢO CHỐNG DÍNH VÂN ĐÁ', payload: { productId: 'p1' } },
      { kind: 'text', text: 'Mẫu này còn size 26 không shop?' },
    ]);
    this.seedConversation('buyer_6', 'nguyenvan_k92', [
      { kind: 'order_card', text: 'Đơn #2790', payload: { orderId: '2790' } },
      { kind: 'image', text: null, payload: { url: 'fake-seller://images/noi-mop.png', width: 600, height: 450 } },
      { kind: 'text', text: 'Nồi bị móp shop ơi' },
      { kind: 'sticker', text: null, payload: { id: 'sad' } },
    ]);
    this.locked.add('conv-buyer_6');
    this.seedConversation('shop_promo', 'Gia Dụng Official Store', 'Chào shop, bên em có gói quảng cáo giảm 50% phí tháng này, shop quan tâm không ạ?', 'non_buyer');
  }

  async attach(ctx: ShopContext): Promise<void> {
    this.ctx = ctx;
    if (this.opts.demoOrders) this.orders.push(...demoOrders(ctx.shopId, this.products));
    if (!this.opts.demoReturns) return;
    const returns = new DemoReturns(this.orders);
    this.listReturns = async () => ({ returns: returns.list(), complete: true });
    this.readSettlements = async (ids) => returns.payments(ids);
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

  /** Test hook for the send-and-confirm contract (spec §6.4 step 5). */
  simulateUncertainSend(delivered: boolean): void {
    this.uncertainSend = { delivered };
  }

  async sendText(conversationId: string, text: string): Promise<SendResult> {
    const conv = this.conversations.get(conversationId);
    if (!conv) return { ok: false, error: `unknown conversation ${conversationId}` };
    if (this.locked.has(conversationId)) return { ok: false, error: 'conversation_locked' };
    const uncertain = this.uncertainSend;
    this.uncertainSend = null;
    // An unknown outcome is looked up like a real connector does: delivered means our text is now
    // the shop's newest message; otherwise the send is unconfirmed and must not be retried.
    if (uncertain && !uncertain.delivered) return { ok: false, error: 'unconfirmed' };
    const msg = this.push(conversationId, 'seller_human', text);
    this.ctx?.emit({ type: 'message.sent', message: msg });
    return { ok: true, platformMessageId: msg.platformMessageId };
  }

  async listOrders(opts: Parameters<PlatformConnector['listOrders']>[0]): Promise<Order[]> {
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

  async listReviews(opts: { since: Date }): Promise<Review[]> {
    return demoReviews(this.products).filter((r) => r.createdAt >= opts.since.toISOString());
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
    const id = conversationId ?? this.seedConversation(`buyer_${this.launch}_${++this.seq}`, `Khách ${this.seq}`, null);
    const msg = this.push(id, 'buyer', text);
    this.ctx?.emit({ type: 'message.received', message: msg });
  }

  private seedConversation(buyerId: string, buyerName: string, messages: string | SeedMessage[] | null, counterpart?: Counterpart): string {
    const id = `conv-${buyerId}`;
    this.conversations.set(id, {
      platformConversationId: id,
      buyerId,
      buyerName,
      lastMessageAt: this.seededAt,
      lastMessageFrom: 'buyer',
      unreadCount: 0,
      ...(counterpart ? { counterpart } : {}),
    });
    this.messages.set(id, []);
    const seeds: SeedMessage[] = typeof messages === 'string' ? [{ kind: 'text', text: messages }] : (messages ?? []);
    // Seeds keep the same id on every launch, so a restart re-ingests nothing.
    seeds.forEach((m, i) => this.push(id, 'buyer', m.text, `seed-${buyerId}-${i + 1}`, m));
    return id;
  }

  private push(
    conversationId: string,
    sender: Message['sender'],
    text: string | null,
    platformMessageId = `m-${this.launch}-${++this.seq}`,
    seed?: SeedMessage,
  ): Message {
    const msg: Message = {
      platformMessageId,
      platformConversationId: conversationId,
      sender,
      kind: seed?.kind ?? 'text',
      text,
      ...(seed?.payload === undefined ? {} : { payload: seed.payload }),
      sentAt: seed ? this.seededAt : new Date().toISOString(),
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
