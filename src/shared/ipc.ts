import type { NavCommand, NavState } from '../core/browser';
import type { NewShopInput, Platform, Shop, ShopMode, ShopStage } from '../core/domain';
import type { AppEvent } from '../core/events';
import type { InboxFilter, InboxItem, InboxView, StoredMessage } from '../core/inbox/inbox-store';
import type { EnqueueResult, UnsentMessage } from '../core/outbox/outbox';
import type { OrderFilter, StoredOrder } from '../core/orders/orders-store';
import type { OverviewPeriod, OverviewReport } from '../core/stats/overview';
import type { ComplaintCount, ReviewFilter, ReviewSummary, StoredReview } from '../core/reviews/reviews-store';
import type { BadProduct } from '../core/reviews/bad-ratings';
import type { Bucket, PeriodSpec } from '../core/stats/period';
import type { AskedChat, QuestionCounts } from '../core/stats/questions';
import type { ReplyReport } from '../core/stats/replies';
import type { ServiceSettings } from '../core/stats/service-settings';
import type { QuestionTopic } from '../core/stats/topic-names';
import type { OrderRead } from '../core/stats/shop-sync-store';
import type { StoredProduct } from '../core/orders/products-store';
import type { OrderStatus } from '../connectors/types';
import type { AuditEntry } from '../core/audit';
import type { Escalation } from '../core/escalations/escalations-store';
import type { Handbook, HandbookProposal, HandbookScope } from '../core/handbooks/handbook-store';
import type { Answer, AnswerKind } from '../core/answers/answers-store';
import type { HoldingDelay } from '../core/replies/holding-delay';
import type { ActResult, OperatorAction } from '../core/replies/reply-service';
import type { AutopilotModel } from '../autopilot/model';
import type { DutyHolder } from '../core/duty';
import type { AutopilotAlert } from '../core/events';
import type { FeedbackContext, FeedbackInput, FeedbackResult } from '../core/feedback/feedback';
import type { UpdateNotice, UpdateState } from '../core/update/update-flow';

export const CHANNELS = {
  shopsList: 'shops:list',
  shopsAdd: 'shops:add',
  shopsRemove: 'shops:remove',
  shopsShow: 'shops:show',
  shopsSetMode: 'shops:setMode',
  shopsSetStage: 'shops:setStage',
  layoutBounds: 'layout:content-bounds',
  inboxList: 'inbox:list',
  inboxCounts: 'inbox:counts',
  inboxCountsByShop: 'inbox:countsByShop',
  inboxMessages: 'inbox:messages',
  inboxMarkRead: 'inbox:markRead',
  inboxSend: 'inbox:send',
  inboxUnsent: 'inbox:unsent',
  inboxDismiss: 'inbox:dismiss',
  devSimulateBuyer: 'dev:simulateBuyer',
  browserNavigate: 'browser:navigate',
  browserState: 'browser:state',
  browserShowInFolder: 'browser:showInFolder',
  overviewGet: 'overview:get',
  ordersList: 'orders:list',
  ordersForConversation: 'orders:forConversation',
  ordersReads: 'orders:reads',
  reviewsList: 'reviews:list',
  reviewsSummary: 'reviews:summary',
  serviceReplies: 'service:replies',
  serviceQuestions: 'service:questions',
  serviceAskedChats: 'service:askedChats',
  serviceWaiting: 'service:waiting',
  serviceComplaints: 'service:complaints',
  serviceBadlyRated: 'service:badlyRated',
  serviceSettings: 'service:settings',
  serviceSetSettings: 'service:setSettings',
  productsSearch: 'products:search',
  policyLimits: 'policy:limits',
  devSimulateOrderUpdate: 'dev:simulateOrderUpdate',
  escalationsList: 'escalations:list',
  escalationsAct: 'escalations:act',
  handbooksGet: 'handbooks:get',
  handbooksSave: 'handbooks:save',
  handbooksProposals: 'handbooks:proposals',
  handbooksDecide: 'handbooks:decide',
  auditRecent: 'audit:recent',
  claudePaused: 'claude:paused',
  answersList: 'answers:list',
  answersCorrect: 'answers:correct',
  repliesHoldingDelay: 'replies:holdingDelay',
  repliesSetHoldingDelay: 'replies:setHoldingDelay',
  claudeSetPaused: 'claude:setPaused',
  mcpInfo: 'mcp:info',
  sapoInfo: 'sapo:info',
  shopManagerStatus: 'shopmanager:status',
  mcpRotateToken: 'mcp:rotateToken',
  telegramStatus: 'telegram:status',
  telegramSetToken: 'telegram:setToken',
  telegramClearToken: 'telegram:clearToken',
  telegramPairingCode: 'telegram:pairingCode',
  telegramRemoveChat: 'telegram:removeChat',
  telegramSendTest: 'telegram:sendTest',
  autopilotStatus: 'autopilot:status',
  autopilotSetKey: 'autopilot:setKey',
  autopilotClearKey: 'autopilot:clearKey',
  autopilotSetEnabled: 'autopilot:setEnabled',
  autopilotSetModel: 'autopilot:setModel',
  autopilotSetDuty: 'autopilot:setDuty',
  updateState: 'update:state',
  updateCheck: 'update:check',
  updateStart: 'update:start',
  updateTakeNotice: 'update:takeNotice',
  feedbackContext: 'feedback:context',
  feedbackSend: 'feedback:send',
  feedbackOpen: 'feedback:open',
  events: 'events',
} as const;

