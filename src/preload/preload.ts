import { contextBridge, ipcRenderer } from 'electron';
import type { AppEvent } from '../core/events';
import { areaChannel, areaMethods, type AreaName, type Areas } from '../shared/areas';
import { CHANNELS, type ShopDeskApi } from '../shared/ipc';

const area = <A extends AreaName>(name: A): Areas[A] =>
  Object.fromEntries(areaMethods(name).map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(areaChannel(name, m), ...args)])) as unknown as Areas[A];

const api: ShopDeskApi = {
  shops: {
    list: () => ipcRenderer.invoke(CHANNELS.shopsList),
    add: (input) => ipcRenderer.invoke(CHANNELS.shopsAdd, input),
    remove: (id, deleteData) => ipcRenderer.invoke(CHANNELS.shopsRemove, id, deleteData),
    show: (id) => ipcRenderer.invoke(CHANNELS.shopsShow, id),
    setMode: (id, mode) => ipcRenderer.invoke(CHANNELS.shopsSetMode, id, mode),
    setStage: (id, stage) => ipcRenderer.invoke(CHANNELS.shopsSetStage, id, stage),
  },
  inbox: {
    list: (filter) => ipcRenderer.invoke(CHANNELS.inboxList, filter),
    counts: (shopId) => ipcRenderer.invoke(CHANNELS.inboxCounts, shopId),
    countsByShop: () => ipcRenderer.invoke(CHANNELS.inboxCountsByShop),
    messages: (conversationId) => ipcRenderer.invoke(CHANNELS.inboxMessages, conversationId),
    markRead: (conversationId) => ipcRenderer.invoke(CHANNELS.inboxMarkRead, conversationId),
    markUnread: (conversationId) => ipcRenderer.invoke(CHANNELS.inboxMarkUnread, conversationId),
    send: (req) => ipcRenderer.invoke(CHANNELS.inboxSend, req),
    unsent: (conversationId) => ipcRenderer.invoke(CHANNELS.inboxUnsent, conversationId),
    dismiss: (outboxId) => ipcRenderer.invoke(CHANNELS.inboxDismiss, outboxId),
    typing: (conversationId, active) => ipcRenderer.invoke(CHANNELS.inboxTyping, conversationId, active),
  },
  dev: {
    simulateBuyerMessage: (shopId, text, conversationId) => ipcRenderer.invoke(CHANNELS.devSimulateBuyer, shopId, text, conversationId),
    simulateOrderUpdate: (shopId, platformOrderId, status) => ipcRenderer.invoke(CHANNELS.devSimulateOrderUpdate, shopId, platformOrderId, status),
  },
  overview: {
    get: (query) => ipcRenderer.invoke(CHANNELS.overviewGet, query),
  },
  store: {
    record: (sale) => ipcRenderer.invoke(CHANNELS.storeRecord, sale),
    change: (id, sale) => ipcRenderer.invoke(CHANNELS.storeChange, id, sale),
    cancel: (id) => ipcRenderer.invoke(CHANNELS.storeCancel, id),
    sale: (id) => ipcRenderer.invoke(CHANNELS.storeSale, id),
    goods: (query) => ipcRenderer.invoke(CHANNELS.storeGoods, query),
    stock: () => ipcRenderer.invoke(CHANNELS.storeStock),
    count: (goods) => ipcRenderer.invoke(CHANNELS.storeCount, goods),
  },
  finance: {
    costs: (query) => ipcRenderer.invoke(CHANNELS.financeCosts, query),
    addCost: (cost) => ipcRenderer.invoke(CHANNELS.financeAddCost, cost),
    changeCost: (id, cost) => ipcRenderer.invoke(CHANNELS.financeChangeCost, id, cost),
    removeCost: (id) => ipcRenderer.invoke(CHANNELS.financeRemoveCost, id),
    costItems: (days) => ipcRenderer.invoke(CHANNELS.financeCostItems, days),
    setCostPrice: (price) => ipcRenderer.invoke(CHANNELS.financeSetCostPrice, price),
    correctCostPrice: (id, cost) => ipcRenderer.invoke(CHANNELS.financeCorrectCostPrice, id, cost),
    removeCostPrice: (id) => ipcRenderer.invoke(CHANNELS.financeRemoveCostPrice, id),
  },
  orders: {
    list: (filter) => ipcRenderer.invoke(CHANNELS.ordersList, filter),
    forConversation: (conversationId) => ipcRenderer.invoke(CHANNELS.ordersForConversation, conversationId),
    reads: () => ipcRenderer.invoke(CHANNELS.ordersReads),
    page: (filter) => ipcRenderer.invoke(CHANNELS.ordersPage, filter),
    buyerGap: (conversationId) => ipcRenderer.invoke(CHANNELS.ordersBuyerGap, conversationId),
    dismissUnusual: (shopId, platformOrderId, reason, dismissed) => ipcRenderer.invoke(CHANNELS.ordersDismissUnusual, shopId, platformOrderId, reason, dismissed),
    unusualLimits: () => ipcRenderer.invoke(CHANNELS.ordersUnusualLimits),
    setUnusualLimits: (limits) => ipcRenderer.invoke(CHANNELS.ordersSetUnusualLimits, limits),
  },
  reviews: {
    list: (filter) => ipcRenderer.invoke(CHANNELS.reviewsList, filter),
    summary: (during) => ipcRenderer.invoke(CHANNELS.reviewsSummary, during),
  },
  service: {
    replies: (q) => ipcRenderer.invoke(CHANNELS.serviceReplies, q),
    questions: (q) => ipcRenderer.invoke(CHANNELS.serviceQuestions, q),
    askedChats: (q, topic) => ipcRenderer.invoke(CHANNELS.serviceAskedChats, q, topic),
    waiting: () => ipcRenderer.invoke(CHANNELS.serviceWaiting),
    complaints: (during) => ipcRenderer.invoke(CHANNELS.serviceComplaints, during),
    badlyRated: () => ipcRenderer.invoke(CHANNELS.serviceBadlyRated),
    settings: () => ipcRenderer.invoke(CHANNELS.serviceSettings),
    setSettings: (value) => ipcRenderer.invoke(CHANNELS.serviceSetSettings, value),
  },
  products: {
    search: (q) => ipcRenderer.invoke(CHANNELS.productsSearch, q),
  },
  reconcile: {
    get: (query) => ipcRenderer.invoke(CHANNELS.reconcileGet, query),
    order: (shopId, platformOrderId) => ipcRenderer.invoke(CHANNELS.reconcileOrder, shopId, platformOrderId),
    payout: (id) => ipcRenderer.invoke(CHANNELS.reconcilePayout, id),
    bankChoices: (payoutId) => ipcRenderer.invoke(CHANNELS.reconcileBankChoices, payoutId),
    match: (payoutId, bankEntryId) => ipcRenderer.invoke(CHANNELS.reconcileMatch, payoutId, bankEntryId),
    undo: (payoutId) => ipcRenderer.invoke(CHANNELS.reconcileUndo, payoutId),
    setRules: (rules) => ipcRenderer.invoke(CHANNELS.reconcileSetRules, rules),
  },
  policy: {
    limits: (platform) => ipcRenderer.invoke(CHANNELS.policyLimits, platform),
  },
  escalations: {
    list: () => ipcRenderer.invoke(CHANNELS.escalationsList),
    act: (id, action, text) => ipcRenderer.invoke(CHANNELS.escalationsAct, id, action, text),
  },
  handbooks: {
    get: (scope) => ipcRenderer.invoke(CHANNELS.handbooksGet, scope),
    save: (scope, content) => ipcRenderer.invoke(CHANNELS.handbooksSave, scope, content),
    proposals: () => ipcRenderer.invoke(CHANNELS.handbooksProposals),
    decide: (id, accept) => ipcRenderer.invoke(CHANNELS.handbooksDecide, id, accept),
  },
  imports: {
    choose: () => ipcRenderer.invoke(CHANNELS.importsChoose),
    open: (file) => ipcRenderer.invoke(CHANNELS.importsOpen, file),
    preview: (id, options) => ipcRenderer.invoke(CHANNELS.importsPreview, id, options),
    run: (id, options) => ipcRenderer.invoke(CHANNELS.importsRun, id, options),
    close: (id) => ipcRenderer.invoke(CHANNELS.importsClose, id),
    history: () => ipcRenderer.invoke(CHANNELS.importsHistory),
  },
  exports: {
    save: (request) => ipcRenderer.invoke(CHANNELS.exportsSave, request),
    reveal: () => ipcRenderer.invoke(CHANNELS.exportsReveal),
  },
  audit: {
    recent: (limit) => ipcRenderer.invoke(CHANNELS.auditRecent, limit),
  },
  claude: {
    paused: () => ipcRenderer.invoke(CHANNELS.claudePaused),
    setPaused: (paused) => ipcRenderer.invoke(CHANNELS.claudeSetPaused, paused),
  },
  answers: {
    list: (filter) => ipcRenderer.invoke(CHANNELS.answersList, filter),
    correct: (id, text) => ipcRenderer.invoke(CHANNELS.answersCorrect, id, text),
  },
  replies: {
    holdingDelay: () => ipcRenderer.invoke(CHANNELS.repliesHoldingDelay),
    setHoldingDelay: (value) => ipcRenderer.invoke(CHANNELS.repliesSetHoldingDelay, value),
  },
  sapo: {
    info: () => ipcRenderer.invoke(CHANNELS.sapoInfo),
  },
  shopManager: {
    status: () => ipcRenderer.invoke(CHANNELS.shopManagerStatus),
  },
  mcp: {
    info: () => ipcRenderer.invoke(CHANNELS.mcpInfo),
    rotateToken: () => ipcRenderer.invoke(CHANNELS.mcpRotateToken),
  },
  telegram: {
    status: () => ipcRenderer.invoke(CHANNELS.telegramStatus),
    setToken: (token) => ipcRenderer.invoke(CHANNELS.telegramSetToken, token),
    clearToken: () => ipcRenderer.invoke(CHANNELS.telegramClearToken),
    pairingCode: () => ipcRenderer.invoke(CHANNELS.telegramPairingCode),
    removeChat: (chatId) => ipcRenderer.invoke(CHANNELS.telegramRemoveChat, chatId),
    sendTest: () => ipcRenderer.invoke(CHANNELS.telegramSendTest),
  },
  autopilot: {
    status: () => ipcRenderer.invoke(CHANNELS.autopilotStatus),
    setKey: (key) => ipcRenderer.invoke(CHANNELS.autopilotSetKey, key),
    clearKey: () => ipcRenderer.invoke(CHANNELS.autopilotClearKey),
    setEnabled: (on) => ipcRenderer.invoke(CHANNELS.autopilotSetEnabled, on),
    setModel: (model) => ipcRenderer.invoke(CHANNELS.autopilotSetModel, model),
    setDuty: (shopId, holder) => ipcRenderer.invoke(CHANNELS.autopilotSetDuty, shopId, holder),
  },
  browser: {
    navigate: (shopId, cmd) => ipcRenderer.invoke(CHANNELS.browserNavigate, shopId, cmd),
    state: (shopId) => ipcRenderer.invoke(CHANNELS.browserState, shopId),
    showInFolder: (downloadId) => ipcRenderer.invoke(CHANNELS.browserShowInFolder, downloadId),
    openPdf: (downloadId) => ipcRenderer.invoke(CHANNELS.browserOpenPdf, downloadId),
  },
  stock: area('stock'),
  trade: area('trade'),
  cash: area('cash'),
  track: area('track'),
  orderWork: area('orderWork'),
  backup: {
    state: () => ipcRenderer.invoke(CHANNELS.backupState),
    now: () => ipcRenderer.invoke(CHANNELS.backupNow),
    choose: () => ipcRenderer.invoke(CHANNELS.backupChoose),
    show: () => ipcRenderer.invoke(CHANNELS.backupShow),
  },
  update: {
    state: () => ipcRenderer.invoke(CHANNELS.updateState),
    check: () => ipcRenderer.invoke(CHANNELS.updateCheck),
    start: () => ipcRenderer.invoke(CHANNELS.updateStart),
    takeNotice: () => ipcRenderer.invoke(CHANNELS.updateTakeNotice),
  },
  feedback: {
    context: () => ipcRenderer.invoke(CHANNELS.feedbackContext),
    send: (input) => ipcRenderer.invoke(CHANNELS.feedbackSend, input),
    open: (issueNumber) => ipcRenderer.invoke(CHANNELS.feedbackOpen, issueNumber),
  },
  layout: {
    setContentBounds: (bounds) => ipcRenderer.send(CHANNELS.layoutBounds, bounds),
  },
  onEvent: (fn) => {
    const listener = (_e: unknown, payload: AppEvent) => fn(payload);
    ipcRenderer.on(CHANNELS.events, listener);
    return () => ipcRenderer.removeListener(CHANNELS.events, listener);
  },
};

contextBridge.exposeInMainWorld('shopdesk', api);
