import { app, session, WebContentsView, type BaseWindow, BrowserWindow, type Rectangle, type Session, type WebContents } from 'electron';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { NavCommand, NavState } from '../../core/browser';
import type { Shop } from '../../core/domain';
import type { ClosablePage, InputPage, PageHandle } from '../../connectors/types';
import { FAKE_SELLER_SCHEME, fakeSiteResponse } from '../browser/fake-site';
import { uniqueDownloadPath, type DownloadRegistry } from '../browser/downloads';
import { isBlankPage } from '../browser/last-page';
import { popupAction, type PopupSource } from '../browser/popup-policy';
import type { AppEvent } from '../../core/events';
import type { ViewHost } from './view-host';

const errorPage = (url: string, reason: string) =>
  `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html lang="vi"><meta charset="utf-8"><body style="font-family:-apple-system,sans-serif;padding:40px;color:#333">
  <h2>Không tải được trang</h2><p>${reason.replace(/[<>&]/g, '')}</p><p style="color:#888;font-size:13px">${url.replace(/[<>&]/g, '')}</p>
  <p>Kiểm tra kết nối mạng hoặc proxy của shop này.</p></body></html>`)}`;

interface ShopViews {
  partition: string;
  workspace: WebContentsView;
  worker: WebContentsView;
  /** Hidden page for sends that must go through the platform's own page (Shopee); made on first use. */
  sender?: BrowserWindow;
  /** Hidden page that reads the order list, while it is open. */
  orders?: BrowserWindow;
  session: Session;
  shop: Shop;
  popups: Set<BrowserWindow>;
  /** Sent away from an empty page, and nothing has arrived since. */
  rescued: boolean;
  /** The address behind the "Không tải được trang" page. */
  failedUrl: string | null;
}

const SAFE_PREFS = { sandbox: true, contextIsolation: true, nodeIntegration: false } as const;
const PHOTO_TIMEOUT_MS = 20_000;
const HIDDEN_SIZE = { width: 1280, height: 800 };

/**
 * Two WebContentsViews per shop on the shop's own persistent partition (spec §6.1):
 * the workspace (shown to the human) and the worker (never attached; driven by connectors later).
 * Shop views get no preload and no IPC.
 */
export class ElectronViewHost implements ViewHost {
  private readonly views = new Map<string, ShopViews>();
  private readonly partitionByWebContents = new Map<number, string>();
  private visible: string | null = null;
  private bounds: Rectangle = { x: 0, y: 0, width: 0, height: 0 };

  private readonly sessionsWithDownloads = new WeakSet<Session>();
  private readonly reservedDownloads = new Set<string>();

  constructor(
    private readonly window: BaseWindow,
    private readonly opts: {
      onNavState?: (s: NavState) => void;
      /** The shop's workspace has no page: it went to about:blank, or its first page never arrived. */
      onBlankPage?: (shopId: string) => void;
      downloads?: { dir: string; registry: DownloadRegistry; onDone: (e: Extract<AppEvent, { type: 'download.done' }>) => void };
      /** Every page a shop opens: its workspace, its worker and each pop-up (the dev-only recon recorder). */
      onShopWebContents?: (shop: Shop, wc: WebContents, label: string) => void;
    } = {},
  ) {}

  /** Area of the main window reserved for the shop workspace (sent by the renderer). */
  setContentBounds(bounds: Rectangle): void {
    this.bounds = bounds;
    if (this.visible) this.views.get(this.visible)?.workspace.setBounds(bounds);
  }

  /** Partition owning a WebContents, used to answer proxy auth for the right shop only. */
  partitionOf(wc: WebContents): string | null {
    return this.partitionByWebContents.get(wc.id) ?? null;
  }

  /** Reads a public file over the shop's own connection (its proxy), without its cookies. Null when the shop is not loaded. */
  async fetchAs(shopId: string, url: string): Promise<Response | null> {
    const ses = this.views.get(shopId)?.session;
    return ses ? ses.fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS) }) : null;
  }

  async createShopViews(shop: Shop, opts: { userAgent: string; proxyRules: string | null }): Promise<void> {
    if (this.views.has(shop.id)) return;
    const ses = session.fromPartition(shop.partition);
    ses.setUserAgent(opts.userAgent, 'vi-VN,vi');
    await ses.setProxy(opts.proxyRules ? { proxyRules: opts.proxyRules } : { mode: 'direct' });
    if (shop.platform === 'fake' && !ses.protocol.isProtocolHandled(FAKE_SELLER_SCHEME)) {
      ses.protocol.handle(FAKE_SELLER_SCHEME, (req) => {
        const r = fakeSiteResponse(req.url);
        return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.contentType, ...r.headers } });
      });
    }

    this.handleDownloads(shop, ses);
    // plugins: Chromium's PDF viewer, so shipping labels open instead of downloading.
    const make = () => new WebContentsView({ webPreferences: { session: ses, ...SAFE_PREFS, plugins: true, backgroundThrottling: false } });
    const workspace = make();
    const worker = make();
    const popups = new Set<BrowserWindow>();
    const views: ShopViews = { partition: shop.partition, workspace, worker, session: ses, shop, popups, rescued: false, failedUrl: null };
    this.partitionByWebContents.set(workspace.webContents.id, shop.partition);
    this.partitionByWebContents.set(worker.webContents.id, shop.partition);
    this.opts.onShopWebContents?.(shop, workspace.webContents, 'workspace');
    this.opts.onShopWebContents?.(shop, worker.webContents, 'worker');
    this.handlePopups(shop, ses, workspace.webContents, 'workspace', popups);
    this.handlePopups(shop, ses, worker.webContents, 'worker', popups);
    workspace.webContents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (!isMainFrame || code === -3 /* aborted */) return;
      views.failedUrl = url;
      void workspace.webContents.loadURL(errorPage(url, desc));
    });
    workspace.webContents.on('did-navigate', (_e, url) => {
      if (isBlankPage(url)) return this.leaveBlank(views);
      views.rescued = false;
      if (!url.startsWith('data:')) views.failedUrl = null;
    });
    // A load that was cut off, or turned into a download, says nothing but this: the address is still empty.
    workspace.webContents.on('did-stop-loading', () => {
      if (!views.rescued) this.leaveBlankIfIdle(views);
    });
    const report = () => {
      const state = this.navState(shop.id);
      if (state) this.opts.onNavState?.(state);
    };
    for (const ev of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading', 'page-title-updated'] as const) {
      workspace.webContents.on(ev as 'did-navigate', report);
    }
    this.views.set(shop.id, views);
    // The owner may have opened the shop before its page existed.
    if (this.visible === shop.id) this.attach(views);
  }

  private leaveBlank(v: ShopViews): void {
    v.rescued = true;
    this.opts.onBlankPage?.(v.shop.id);
  }

  private leaveBlankIfIdle(v: ShopViews): void {
    const wc = v.workspace.webContents;
    if (!wc.isDestroyed() && !wc.isLoading() && !v.failedUrl && isBlankPage(wc.getURL())) this.leaveBlank(v);
  }

  private attach(v: ShopViews): void {
    this.window.contentView.addChildView(v.workspace);
    v.workspace.setBounds(this.bounds);
  }

  /** Downloads (order exports, labels) go straight to the Downloads folder, never overwriting. */
  private handleDownloads(shop: Shop, ses: Session): void {
    const cfg = this.opts.downloads;
    if (!cfg || this.sessionsWithDownloads.has(ses)) return;
    this.sessionsWithDownloads.add(ses);
    ses.on('will-download', (_e, item) => {
      // Reserve the name too: two downloads of the same file can be in flight at once.
      const savePath = uniqueDownloadPath(cfg.dir, item.getFilename(), (p) => existsSync(p) || this.reservedDownloads.has(p));
      this.reservedDownloads.add(savePath);
      item.setSavePath(savePath); // synchronously: suppresses the save dialog
      item.once('done', (_ev, state) => {
        this.reservedDownloads.delete(savePath);
        const downloadId = cfg.registry.add(savePath);
        cfg.onDone({ type: 'download.done', shopId: shop.id, downloadId, filename: path.basename(savePath), state });
      });
    });
  }

  /**
   * Pop-ups and target=_blank open as real windows on the shop's session (same login, same proxy),
   * with window.opener intact. Recursive: pop-ups of pop-ups get the same treatment.
   */
  private handlePopups(shop: Shop, ses: Session, wc: WebContents, from: PopupSource, popups: Set<BrowserWindow>): void {
    wc.setWindowOpenHandler(({ url }) =>
      popupAction(url, from) === 'window'
        ? { action: 'allow', overrideBrowserWindowOptions: { width: 1100, height: 800, autoHideMenuBar: true, webPreferences: { session: ses, ...SAFE_PREFS, plugins: true } } }
        : { action: 'deny' },
    );
    wc.on('did-create-window', (win) => {
      const id = win.webContents.id;
      popups.add(win);
      this.partitionByWebContents.set(id, shop.partition);
      this.opts.onShopWebContents?.(shop, win.webContents, `popup-${id}`);
      win.setTitle(shop.displayName);
      win.webContents.on('page-title-updated', (e, title) => {
        e.preventDefault();
        win.setTitle(`${shop.displayName} — ${title}`);
      });
      win.on('closed', () => {
        popups.delete(win);
        this.partitionByWebContents.delete(id);
      });
      this.handlePopups(shop, ses, win.webContents, 'popup', popups);
    });
  }

  navigate(shopId: string, cmd: NavCommand, homeUrl: string): void {
    const v = this.views.get(shopId);
    if (!v) throw new Error(`no views for shop ${shopId}`);
    const wc = v.workspace.webContents;
    const history = wc.navigationHistory;
    switch (cmd.kind) {
      case 'back':
        if (history.canGoBack()) history.goBack();
        return;
      case 'forward':
        if (history.canGoForward()) history.goForward();
        return;
      case 'reload':
        // Loading an empty page or our own error page again would change nothing.
        if (v.failedUrl) wc.loadURL(v.failedUrl).catch(() => undefined);
        else if (isBlankPage(wc.getURL())) wc.loadURL(homeUrl).catch(() => undefined);
        else wc.reload();
        return;
      case 'stop':
        wc.stop();
        return;
      case 'home':
        wc.loadURL(homeUrl).catch(() => undefined);
        return;
      case 'go':
        wc.loadURL(cmd.url).catch(() => undefined);
        return;
    }
  }

  /** The shop's workspace page (menu actions such as print target it). */
  workspaceContents(shopId: string): WebContents | null {
    const wc = this.views.get(shopId)?.workspace.webContents;
    return wc && !wc.isDestroyed() ? wc : null;
  }

  navState(shopId: string): NavState | null {
    const wc = this.views.get(shopId)?.workspace.webContents;
    if (!wc || wc.isDestroyed()) return null;
    return {
      shopId,
      url: wc.getURL(),
      title: wc.getTitle(),
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      loading: wc.isLoading(),
    };
  }

  show(shopId: string | null): void {
    if (this.visible) {
      const prev = this.views.get(this.visible);
      if (prev) this.window.contentView.removeChildView(prev.workspace);
    }
    this.visible = shopId;
    const next = shopId ? this.views.get(shopId) : undefined;
    if (next) {
      this.attach(next);
      this.leaveBlankIfIdle(next);
    }
  }

  async destroyShopViews(shopId: string): Promise<void> {
    const v = this.views.get(shopId);
    if (!v) return;
    if (this.visible === shopId) this.show(null);
    for (const win of v.popups) win.destroy();
    for (const win of [v.sender, v.orders]) if (win && !win.isDestroyed()) win.destroy();
    for (const view of [v.workspace, v.worker]) {
      this.partitionByWebContents.delete(view.webContents.id);
      view.webContents.close();
    }
    this.views.delete(shopId);
  }

  /** Before quitting for an update: a pop-up asking "Leave site?" would keep ShopDesk open. */
  closeExtraWindows(): void {
    for (const v of this.views.values()) {
      for (const win of v.popups) win.destroy();
      for (const win of [v.sender, v.orders]) if (win && !win.isDestroyed()) win.destroy();
    }
  }

  async clearPartition(partition: string): Promise<void> {
    const ses = session.fromPartition(partition);
    await ses.clearStorageData();
    await ses.clearCache();
    const dir = path.join(app.getPath('userData'), 'Partitions', partition.replace(/^persist:/, ''));
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }

  workerPage(shopId: string): PageHandle {
    const v = this.views.get(shopId);
    if (!v) throw new Error(`no views for shop ${shopId}`);
    return this.pageOf(v.worker.webContents);
  }

  workspacePage(shopId: string): Pick<PageHandle, 'url' | 'executeJavaScript'> {
    const wc = this.workspaceContents(shopId);
    if (!wc) return { url: () => '', executeJavaScript: () => Promise.reject(new Error('the page is gone')) };
    const { url, executeJavaScript } = this.pageOf(wc);
    return { url, executeJavaScript };
  }

  senderPage(shopId: string): InputPage {
    const v = this.views.get(shopId);
    if (!v) throw new Error(`no views for shop ${shopId}`);
    // A crashed page never answers again; start over with a fresh one instead of failing every send.
    if (v.sender && !v.sender.isDestroyed() && v.sender.webContents.isCrashed()) v.sender.destroy();
    if (!v.sender || v.sender.isDestroyed()) {
      v.sender = this.hiddenWindow(v, 'sender');
    }
    const wc = v.sender.webContents;
    const base = this.pageOf(wc);
    return {
      ...base,
      click: async (x, y) => {
        const at = { x: Math.round(x), y: Math.round(y), button: 'left' as const, clickCount: 1 };
        wc.sendInputEvent({ type: 'mouseDown', ...at });
        wc.sendInputEvent({ type: 'mouseUp', ...at });
      },
      pressKey: async (key) => {
        if (key === 'SelectAll') {
          const mod = process.platform === 'darwin' ? 'meta' : 'control';
          wc.sendInputEvent({ type: 'keyDown', keyCode: 'A', modifiers: [mod] });
          wc.sendInputEvent({ type: 'keyUp', keyCode: 'A', modifiers: [mod] });
          return;
        }
        wc.sendInputEvent({ type: 'keyDown', keyCode: key === 'Enter' ? 'Return' : 'Backspace' });
        if (key === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' });
        wc.sendInputEvent({ type: 'keyUp', keyCode: key === 'Enter' ? 'Return' : 'Backspace' });
      },
      insertText: async (text) => wc.insertText(text),
    };
  }

  /** A window of its own, so reading orders never moves the chat page or a reply being typed. */
  ordersPage(shopId: string): ClosablePage {
    const v = this.views.get(shopId);
    if (!v) throw new Error(`no views for shop ${shopId}`);
    if (v.orders && !v.orders.isDestroyed()) v.orders.destroy();
    const win = this.hiddenWindow(v, 'orders');
    v.orders = win;
    return {
      ...this.pageOf(win.webContents),
      close: () => {
        if (!win.isDestroyed()) win.destroy();
      },
    };
  }

  /**
   * Shopee's Webchat only renders its chat list once the page paints frames, and Chromium paints
   * nothing for a page that is hidden, detached or outside a window, while a view inside the window
   * would cover ShopDesk. Offscreen rendering paints into memory instead: a laptop-sized page that
   * is "visible" to itself and never shown. Input still goes through trusted sendInputEvent.
   */
  private hiddenWindow(v: ShopViews, label: string): BrowserWindow {
    const win = new BrowserWindow({
      show: false,
      ...HIDDEN_SIZE,
      webPreferences: { session: v.session, ...SAFE_PREFS, offscreen: true, backgroundThrottling: false },
    });
    win.webContents.setFrameRate(10);
    const id = win.webContents.id;
    this.partitionByWebContents.set(id, v.partition);
    win.on('closed', () => this.partitionByWebContents.delete(id));
    this.opts.onShopWebContents?.(v.shop, win.webContents, label);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    return win;
  }

  private pageOf(wc: Electron.WebContents): PageHandle {
    return {
      executeJavaScript: <T>(code: string) => wc.executeJavaScript(code) as Promise<T>,
      url: () => wc.getURL(),
      loadURL: (url: string) => wc.loadURL(url),
      onDomReady: (cb: () => void) => {
        wc.on('dom-ready', cb);
        return () => {
          if (!wc.isDestroyed()) wc.off('dom-ready', cb);
        };
      },
    };
  }

  async loadWorkspace(shopId: string, url: string): Promise<void> {
    const v = this.views.get(shopId);
    if (!v) throw new Error(`no views for shop ${shopId}`);
    // Do not await: a slow or failing site must not block the app (did-fail-load shows an error page).
    v.workspace.webContents.loadURL(url).catch(() => undefined);
  }
}
