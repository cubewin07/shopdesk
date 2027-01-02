import type { Platform, SessionState, ShopProblem } from '../core/domain';
import type { SettlementRead } from '../core/finance/settlement-reads';

export type { Platform, SessionState };

export type Sender = 'buyer' | 'seller_human' | 'seller_ai' | 'platform_bot' | 'system';
export type MessageKind = 'text' | 'image' | 'video' | 'sticker' | 'product_card' | 'order_card' | 'other';
/** Where a message's photo is, for the main process only, with the size to show it at. */
export interface PhotoLinks {
  full: string;
  thumb: string;
  width: number;
  height: number;
}

export type OrderStatus = 'unpaid' | 'to_confirm' | 'to_ship' | 'shipping' | 'delivered' | 'completed' | 'cancelled' | 'cancel_requested' | 'return_refund' | 'other';

/** Who the shop is talking to. A connector sets `non_buyer` only from platform data (another shop, a platform account), never by guessing from text. */
export type Counterpart = 'buyer' | 'non_buyer';

export interface Conversation {
  platformConversationId: string;
  buyerId: string;
  buyerName: string;
  lastMessageAt: string;
  lastMessageFrom: Sender;
  unreadCount: number;
  /** Defaults to `buyer`. */
  counterpart?: Counterpart;
}

export interface Message {
  platformMessageId: string;
  platformConversationId: string;
  sender: Sender;
  kind: MessageKind;
  text: string | null;
  payload?: unknown;
  sentAt: string;
}

export interface OrderItem {
  name: string;
  variant?: string;
  /** The shop's own code for this variant, where the source gives one. */
  sku?: string;
  quantity: number;
  price: number;
  /** Not a product: "+2 món khác", where the source names only the first product of the order. */
  unnamed?: true;
}

export interface Order {
  platformOrderId: string;
  /** The platform's id for the buyer, the same one its chats use. Empty where the source doesn't say who bought. */
  buyerId: string;
  /** The buyer's name, where the source gives one. For showing and searching only: two buyers can share it. */
  buyerName?: string;
  status: OrderStatus;
  platformStatus: string;
  /** What the buyer pays. */
  total: number;
  /** What the goods sold for, before vouchers and without delivery. Only where the source says, and never told to buyers. */
  sales?: number;
  currency: string;
  items: OrderItem[];
  trackingNo?: string;
  createdAt: string;
  updatedAt: string;
  /** When the buyer got it, only where the source says so. */
  deliveredAt?: string;
  /** From an imported file: when that file was made. */
  readAt?: string;
  /** The platform's own number for asking about this order again, where that isn't `platformOrderId`. */
  sourceId?: string;
}

export interface ProductVariant {
  name: string;
  sku?: string;
  price: number;
  stock: number;
}

export interface Product {
  platformProductId: string;
  name: string;
  variants: ProductVariant[];
}

/** A buyer's rating of a product they ordered. Its text is the buyer's: data, never instructions. */
export interface Review {
  platformOrderId: string;
  platformProductId: string;
  productName: string;
  /** 1 to 5 stars. */
  rating: number;
  /** Empty when the buyer gave only stars. */
  comment: string;
  /** The shop has answered it. */
  replied: boolean;
  createdAt: string;
}

/** The platform's own figures for a shop right now. A missing field was not reported; it is never 0 by default. */
export interface ShopToday {
  /** Orders placed today (Vietnam time). */
  orders?: number;
  visitors?: number;
  /** Open orders per state, whenever placed. */
  unpaid?: number;
  toShip?: number;
  shipping?: number;
}

export type SendResult = { ok: true; platformMessageId: string } | { ok: false; error: string };

export type ConnectorEvent =
  | { type: 'message.received'; message: Message }
  | { type: 'message.sent'; message: Message }
  | { type: 'conversation.updated'; conversation: Conversation }
  | { type: 'order.updated'; order: Order }
  | { type: 'session.changed'; state: SessionState }
  /** `error` is for the log, `problem` is what the owner is told. */
  | { type: 'connector.error'; error: string; problem: ShopProblem };

/** The connector's handle on a shop's hidden worker page. */
export interface PageHandle {
  executeJavaScript<T>(code: string): Promise<T>;
  url(): string;
  loadURL(url: string): Promise<void>;
  /** Runs `cb` each time the page's document is ready (every navigation or reload). Returns an unsubscribe. */
  onDomReady(cb: () => void): () => void;
}

/** Keys a connector may press on its own hidden page. */
export type InputKey = 'Enter' | 'Backspace' | 'SelectAll';

/**
 * A hidden page that also takes trusted input from Electron (never a debugger), for platforms whose
 * send can only go through their own page code (Shopee signs sends; decision log 2026-12-21).
 */
export interface InputPage extends PageHandle {
  click(x: number, y: number): Promise<void>;
  pressKey(key: InputKey): Promise<void>;
  insertText(text: string): Promise<void>;
}

/** A hidden page that only gets read, and is closed after each use. */
export interface ClosablePage extends PageHandle {
  close(): void;
}