export interface TelegramStatus {
  configured: boolean;
  state: 'off' | 'starting' | 'running' | 'error';
  botUsername: string | null;
  /** `invalid_token`, `telegram_unreachable`, `telegram_polling_stopped` or `telegram_error`. Never contains the token. */
  error: string | null;
  chats: { chatId: string; name: string; pairedAt: string }[];
}

export type AutopilotKeyState = 'none' | 'ok' | 'invalid' | 'unverified';

/** Settings → Tự động. The API key goes in and never comes back out. */
export interface AutopilotStatus {
  keyState: AutopilotKeyState;
  enabled: boolean;
  model: AutopilotModel;
  shops: { id: string; name: string; platform: Platform; mode: ShopMode; holder: DutyHolder }[];
  /** Since local midnight. `escalated` counts every run that ended with the owner. */
  today: { runs: number; sent: number; escalated: number; estimatedUsd: number };
  lastError: AutopilotAlert | null;
}

export type SetKeyResult = { ok: true } | { ok: false; error: 'invalid_format' | 'invalid_key' | 'secrets_unavailable' };

export interface ContentBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SendReplyRequest {
  conversationId: string;
  text: string;
  basedOnMessageId: string | null;
}

/** A pending escalation as the Approvals tab shows it. */
export type AnswerPeriod = 'today' | '7d' | 'all';
export interface AnswerFilter {
  period: AnswerPeriod;
  shopId?: string;
  kind?: AnswerKind;
}
export interface AnswerView extends Answer {
  shopName: string;
  buyerName: string;
}

export interface EscalationView extends Escalation {
  shopName: string;
  buyerName: string;
  /** Buyer messages since the shop's last reply (untrusted text, shown as-is). */
  lastBuyerTexts: string[];
  /** The buyer's orders in this shop, newest first. */
  orders: { platformOrderId: string; status: OrderStatus; total: number; items: string }[];
}

/** The Sapo inbox link for the Chrome extension. */
export interface SapoInfo {
  enabled: boolean;
  port: number;
  /** true: approved replies are logged, never typed into Sapo. */
  dryRun: boolean;
  token: string;
}

/** AutoShopee ShopManager, the engine for Shopee and TikTok chats. */
export interface ShopManagerStatus {
  enabled: boolean;
  /** The engine is off, but ShopManager still fills in what ShopDesk can't read (orders, TikTok chats, ratings). Never sends. */
  readOnly: boolean;
  hasToken: boolean;
  /** true: approved replies are recorded, never sent to buyers (the shadow week). */
  dryRun: boolean;
  /** ShopManager answered a health check just now. */
  connected: boolean;
  /** ShopDesk shops served by ShopManager. */
  shops: number;
  /** Of those, the shops in Tự động. None with dry run off: approve-all (rollout step 3). */
  autoShops: number;
}

