import { app, BrowserWindow, dialog, ipcMain, Menu, net, Notification, powerMonitor, powerSaveBlocker, protocol, safeStorage, session, shell } from 'electron';
import { mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import globalHandbook from '../../config/handbooks/global.vi.md?raw';
import lazadaHandbook from '../../config/handbooks/platform-lazada.vi.md?raw';
import shopeeHandbook from '../../config/handbooks/platform-shopee.vi.md?raw';
import tiktokHandbook from '../../config/handbooks/platform-tiktok.vi.md?raw';
import { AnswersStore } from '../core/answers/answers-store';
import { lockToAppUrl } from './app-window';
import { AuditLog } from '../core/audit';
import { EscalationsStore } from '../core/escalations/escalations-store';
import { HandbookStore } from '../core/handbooks/handbook-store';
import { DutyRoster } from '../core/duty';
import { EventFeed } from '../core/replies/event-feed';
import { TemplateResponder } from '../core/templates/template-responder';
import { ChatHolds } from '../core/replies/chat-holds';
import { ReplyService } from '../core/replies/reply-service';
import { Settings } from '../core/settings';
import { EventBus } from '../core/events';
import { Importer } from '../core/import/importer';
import { InboxStore } from '../core/inbox/inbox-store';
import { ordersForClaude } from '../core/orders/orders-for-claude';
import { OrdersStore } from '../core/orders/orders-store';
import { UnusualOrders } from '../core/orders/unusual-orders';
import { ProductsStore } from '../core/orders/products-store';
import { Outbox } from '../core/outbox/outbox';
import { Finance } from '../core/finance/finance';
import { Overview } from '../core/stats/overview';
import type { OverviewSources } from '../core/stats/sources';
import { BankStore } from '../core/finance/bank-store';
import { SettlementReads } from '../core/finance/settlement-reads';
import { SettlementsStore } from '../core/finance/settlements-store';
import { Cases } from '../core/tracking/cases';
import { Receipts } from '../core/tracking/receipts';
import { ReturnsStore } from '../core/tracking/returns-store';
import { Tracking } from '../core/tracking/tracking';
import { Reconcile } from '../core/reconcile/reconcile';
import { reconcileRules } from '../core/reconcile/rules';
import { ReviewsStore } from '../core/reviews/reviews-store';
import { ChatSyncStore } from '../core/stats/chat-sync-store';
import { ShopSyncStore } from '../core/stats/shop-sync-store';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import { StoreSales } from '../core/store-sales/store-sales';
import { ConnectorHost } from './connectors/connector-host';
import { registerClaudeIpc } from './claude-ipc';
import { registerFinanceIpc } from './finance-ipc';
import { registerStoreSalesIpc } from './store-sales-ipc';
import { registerReconcileIpc } from './reconcile-ipc';
import { registerOrdersIpc, watchUnusualOrders } from './orders-ipc';
import { wireService, type ServiceWiring } from './service-ipc';
import { dataFolder } from './data-folder';
import { registerImportIpc } from './import-ipc';
import { DailyBackup } from './backup/daily-backup';
import { registerStockIpc } from './stock-ipc';
import { GoodsStore } from '../core/stock/goods-store';
import { keepStock } from '../core/stock/keeper';
import { LinksStore } from '../core/stock/links-store';
import { Stock } from '../core/stock/stock';
import { CashBook } from '../core/cash/cash-book';
import { CostPricesStore } from '../core/finance/cost-prices-store';
import { Counts } from '../core/stock/counts';
import { Returns } from '../core/stock/returns';
import { Parties } from '../core/trade/parties';
import { Purchases } from '../core/trade/purchases';
import { PHOTO_KINDS, ReturnPhotos } from './return-photos';
import { registerTrackIpc } from './track-ipc';
import { vi } from '../renderer/i18n/vi';
import { registerTradeIpc } from './trade-ipc';
import { goodsToSell } from '../core/stock/to-sell';
import { stockPage } from '../core/stock/stock-page';
import { Transfer } from '../core/stock/transfer';
import { registerBackupIpc } from './backup-ipc';
import { registerExportIpc } from './export-ipc';
import { printPdf } from './export/print-pdf';
import { registerIpc } from './ipc';
import { openKeychain } from './keychain';
import { DownloadRegistry } from './browser/downloads';
import { FAKE_SELLER_SCHEME } from './browser/fake-site';
import { NetworkWatch } from './host-signals';
import { createLogger } from './logger';
import { McpHost, resolveMcpPort } from './mcp-host';
import type { TelegramHost } from './telegram-host';
import { wireTelegram } from './telegram-wiring';
import { wireAutopilot } from './autopilot-wiring';
import { appMenuTemplate } from './menu';
import { alertSources } from '../core/owner-alerts/sources';
import { claudeSource } from '../core/owner-alerts/claude-source';
import { openAlerts } from '../core/owner-alerts/open-alerts';
import type { OwnerAlerts } from '../core/owner-alerts/owner-alerts';
import { macNotifications, wireOwnerAlerts } from './owner-alerts';
import { SafeStorageSecretStore } from './secrets-safe-storage';
import { ElectronViewHost } from './shops/electron-view-host';
import { CHANNELS } from '../shared/ipc';
import { wireSapo, type SapoWiring } from './sapo/wiring';
import { wireShopManager, type ShopManagerWiring } from './shopmanager/wiring';
import { scheduleDailyDigest } from './digest/daily-digest-job';
import { composeRolloutDigest } from './digest/compose-digest';
import { RunsStore } from '../autopilot/runs-store';
import { estimateUsd } from '../autopilot/pricing';
import { ShopManager } from './shops/shop-manager';
import { connectorFor } from '../connectors/registry';
import { registerFeedbackIpc } from './feedback/feedback-ipc';
import { postIssue } from './feedback/gh';
import { buildInfo } from './update/build-info';
import { wireUpdate } from './update/wiring';
import { workHold } from './update/work-hold';
import { chromeUserAgent } from './shops/user-agent';
import { PHOTO_SCHEME, servePhoto } from './photos/photo-server';
import { chatProbeHook, combineHooks, reconHook, reconOn } from './recon/wiring';
import { browserEndpoint, connectCdp, watchShopeeSharedWorkers } from './recon/shared-workers';

const userData = dataFolder({ appData: app.getPath('appData'), packaged: app.isPackaged, override: process.env.SHOPDESK_USER_DATA });
if (userData) app.setPath('userData', userData);
// Recon only (dev, SHOPDESK_RECON_DIR): a DevTools port on 127.0.0.1, random, to reach Shopee's chat worker.
if (reconOn(process.env, app.isPackaged)) app.commandLine.appendSwitch('remote-debugging-port', '0');

/** Somebody is at the Mac if they touched it in the last ten minutes. */
const ATTENDED_S = 600;

// The fake platform's site behaves like a real https origin (links, pop-ups, downloads).
protocol.registerSchemesAsPrivileged([
  { scheme: FAKE_SELLER_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  // Chat photos, for the app's own window only: shop pages live in other sessions, where this scheme does nothing.
  { scheme: PHOTO_SCHEME, privileges: { standard: true, secure: true } },
]);

// One ShopDesk per data folder: a second launch focuses the first window and does nothing else
// (it must not open the database or load shop sessions a second time).
let appWindow: BrowserWindow | null = null;
const isPrimaryInstance = app.requestSingleInstanceLock();
if (!isPrimaryInstance) app.quit();
const bringForward = () => {
  const win = appWindow; // not getAllWindows(): that includes the hidden pages that type replies
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
};
app.on('second-instance', bringForward);

// Tests open many windows while someone is using the Mac: they must not take the keyboard from them.
const inBackground = !app.isPackaged && process.env.SHOPDESK_BACKGROUND === '1';
if (inBackground && process.platform === 'darwin') app.setActivationPolicy('accessory');

const ESCALATION_MAX_AGE_MS = 12 * 3_600_000;

let manager: ShopManager | null = null;
let mcp: McpHost | null = null;
let telegram: TelegramHost | null = null;
let autopilot: ReturnType<typeof wireAutopilot> | null = null;
let viewHost: ElectronViewHost | null = null;
let sapo: SapoWiring | null = null;
let shopManagerEngine: ShopManagerWiring | null = null;
let stopDigest: (() => void) | null = null;
let service: ServiceWiring | null = null;
let ownerAlerts: OwnerAlerts | null = null;
let update: ReturnType<typeof wireUpdate> | null = null;
let backup: DailyBackup | null = null;

const createWindow = () => {
  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1040,
    minHeight: 640,
    backgroundColor: '#e3eaf4', // table: no white flash before the first paint
    title: 'ShopDesk',
    show: !inBackground,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  if (inBackground) mainWindow.showInactive();

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    lockToAppUrl(mainWindow.webContents, MAIN_WINDOW_VITE_DEV_SERVER_URL);
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    const file = path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`);
    lockToAppUrl(mainWindow.webContents, pathToFileURL(file).href);
    mainWindow.loadFile(file);
  }
  return mainWindow;
};

// Proxy authentication: answer only for the shop whose partition asked (spec §6.1).
app.on('login', (event, webContents, _details, authInfo, callback) => {
  if (!authInfo.isProxy || !webContents || !viewHost || !manager) return;
  const partition = viewHost.partitionOf(webContents);
  const creds = partition ? manager.proxyCredentialsFor(partition) : null;
  if (!creds) return;
  event.preventDefault();
  callback(creds.username, creds.password);
});

app.whenReady().then(async () => {
  if (!isPrimaryInstance) return;
  const log = createLogger(app.getPath('userData'));
  log.info({ version: app.getVersion() }, 'ShopDesk starting');
  // Before any window or shop session: see openKeychain.
  await openKeychain({
    ask: () => safeStorage.isEncryptionAvailable(),
    network: () => session.defaultSession.getCacheSize(),
    log: (msg, details) => log.info(details ?? {}, msg),
  });
  // The host must keep receiving messages: never let macOS suspend the app (spec §6.9).
  powerSaveBlocker.start('prevent-app-suspension');
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true });
  // The installed app has its icon from forge.config.mts; pnpm start would show Electron's.
  if (!app.isPackaged && !inBackground) app.dock?.setIcon(path.join(app.getAppPath(), 'assets/icon.png'));

  const db = openDb(path.join(app.getPath('userData'), 'shopdesk.sqlite'));
  const bus = new EventBus();
  const window = createWindow();
  appWindow = window;
  // Hidden pages that type replies are windows too, so 'window-all-closed' alone would leave ShopDesk
  // running with nothing on screen.
  window.on('closed', () => app.quit());
  const downloads = new DownloadRegistry();
  const recon = reconHook({ env: process.env, packaged: app.isPackaged, info: (m) => log.info(m) });
  if (recon) {
    void browserEndpoint(app.getPath('userData'))
      .then(connectCdp)
      .then((cdp) => watchShopeeSharedWorkers(cdp, recon.write))
      .catch((e: unknown) => log.warn({ error: String(e) }, 'recon: shared workers not recorded'));
  }
  viewHost = new ElectronViewHost(window, {
    onNavState: (state) => bus.emit({ type: 'browser.state', state }),
    onBlankPage: (shopId) => manager?.leaveBlankPage(shopId),
    // SHOPDESK_DOWNLOAD_DIR is for e2e tests only.
    downloads: { dir: process.env.SHOPDESK_DOWNLOAD_DIR ?? app.getPath('downloads'), registry: downloads, onDone: (e) => bus.emit(e) },
    onShopWebContents: combineHooks(
      recon?.hook,
      chatProbeHook({ env: process.env, packaged: app.isPackaged, dir: path.resolve(process.env.SHOPDESK_CHAT_PROBE_DIR ?? 'spikes/shopee-recon/captures'), info: (m) => log.info(m) }),
    ),
  });
  const repo = new ShopsRepo(db);
  const audit = new AuditLog(db, (shopId) => repo.platformOf(shopId));
  const inbox = new InboxStore(db);
  const photoHost = viewHost;
  protocol.handle(PHOTO_SCHEME, (req) => servePhoto(req.url, { messageMedia: (id) => inbox.messageMedia(id), fetchAs: (shopId, url) => photoHost.fetchAs(shopId, url) }));
  const outbox = new Outbox({ db, inbox, bus, audit, platformOf: (id) => repo.get(id)?.platform ?? null });
  outbox.failInterrupted();
  const holds = new ChatHolds({ bus, inbox, outbox });
  const orders = new OrdersStore(db);
  const products = new ProductsStore(db);
  const reviews = new ReviewsStore(db);
  const secrets = new SafeStorageSecretStore(db, safeStorage);
  // Shopee/TikTok through AutoShopee ShopManager's MCP (docs/2026-12-13-chat-autopilot-discovery.md).
  // Dry run unless shopmanager.local.json says otherwise. Telegram is wired later, so alerts bind late.
  let alertOwner: (text: string) => void = () => {};
  const settings = new Settings(db, bus);
  const sm = wireShopManager({
    userDataDir: app.getPath('userData'),
    homeDir: app.getPath('home'),
    secrets,
    settings,
    repo,
    audit,
    adopt: (shop) => manager?.adoptExternalShop(shop) ?? Promise.resolve(),
    alert: (text) => alertOwner(text),
    log: (msg, details) => log.info(details ?? {}, msg),
  });
  shopManagerEngine = sm;
  // Sapo inbox via the Chrome extension (docs/sapo-layout.md). With ShopManager on, Sapo only detects.
  sapo = wireSapo({
    userDataDir: app.getPath('userData'),
    secrets,
    repo,
    audit,
    adopt: (shop) => manager?.adoptExternalShop(shop) ?? Promise.resolve(),
    log: (msg, details) => log.info(details ?? {}, msg),
    detectOnly: sm.config.enabled ? (d) => sm.route(d) : undefined,
  });
  const sapoWiring = sapo;
  const sync = new ShopSyncStore(db);
  const chats = new ChatSyncStore(db);
  const returnsStore = new ReturnsStore(db);
  const connectors = new ConnectorHost({
    isOnline: () => net.isOnline(),
    repo,
    connectorFor: (shop) => {
      const other = sm.connectorFor(shop);
      // TikTok's orders are ShopDesk's own reading; the rest of the shop still comes from ShopManager.
      if (other && shop.platform !== 'tiktok') return other;
      const viaSapo = other ? null : sapoWiring.connectorFor(shop);
      if (viaSapo) return viaSapo;
      return connectorFor(shop.platform, { other, reads: sm.readsFor(shop), demoOrders: process.env.SHOPDESK_DEMO_ORDERS === '1', demoReturns: process.env.SHOPDESK_DEMO_RETURNS === '1', log: (msg, details) => log.info({ shopId: shop.id, ...details }, msg) });
    },
    inbox,
    outbox,
    orders,
    products,
    settlements: new SettlementReads(db),
    returns: returnsStore,
    reviews,
    sync,
    chats,
    bus,
    holds,
    views: viewHost,
    log: (msg, details) => log.info(details ?? {}, msg),
    fastPacing: process.env.SHOPDESK_FAST_PACING === '1',
  });
  const escalations = new EscalationsStore(db, inbox);
  const handbooks = new HandbookStore(db);
  handbooks.ensureDefaults(globalHandbook, { shopee: shopeeHandbook, tiktok: tiktokHandbook, lazada: lazadaHandbook });
  const answers = new AnswersStore(db);
  const replies = new ReplyService({ inbox, escalations, handbooks, settings, orders, answers, audit, bus, shopOf: (id) => repo.get(id), send: (req) => connectors.send(req), outbox, holds });
  // Quick replies run first (they listen by event type); the feed then skips what they answered.
  const templates = new TemplateResponder(bus, { inbox, escalations, orders, replies, audit, shopOf: (id) => repo.get(id), pendingCount: (id) => outbox.pendingCount(id) });
  const feed = new EventFeed(bus, { inbox, escalations, skipBuyerMessage: (id) => templates.handled(id), outbox, holds });
  const roster = new DutyRoster(settings, bus);
  mcp = new McpHost({
    secrets,
    deps: { shops: repo, inbox, orders: ordersForClaude(orders), products, handbooks, escalations, settings, replies, feed, duty: roster },
    port: resolveMcpPort(process.env.SHOPDESK_MCP_PORT, settings.get('mcp.port')),
    log: (msg) => log.info(msg),
  });
  // Escalations nobody answered expire after 12 h; nothing is sent (spec §6.4).
  replies.expireStale(ESCALATION_MAX_AGE_MS);
  setInterval(() => replies.expireStale(ESCALATION_MAX_AGE_MS), 60_000);
  replies.sendDueHolding();
  setInterval(() => replies.sendDueHolding(), 30_000);
  manager = new ShopManager({
    repo,
    bus,
    audit,
    secrets,
    views: viewHost,
    userAgent: chromeUserAgent(app.userAgentFallback, app.getName()),
    onShopReady: (shop) => connectors.attach(shop),
    onShopRemoved: (shopId) => connectors.detach(shopId),
  });
  const finance = new Finance(db);
  const unusual = new UnusualOrders({ db, settings, bus, audit });
  const goods = new GoodsStore(db);
  const links = new LinksStore(db);
  const stock = new Stock({ db, settings, goods, links });
  const cash = new CashBook(db);
  const parties = new Parties(db, cash);
  const returns = new Returns(db, stock);
  const readStock = () => stockPage({ db, goods, links, stock }, Date.now());
  // `service` and `ownerAlerts` are wired further down, before the window can ask for anything.
  const overviewSources: OverviewSources = {
    finance,
    service: { replies: (scope) => service!.source.replies(scope), ratings: (scope) => service!.source.ratings(scope) },
    unusualOrders: () => unusual.unusualCount(),
    waitingTooLong: () => service!.waitingTooLong(),
    badlyRatedProducts: () => service!.badlyRatedProducts(),
    business: () => {
      const page = readStock();
      const toFollow = tracking.todo();
      const toAnswer = toFollow.filter((o) => o.replyBy !== null).length;
      return { listingsToChange: page.toChange.length, notFromStock: page.unknown.length + page.toCheck.length, returnsToReceive: returns.waiting().length, returnsToAnswer: toAnswer, ordersToCheck: toFollow.length - toAnswer };
    },
    alerts: () => openAlerts(ownerAlerts!.open()),
  };
  const overview = new Overview(db, undefined, overviewSources);
  registerIpc(ipcMain, manager, bus, {
    send: (channel, payload) => {
      if (!window.isDestroyed()) window.webContents.send(channel, payload);
    },
    setContentBounds: (b) => viewHost?.setContentBounds(b),
  }, { inbox, host: connectors, replies, holds, downloads, showItemInFolder: (p) => shell.showItemInFolder(p), openPath: (p) => shell.openPath(p), orders, products, overview, sync, reviews });
  ipcMain.handle(CHANNELS.shopManagerStatus, () => sm.status());
  ipcMain.handle(CHANNELS.sapoInfo, () => ({ enabled: sapoWiring.config.enabled, port: sapoWiring.config.port, dryRun: sapoWiring.config.dryRun, token: sapoWiring.token() }));
  registerFinanceIpc(ipcMain, { db, finance, audit });
  keepStock(bus, stock, { onError: (e) => log.error({ error: String(e) }, 'stock not settled') });
  registerStockIpc(ipcMain, {
    db,
    goods,
    links,
    stock,
    transfer: new Transfer({ db, goods, links, stock, parties, audit, bus }),
    audit,
    bus,
    choosePath: async () => {
      const r = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
  });
  const openPdf = async (name: string, page: string) => {
    // In a folder of its own that macOS clears: the owner saves what is worth keeping.
    const file = path.join(await mkdtemp(path.join(app.getPath('temp'), 'shopdesk-')), name);
    await writeFile(file, await printPdf(page), { mode: 0o600 });
    const problem = await shell.openPath(file);
    if (problem) throw new Error(problem);
  };
  const storeSales = new StoreSales({ db, repo, orders, products, audit, bus, cash, parties, warehouse: () => goodsToSell(readStock()) });
  registerStoreSalesIpc(ipcMain, storeSales);
  registerTradeIpc(ipcMain, { db, parties, returns, cash, audit, bus, store: storeSales, counts: new Counts(db, stock), purchases: new Purchases({ db, goods, stock, parties, prices: new CostPricesStore(db) }), openPdf });
  registerOrdersIpc(ipcMain, { orders, unusual });
  watchUnusualOrders(bus, unusual, { onError: (e) => log.error({ error: String(e) }, 'unusual orders not checked') });
  registerImportIpc(ipcMain, {
    importer: new Importer({ db, bus, audit }),
    choosePath: async () => {
      const r = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Excel, CSV', extensions: ['xlsx', 'csv', 'txt'] }] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
  });
  registerClaudeIpc(ipcMain, { escalations, handbooks, replies, settings, audit, inbox, orders, shops: repo, answers, mcp });
  const settlements = new SettlementsStore(db);
  const bank = new BankStore(db);
  const reconcile = new Reconcile({ db, settlements, bank, rules: () => reconcileRules(settings) });
  registerReconcileIpc(ipcMain, { db, reconcile, settlements, bank, settings, audit });
  const receipts = new Receipts(db, returns);
  // Declared after what reads it: nothing asks before the window is there.
  const tracking = new Tracking({ db, returns: returnsStore, settlements, reconcile, receipts, cases: new Cases(db), rules: () => reconcileRules(settings), canRead: (platform) => platform === 'shopee' || platform === 'fake' });
  registerTrackIpc(ipcMain, {
    db,
    tracking,
    receipts,
    photos: new ReturnPhotos(path.join(app.getPath('userData'), 'return-photos')),
    audit,
    bus,
    choosePhotos: async () => {
      const r = await dialog.showOpenDialog(window, { properties: ['openFile', 'multiSelections'], filters: [{ name: vi.track.sheet.photoFiles, extensions: PHOTO_KINDS }] });
      return r.canceled ? [] : r.filePaths;
    },
    openFolder: async (folder) => {
      const problem = await shell.openPath(folder);
      if (problem) throw new Error(problem);
    },
  });
  registerExportIpc(ipcMain, {
    db,
    finance,
    overview,
    orders,
    reviews,
    reconcile,
    sync,
    audit,
    shops: () => manager!.list(),
    choosePath: async (suggested, format) => {
      const r = await dialog.showSaveDialog(window, { defaultPath: path.join(app.getPath('documents'), suggested), filters: [{ name: format === 'pdf' ? 'PDF' : 'Excel', extensions: [format] }] });
      return r.canceled || !r.filePath ? null : r.filePath;
    },
    printPdf,
    showItemInFolder: (p) => shell.showItemInFolder(p),
  });
  service = wireService({
    db,
    ipc: ipcMain,
    bus,
    audit,
    settings,
    repo,
    inbox,
    reviews,
    chats,
  });
  const tg = wireTelegram({ db, ipc: ipcMain, secrets, bus, audit, replies, escalations, inbox, orders, shops: repo, handbooks, settings, feed, roster, log: (msg) => log.info(msg) });
  telegram = tg.host;
  alertOwner = (text) => void tg.notifier.alert(text);
  autopilot = wireAutopilot({ db, ipc: ipcMain, secrets, bus, audit, roster, replies, outbox, holds, escalations, inbox, orders, products, shops: repo, handbooks, settings, log: (msg) => log.info(msg) });
  const pilot = autopilot;
  const runs = new RunsStore(db);
  ownerAlerts = wireOwnerAlerts({
    db,
    bus,
    settings,
    overview,
    sources: [
      ...alertSources({ db, bus, inbox, escalations, holds, shops: repo, waiting: () => service!.checkWaiting(), badlyRated: () => service!.badlyRated(), toFollow: () => tracking.todo(), stock: readStock, offline: () => !net.isOnline(), attended: () => powerMonitor.getSystemIdleTime() < ATTENDED_S }),
      claudeSource({
        bus,
        settings,
        shops: repo,
        roster,
        duty: () => ({ onDuty: feed.onDuty(), lastActivityAt: feed.lastActivityAt() }),
        autopilot: () => {
          const { enabled, keyState } = pilot.host.status();
          return { enabled, keyInvalid: keyState === 'invalid' };
        },
        workedSince: (iso) => runs.workedSince(iso),
      }),
    ],
    shopName: (id) => repo.get(id)?.displayName ?? 'ShopDesk',
    platformOf: (id) => repo.platformOf(id),
    show: macNotifications({
      bus,
      create: (text) => new Notification(text),
      // Tests must not take the keyboard from whoever is using the Mac.
      bringForward: () => {
        if (!inBackground) bringForward();
      },
      onError: (e) => log.error({ error: String(e) }, 'notification not shown'),
    }),
    onError: (e) => log.error({ error: String(e) }, 'owner alerts'),
  });
  const work = workHold({
    claude: { stop: () => pilot.stop(), idle: () => pilot.autopilot.idle(), start: () => pilot.start() },
    sending: { hold: () => connectors.holdSending(), resume: () => connectors.resumeSending() },
  });
  update = wireUpdate({
    ipc: ipcMain,
    bus,
    db,
    settings,
    userDataDir: app.getPath('userData'),
    build: buildInfo(),
    packaged: app.isPackaged,
    inApplications: () => app.isInApplicationsFolder(),
    resourcesDir: process.resourcesPath,
    execPath: process.execPath,
    holdWork: work.hold,
    resumeWork: work.resume,
    quit: () => {
      viewHost?.closeExtraWindows();
      app.quit();
      // The new version waits for this process to end; a page that refuses to close must not stop it.
      setTimeout(() => app.exit(0), 10_000);
    },
    log: (msg, details) => log.info(details ?? {}, msg),
    fake: app.isPackaged ? undefined : process.env.SHOPDESK_FAKE_UPDATE,
  });
  backup = new DailyBackup({ db, settings, fallbackDir: path.join(app.getPath('userData'), 'daily-backups'), log: (msg, details) => log.warn(details ?? {}, msg) });
  registerBackupIpc(ipcMain, {
    backup,
    chooseFolder: async () => {
      const r = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    showItemInFolder: (p) => shell.showItemInFolder(p),
  });
  registerFeedbackIpc(ipcMain, {
    context: { commit: buildInfo().commit, macos: process.getSystemVersion() },
    // SHOPDESK_GH is for e2e tests only: a stand-in, so that tests never post a real issue.
    post: (issue) => postIssue(issue, { gh: app.isPackaged ? undefined : process.env.SHOPDESK_GH }),
    audit,
    openExternal: (url) => shell.openExternal(url),
    log: (msg, details) => log.info(details ?? {}, msg),
  });
  // Host alerts to the owner's phone: about to sleep, and network back after an outage.
  powerMonitor.on('suspend', () => void tg.notifier.host('suspending'));
  powerMonitor.on('resume', () => void connectors.catchUp());
  const network = new NetworkWatch({
    isOnline: () => net.isOnline(),
    onBack: (since) => {
      void tg.notifier.host('online_again', since);
      void connectors.catchUp();
    },
  });
  setInterval(() => network.check(), 30_000);
  // Menu actions target the focused pop-up window, else the visible shop's page; never the app UI.
  const target = () => {
    const focused = BrowserWindow.getFocusedWindow();
    if (focused && focused !== window) return focused.webContents;
    const shopId = manager?.visibleShopId();
    return shopId ? (viewHost?.workspaceContents(shopId) ?? null) : null;
  };
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      appMenuTemplate(
        {
          print: () => target()?.print({}),
          back: () => {
            const wc = target();
            if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
          },
          forward: () => {
            const wc = target();
            if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
          },
          reloadShop: () => {
            const wc = target();
            const shopId = manager?.visibleShopId();
            // The shop's own page knows what to do when it is empty or failed to load.
            if (shopId && wc && wc === viewHost?.workspaceContents(shopId)) manager?.navigate(shopId, { kind: 'reload' });
            else wc?.reload();
          },
          closePopup: () => {
            const focused = BrowserWindow.getFocusedWindow();
            if (focused && focused !== window) focused.close();
          },
        },
        { devTools: !app.isPackaged },
      ),
    ),
  );

  await mcp.start();
  await sapo.start().catch((e: unknown) => log.error({ error: String(e) }, 'sapo bridge failed to start'));
  void telegram.start(); // never delays the shops: a slow or unreachable Telegram only shows in Settings
  await manager.start();
  await sm.start().catch((e: unknown) => log.error({ error: String(e) }, 'shopmanager engine failed to start'));
  autopilot.start();
  ownerAlerts.start();
  update.start();
  backup.start();
  // The evening digest for shops in Chạy thử or Duyệt hết (phase 7).
  stopDigest = scheduleDailyDigest({
    compose: composeRolloutDigest({
      db,
      repo,
      shopManager: () => sm.config,
      claude: (since) => {
        const s = runs.summarySince(since);
        return { runs: s.runs, usd: estimateUsd(s.usageByModel) };
      },
    }),
    send: (text) => alertOwner(text),
    audit: (action, details) => audit.record({ actor: 'system', action, details }),
  });
});

app.on('will-quit', () => {
  update?.stop();
  backup?.stop();
  void mcp?.stop();
  void sapo?.stop();
  void shopManagerEngine?.stop();
  stopDigest?.();
  ownerAlerts?.stop();
  void telegram?.stop();
  autopilot?.stop();
});

app.on('window-all-closed', () => {
  app.quit();
});