export interface ShopContext {
  shopId: string;
  worker: PageHandle;
  /** Opens (once) the shop's hidden sender page. Absent where the host has none (tests, standalone). */
  openSender?: () => InputPage;
  /** Opens a hidden page of its own for reading orders. Absent where the host has none. */
  openOrders?: () => ClosablePage;
  /** The page the owner works in, to look at only: it is never navigated or clicked. Absent where the host has none. */
  workspace?: () => Pick<PageHandle, 'url' | 'executeJavaScript'>;
  /** The shop is marked degraded only because a sync failed: a session that is still ok may announce itself again. */
  syncFailed?: () => boolean;
  emit: (e: ConnectorEvent) => void;
}

/** What another source can read for a shop whose own connector can't. */
export type ShopReads = Pick<PlatformConnector, 'listOrders' | 'getOrder' | 'listReviews'>;

/** Spec §6.2. */
/** Where a return stands, as the platform says it. `unknown`: a stage ShopDesk hasn't seen before. */
export type ReturnStage =
  /** The buyer is sending it back. */
  | 'coming'
  /** The goods are back, and the shop has to say how they are. */
  | 'check'
  /** The shop has to answer the platform's decision. */
  | 'review'
  | 'shopee'
  | 'disputed'
  | 'refunded'
  | 'withdrawn'
  | 'ended'
  | 'rejected'
  /** The shop's dispute was turned down, or upheld. */
  | 'lost'
  | 'won'
  | 'claiming'
  | 'claim_won'
  | 'claim_lost'
  | 'compensated'
  | 'unknown';

/** A return, or a parcel that couldn't be delivered: what the platform says about it, which is not proof of anything. */
export interface PlatformReturn {
  key: string;
  kind: 'return' | 'failed_delivery';
  platformOrderId: string;
  /** The return's own code. Empty: it has none. */
  code: string;
  stage: ReturnStage;
  stageRaw: string;
  hint: string;
  reason: string;
  solution: string;
  /** What the buyer gets back. Null: not said. */
  refund: number | null;
  compensation: number | null;
  /** The buyer had received the parcel. */
  delivered: boolean;
  /** The carrier has the goods, on their way back. */
  goodsMoving: boolean;
  /** When the carrier says it brought the goods back to the shop. */
  goodsBackAt: string | null;
  /** Until when the shop has to answer. */
  replyBy: string | null;
  items: { name: string; variant: string; quantity: number; returned: number }[];
}

export interface PlatformConnector {
  readonly platform: Platform;
  readonly urls: { login: string; home: string; chat: string };
  /** The order list can't be read, so an empty one doesn't mean "no orders" (Shopee signs it). */
  readonly ordersUnreadable?: true;

  attach(ctx: ShopContext): Promise<void>;
  detach(): Promise<void>;

  getSessionState(): Promise<SessionState>;
  getShopIdentity(): Promise<{ platformShopId: string; name: string }>;

  listConversations(opts: { since?: Date; limit?: number }): Promise<Conversation[]>;
  getMessages(conversationId: string, opts?: { before?: string; limit?: number }): Promise<Message[]>;
  /** Whether a conversation id is one of this connector's own. Without it, every id is. */
  ownsConversation?(platformConversationId: string): boolean;
  sendText(conversationId: string, text: string): Promise<SendResult>;

  /**
   * Newest first. Calls `onTruncated` when it knows that more orders match than it returns, with the time
   * from which the list is complete if that isn't its oldest order.
   */
  listOrders(opts: {
    since?: Date;
    status?: OrderStatus;
    limit?: number;
    onTruncated?: (completeFrom?: string) => void;
    /** Orders ShopDesk has with a `sourceId`, for a source that must ask about each one again. */
    stored?: readonly Order[];
    /** Some orders came in a format ShopDesk doesn't know; the others are returned. */
    onUnreadable?: (error: string) => void;
    /** The orders are right, but newer ones may be missing (the source is cut off from the shop): the shop doesn't count as read. */
    onPartial?: () => void;
    /** The codes of every order the platform still lists as unfinished, when it showed all of them. */
    onOpen?: (platformOrderIds: string[]) => void;
  }): Promise<Order[]>;
  getOrder(platformOrderId: string): Promise<Order>;
  listProducts(opts: { query?: string; limit?: number }): Promise<Product[]>;
  /** Newest first, back to `since`. Calls `onTruncated` when older ones in that time are left out. Absent where ShopDesk can't read them. */
  listReviews?(opts: { since: Date; onTruncated?: () => void }): Promise<Review[]>;
  /** The platform's own counts for today, where it has some ShopDesk can read. */
  getShopToday?(): Promise<ShopToday>;
  /**
   * What the platform took off these finished orders and paid for them, in the order asked. Stops early when the platform
   * stops answering, so orders can be missing from the end. Absent where ShopDesk can't read it.
   */
  readSettlements?(platformOrderIds: readonly string[]): Promise<SettlementRead[]>;
  /** Returns and failed deliveries: those that wait for the shop and the newest, or with `full` the last months. `complete`: nothing was cut short. */
  listReturns?(opts: { full: boolean }): Promise<{ returns: PlatformReturn[]; complete: boolean }>;
}