/** Which chats a figure of Chăm sóc khách is about. */
export interface ServiceQuery {
  period: PeriodSpec;
  shopIds: string[];
}
/** `columns` are of this kind. */
export type RepliesView = ReplyReport & { bucket: Bucket };
/** A buyer nobody has answered within the limit. */
export interface WaitingChat {
  conversationId: string;
  shopId: string;
  buyerName: string;
  since: string;
}

export interface McpInfo {
  running: boolean;
  port: number;
  url: string;
  /** 'EADDRINUSE' or another start error; null when running. */
  error: string | null;
  token: string | null;
}

export type { ActResult, AuditEntry, Handbook, HandbookProposal, HandbookScope, OperatorAction };

export type AddShopResult = { ok: true; shop: Shop } | { ok: false; error: string };

/** Exposed to the app's renderer as `window.shopdesk` (never to shop views). */
export interface ShopDeskApi {
  shops: {
    list(): Promise<Shop[]>;
    add(input: NewShopInput): Promise<AddShopResult>;
    remove(id: string, deleteData: boolean): Promise<void>;
    show(id: string | null): Promise<void>;
    setMode(id: string, mode: ShopMode): Promise<Shop>;
    /** Rollout stage (phase 7). Rejects `stage_skip` (Tự động straight from Chạy thử) and `web_only`. */
    setStage(id: string, stage: ShopStage): Promise<Shop>;
  };
  inbox: {
    list(filter: InboxFilter): Promise<InboxItem[]>;
    counts(shopId?: string): Promise<Record<InboxView, number>>;
    /** Counts by shop id; a shop without conversations is missing. */
    countsByShop(): Promise<Record<string, Record<InboxView, number>>>;
    messages(conversationId: string): Promise<StoredMessage[]>;
    markRead(conversationId: string): Promise<void>;
    /** Always sent as a human reply (origin `human_app`), through the outbox. */
    send(req: SendReplyRequest): Promise<EnqueueResult>;
    /** Replies not delivered yet (on their way, or failed and not dismissed). */
    unsent(conversationId: string): Promise<UnsentMessage[]>;
    /** Put a failed reply aside. */
    dismiss(outboxId: string): Promise<void>;
  };
  /** Fake shops only: lets a tester play the buyer. */
  dev: {
    simulateBuyerMessage(shopId: string, text: string, conversationId?: string): Promise<void>;
    simulateOrderUpdate(shopId: string, platformOrderId: string, status: OrderStatus): Promise<void>;
  };
  /** Tổng quan: figures over every shop. */
  overview: { get(period: OverviewPeriod): Promise<OverviewReport> };
  /** Read-only orders and products (G4, G5). */
  orders: {
    list(filter: OrderFilter): Promise<StoredOrder[]>;
    forConversation(conversationId: string): Promise<StoredOrder[]>;
    /** When each shop's orders were last read; a shop that is missing was never read. */
    reads(): Promise<OrderRead[]>;
  };
  /** The buyers' ratings, read-only. */
  reviews: {
    list(filter: ReviewFilter): Promise<StoredReview[]>;
    /** Of the last 90 days, or of a chosen time. */
    summary(during?: { from?: string; to?: string }): Promise<ReviewSummary>;
  };
  /** Chăm sóc khách: reply speed, what buyers ask and complain about, and who waits too long. Read-only but for its settings. */
  service: {
    replies(q: ServiceQuery): Promise<RepliesView>;
    /** Null when none of these shops' chats are read. */
    questions(q: ServiceQuery): Promise<QuestionCounts | null>;
    /** The chats behind one count, newest first. */
    askedChats(q: ServiceQuery, topic: QuestionTopic): Promise<AskedChat[]>;
    /** Buyers over the limit now, longest wait first. */
    waiting(): Promise<WaitingChat[]>;
    complaints(during: { from?: string; to?: string }): Promise<ComplaintCount[]>;
    badlyRated(): Promise<BadProduct[]>;
    settings(): Promise<ServiceSettings>;
    setSettings(value: ServiceSettings): Promise<void>;
  };
  products: { search(q: { shopId?: string; query: string }): Promise<StoredProduct[]> };
  policy: { limits(platform: Platform): Promise<{ maxLength: number }> };
  /** Escalations waiting for the operator (Cần duyệt). */
  escalations: {
    list(): Promise<EscalationView[]>;
    act(id: string, action: OperatorAction, text?: string): Promise<ActResult>;
  };
  handbooks: {
    get(scope: HandbookScope): Promise<Handbook>;
    save(scope: HandbookScope, content: string): Promise<number>;
    proposals(): Promise<HandbookProposal[]>;
    decide(id: string, accept: boolean): Promise<void>;
  };
  audit: { recent(limit: number): Promise<AuditEntry[]> };
  claude: {
    paused(): Promise<boolean>;
    setPaused(paused: boolean): Promise<void>;
  };
  /** Lịch sử trả lời. `correct` only proposes a handbook change; it never sends anything to the buyer. */
  answers: {
    list(filter: AnswerFilter): Promise<AnswerView[]>;
    correct(id: string, text: string): Promise<void>;
  };
  /** How long an escalation waits for the owner before the buyer gets the holding message. */
  replies: {
    holdingDelay(): Promise<HoldingDelay>;
    setHoldingDelay(value: HoldingDelay): Promise<void>;
  };
  sapo: {
    info(): Promise<SapoInfo>;
  };
  shopManager: {
    status(): Promise<ShopManagerStatus>;
  };
  mcp: {
    info(): Promise<McpInfo>;
    rotateToken(): Promise<McpInfo>;
  };
  /** The owner's phone. The bot token goes in and never comes back out. */
  telegram: {
    status(): Promise<TelegramStatus>;
    setToken(token: string): Promise<void>;
    clearToken(): Promise<void>;
    pairingCode(): Promise<{ code: string; expiresAt: string }>;
    removeChat(chatId: string): Promise<void>;
    sendTest(): Promise<{ sent: number; error: string | null }>;
  };
  /** The built-in autopilot (spec §6.11). */
  autopilot: {
    status(): Promise<AutopilotStatus>;
    setKey(key: string): Promise<SetKeyResult>;
    clearKey(): Promise<void>;
    setEnabled(on: boolean): Promise<{ ok: boolean; error?: 'no_key' }>;
    setModel(model: string): Promise<void>;
    setDuty(shopId: string, holder: DutyHolder): Promise<void>;
  };
  /** The visible shop's workspace, driven like a browser tab. */
  browser: {
    navigate(shopId: string, cmd: NavCommand): Promise<void>;
    state(shopId: string): Promise<NavState | null>;
    /** Reveal a finished download in Finder, by the id from its `download.done` event. */
    showInFolder(downloadId: string): Promise<void>;
  };
  /** Cài đặt → Cập nhật. Progress arrives as `update.changed` events. */
  update: {
    state(): Promise<UpdateState>;
    check(): Promise<void>;
    /** Build the version on offer, then restart into it. */
    start(): Promise<void>;
    /** The result of the last update, told once after the restart. */
    takeNotice(): Promise<UpdateNotice | null>;
  };
  /** Góp ý: posts a public issue on ShopDesk's GitHub repo. */
  feedback: {
    /** What an issue can say about this copy of ShopDesk. */
    context(): Promise<FeedbackContext>;
    send(input: FeedbackInput): Promise<FeedbackResult>;
    /** Shows a posted issue in the browser. */
    open(issueNumber: number): Promise<void>;
  };
  layout: { setContentBounds(bounds: ContentBounds): void };
  onEvent(fn: (e: AppEvent) => void): () => void;
}
