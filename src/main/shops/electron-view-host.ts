import { app, session, WebContentsView, type BaseWindow, type Rectangle, type WebContents } from 'electron';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { NavCommand, NavState } from '../../core/browser';
import type { Shop } from '../../core/domain';
import type { PageHandle } from '../../connectors/types';
import { FAKE_SELLER_SCHEME, fakeSiteResponse } from '../browser/fake-site';
import type { ViewHost } from './view-host';

const errorPage = (url: string, reason: string) =>
  `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html lang="vi"><meta charset="utf-8"><body style="font-family:-apple-system,sans-serif;padding:40px;color:#333">
  <h2>Không tải được trang</h2><p>${reason.replace(/[<>&]/g, '')}</p><p style="color:#888;font-size:13px">${url.replace(/[<>&]/g, '')}</p>
  <p>Kiểm tra kết nối mạng hoặc proxy của shop này.</p></body></html>`)}`;

interface ShopViews {
  partition: string;
  workspace: WebContentsView;
  worker: WebContentsView;
}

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

  constructor(
    private readonly window: BaseWindow,
    private readonly onNavState: (s: NavState) => void = () => {},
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

    const make = () =>
      new WebContentsView({
        webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
      });
    const workspace = make();
    const worker = make();
    for (const v of [workspace, worker]) {
      this.partitionByWebContents.set(v.webContents.id, shop.partition);
      v.webContents.setWindowOpenHandler(({ url }) => {
        void v.webContents.loadURL(url);
        return { action: 'deny' };
      });
    }
    workspace.webContents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (isMainFrame && code !== -3 /* aborted */) void workspace.webContents.loadURL(errorPage(url, desc));
    });
    const report = () => {
      const state = this.navState(shop.id);
      if (state) this.onNavState(state);
    };
    for (const ev of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading', 'page-title-updated'] as const) {
      workspace.webContents.on(ev as 'did-navigate', report);
    }
    this.views.set(shop.id, { partition: shop.partition, workspace, worker });
  }

  navigate(shopId: string, cmd: NavCommand, homeUrl: string): void {
    const wc = this.views.get(shopId)?.workspace.webContents;
    if (!wc) throw new Error(`no views for shop ${shopId}`);
    const history = wc.navigationHistory;
    switch (cmd.kind) {
      case 'back':
        if (history.canGoBack()) history.goBack();
        return;
      case 'forward':
        if (history.canGoForward()) history.goForward();
        return;
      case 'reload':
        wc.reload();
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
      this.window.contentView.addChildView(next.workspace);
      next.workspace.setBounds(this.bounds);
    }
  }

  async destroyShopViews(shopId: string): Promise<void> {
    const v = this.views.get(shopId);
    if (!v) return;
    if (this.visible === shopId) this.show(null);
    for (const view of [v.workspace, v.worker]) {
      this.partitionByWebContents.delete(view.webContents.id);
      view.webContents.close();
    }
    this.views.delete(shopId);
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
    const wc = v.worker.webContents;
    return {
      executeJavaScript: <T>(code: string) => wc.executeJavaScript(code) as Promise<T>,
      url: () => wc.getURL(),
      loadURL: (url: string) => wc.loadURL(url),
    };
  }

  async loadWorkspace(shopId: string, url: string): Promise<void> {
    const v = this.views.get(shopId);
    if (!v) throw new Error(`no views for shop ${shopId}`);
    // Do not await: a slow or failing site must not block the app (did-fail-load shows an error page).
    v.workspace.webContents.loadURL(url).catch(() => undefined);
  }
}
