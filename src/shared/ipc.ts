import type { ExportRequest, ExportResult } from './exports';
import type { NavCommand, NavState } from '../core/browser';
import type { NewShopInput, Platform, Shop, ShopMode, ShopStage } from '../core/domain';
import type { AppEvent } from '../core/events';
import type { InboxFilter, InboxItem, InboxView, StoredMessage } from '../core/inbox/inbox-store';
import type { UnsentMessage } from '../core/outbox/outbox';
import type { BuyerGap, OrderFilter, OrdersPage, StoredOrder } from '../core/orders/orders-store';
import type { UnusualLimits, UnusualReason } from '../core/orders/unusual';
import type { OverviewQuery, OverviewReport } from '../core/stats/overview';
import type { ComplaintCount, ReviewFilter, ReviewSummary, StoredReview } from '../core/reviews/reviews-store';
import type { BadProduct } from '../core/reviews/bad-ratings';
import type { Bucket, PeriodSpec } from '../core/stats/period';
import type { AskedChat, QuestionCounts } from '../core/stats/questions';
import type { ReplyReport } from '../core/stats/replies';
import type { ServiceSettings } from '../core/stats/service-settings';
import type { QuestionTopic } from '../core/stats/topic-names';
import type { OrderRead } from '../core/stats/shop-sync-store';
import type { MatchError, SettlementLine } from '../core/finance/settlements-store';
import type { BankChoice, PayoutLine, ReconcileQuery, ReconcileReport } from '../core/reconcile/reconcile';
import type { ReconcileRules } from '../core/reconcile/rules';
import type { StoredProduct } from '../core/orders/products-store';
import type { CostItems } from '../core/finance/cost-items';
import type { Sale, SaleInput, StockInput, StoreGoods } from '../core/store-sales/types';
import type { CostsQuery, CostsReport } from '../core/finance/costs-report';
import type { CostInput, CostPriceInput } from '../core/finance/types';
import type { OrderStatus } from '../connectors/types';
import type { ImportOptions, ImportPreview, ImportRecord, OpenedFile } from '../core/import/types';
import type { AuditEntry } from '../core/audit';
import type { Escalation } from '../core/escalations/escalations-store';
import type { Handbook, HandbookProposal, HandbookScope } from '../core/handbooks/handbook-store';
import type { Answer, AnswerKind } from '../core/answers/answers-store';
import type { HoldingDelay } from '../core/replies/holding-delay';
import type { ActResult, AnswerResult, OperatorAction } from '../core/replies/reply-service';
import type { AutopilotModel } from '../autopilot/model';
import type { DutyHolder } from '../core/duty';
import type { AutopilotAlert } from '../core/events';
import type { FeedbackContext, FeedbackInput, FeedbackResult } from '../core/feedback/feedback';
import type { Areas } from './areas';
import type { BackupState } from './backup';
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
  inboxMarkUnread: 'inbox:markUnread',
  inboxSend: 'inbox:send',
  inboxUnsent: 'inbox:unsent',
  inboxDismiss: 'inbox:dismiss',
  inboxTyping: 'inbox:typing',
  devSimulateBuyer: 'dev:simulateBuyer',
  browserNavigate: 'browser:navigate',
  browserState: 'browser:state',
  browserShowInFolder: 'browser:showInFolder',
  browserOpenPdf: 'browser:openPdf',
  overviewGet: 'overview:get',
  financeCosts: 'finance:costs',
  financeAddCost: 'finance:addCost',
  financeChangeCost: 'finance:changeCost',
  financeRemoveCost: 'finance:removeCost',
  financeCostItems: 'finance:costItems',
  financeSetCostPrice: 'finance:setCostPrice',
  financeCorrectCostPrice: 'finance:correctCostPrice',
  financeRemoveCostPrice: 'finance:removeCostPrice',
  storeRecord: 'store:record',
  storeChange: 'store:change',
  storeCancel: 'store:cancel',
  storeSale: 'store:sale',
  storeGoods: 'store:goods',
  storeStock: 'store:stock',
  storeCount: 'store:count',
  ordersList: 'orders:list',
  ordersForConversation: 'orders:forConversation',
  ordersReads: 'orders:reads',
  ordersPage: 'orders:page',
  ordersBuyerGap: 'orders:buyerGap',
  ordersDismissUnusual: 'orders:dismissUnusual',
  ordersUnusualLimits: 'orders:unusualLimits',
  ordersSetUnusualLimits: 'orders:setUnusualLimits',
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
  backupState: 'backup:state',
  backupNow: 'backup:now',
  backupChoose: 'backup:choose',
  backupShow: 'backup:show',
  reconcileGet: 'reconcile:get',
  reconcileOrder: 'reconcile:order',
  reconcilePayout: 'reconcile:payout',
  reconcileBankChoices: 'reconcile:bankChoices',
  reconcileMatch: 'reconcile:match',
  reconcileUndo: 'reconcile:undo',
  reconcileSetRules: 'reconcile:setRules',
  policyLimits: 'policy:limits',
  devSimulateOrderUpdate: 'dev:simulateOrderUpdate',
  escalationsList: 'escalations:list',
  escalationsAct: 'escalations:act',
  handbooksGet: 'handbooks:get',
  handbooksSave: 'handbooks:save',
  handbooksProposals: 'handbooks:proposals',
  handbooksDecide: 'handbooks:decide',
  auditRecent: 'audit:recent',
  importsChoose: 'imports:choose',
  importsOpen: 'imports:open',
  importsPreview: 'imports:preview',
  importsRun: 'imports:run',
  importsClose: 'imports:close',
  importsHistory: 'imports:history',
  exportsSave: 'exports:save',
  exportsReveal: 'exports:reveal',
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

/** One cost price for one or more things the shops sell. */
export interface SetCostPrice extends Pick<CostPriceInput, 'cost' | 'appliesFrom'> {
  /** `instead`: the ids of the prices the item has now. Those of one shop or code would otherwise go on beating the new one. */
  items: (Pick<CostPriceInput, 'name' | 'variant' | 'sku'> & { instead?: string[] })[];
}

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

export type MatchResult = { ok: true } | { ok: false; error: MatchError };

export type AddShopResult = { ok: true; shop: Shop } | { ok: false; error: string };

/** Exposed to the app's renderer as `window.shopdesk` (never to shop views). */
export interface ShopDeskApi extends Areas {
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
    markUnread(conversationId: string): Promise<void>;
    /** Always sent as a human reply (origin `human_app`), through the outbox. It beats Claude's reply and closes its draft. */
    send(req: SendReplyRequest): Promise<AnswerResult>;
    /** Replies not delivered yet (on their way, or failed and not dismissed). */
    unsent(conversationId: string): Promise<UnsentMessage[]>;
    /** Put a failed reply aside. */
    dismiss(outboxId: string): Promise<void>;
    /** The person typed in this chat (true), or cleared the text (false). Claude keeps out meanwhile. */
    typing(conversationId: string, active: boolean): Promise<void>;
  };
  /** Fake shops only: lets a tester play the buyer. */
  dev: {
    simulateBuyerMessage(shopId: string, text: string, conversationId?: string): Promise<void>;
    simulateOrderUpdate(shopId: string, platformOrderId: string, status: OrderStatus): Promise<void>;
  };
  /** Tổng quan: figures over every shop, one platform or one shop. */
  overview: { get(query: OverviewQuery): Promise<OverviewReport> };
  /** Thu chi: Chi phí and Giá vốn. Every change is in Nhật ký with the old value. */
  finance: {
    costs(query: CostsQuery): Promise<CostsReport>;
    addCost(cost: CostInput): Promise<void>;
    changeCost(id: string, cost: CostInput): Promise<void>;
    removeCost(id: string): Promise<void>;
    /** Everything sold in the last `days` days, or stocked. */
    costItems(days: number): Promise<CostItems>;
    /** Holds from a day on; older orders keep theirs. */
    setCostPrice(price: SetCostPrice): Promise<void>;
    /** Puts a mistake right, for the orders since its first day too. */
    correctCostPrice(id: string, cost: number): Promise<void>;
    removeCostPrice(id: string): Promise<void>;
  };
  /** Sales over the counter (#37), kept by hand. Every change is in Nhật ký with the old value. */
  store: {
    record(sale: SaleInput): Promise<Sale>;
    change(id: string, sale: SaleInput): Promise<Sale>;
    cancel(id: string): Promise<Sale>;
    sale(id: string): Promise<Sale | null>;
    /** What fits the words typed so far, or a scanned SKU. */
    goods(query: string): Promise<StoreGoods[]>;
    stock(): Promise<StoreGoods[]>;
    count(goods: StockInput): Promise<void>;
  };
  /** Read-only orders and products (G4, G5). */
  orders: {
    list(filter: OrderFilter): Promise<StoredOrder[]>;
    forConversation(conversationId: string): Promise<StoredOrder[]>;
    /** When each shop's orders were last read; a shop that is missing was never read. */
    reads(): Promise<OrderRead[]>;
    /** A filter's orders with their buyers' chats and warnings, and how many there are of each status. */
    page(filter: OrderFilter): Promise<OrdersPage>;
    /** Whether orders may be missing from `forConversation`, and why. */
    buyerGap(conversationId: string): Promise<BuyerGap | null>;
    /** Puts one warning aside, or brings it back with `dismissed` false. */
    dismissUnusual(shopId: string, platformOrderId: string, reason: UnusualReason, dismissed: boolean): Promise<boolean>;
    unusualLimits(): Promise<UnusualLimits>;
    setUnusualLimits(limits: UnusualLimits): Promise<void>;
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
  /** Thu chi → Đối soát: orders, payouts and the bank against each other. Never moves money. */
  reconcile: {
    get(query: ReconcileQuery): Promise<ReconcileReport>;
    /** What the platform wrote about one order. */
    order(shopId: string, platformOrderId: string): Promise<SettlementLine[]>;
    /** What a payout is made of; null when there is no such payout. */
    payout(id: string): Promise<PayoutLine[] | null>;
    /** Bank entries a payout could be, likeliest first. */
    bankChoices(payoutId: string): Promise<BankChoice[]>;
    match(payoutId: string, bankEntryId: string): Promise<MatchResult>;
    undo(payoutId: string): Promise<void>;
    setRules(rules: ReconcileRules): Promise<void>;
  };
  /** Thu chi → Nhập file. A file is named by the id `choose` or `open` gives, never by a path. */
  imports: {
    /** Asks for a file with the system's dialog. Null: none was chosen. */
    choose(): Promise<OpenedFile | null>;
    /** A file dropped on the page. */
    open(file: { name: string; modifiedAt: number; bytes: Uint8Array }): Promise<OpenedFile>;
    /** What importing would do. Changes nothing. */
    preview(id: string, options: ImportOptions): Promise<ImportPreview>;
    run(id: string, options: ImportOptions): Promise<ImportPreview>;
    close(id: string): Promise<void>;
    history(): Promise<ImportRecord[]>;
  };
  /** Files taken out of ShopDesk (#30). The page says what it shows; the main process reads it again and writes it where the owner says. */
  exports: {
    /** Null: the owner closed the system's dialog. */
    save(request: ExportRequest): Promise<ExportResult | null>;
    /** Shows the last saved file in its folder. */
    reveal(): Promise<void>;
  };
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
    /** Opens a downloaded PDF, such as shipping labels, in the Mac's own viewer, to print from there. */
    openPdf(downloadId: string): Promise<void>;
  };
  /** Cài đặt → Sao lưu. */
  backup: {
    state(): Promise<BackupState>;
    now(): Promise<BackupState>;
    /** Asks for a folder in the system's dialog, then copies into it. */
    choose(): Promise<BackupState>;
    show(): Promise<void>;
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
