import type { NavCommand, NavState } from '../../core/browser';
import type { Shop } from '../../core/domain';
import type { ClosablePage, InputPage, PageHandle } from '../../connectors/types';

/** Owns the Electron views for each shop. Injected into ShopManager so it can be unit-tested. */
export interface ViewHost {
  createShopViews(shop: Shop, opts: { userAgent: string; proxyRules: string | null }): Promise<void>;
  show(shopId: string | null): void;
  destroyShopViews(shopId: string): Promise<void>;
  clearPartition(partition: string): Promise<void>;
  workerPage(shopId: string): PageHandle;
  /** The page the owner works in, only to look at. */
  workspacePage?(shopId: string): Pick<PageHandle, 'url' | 'executeJavaScript'>;
  /** The shop's hidden sender page, created on first use (Shopee sends; Phase 10). */
  senderPage?(shopId: string): InputPage;
  /** A new hidden page for reading the shop's orders; the caller closes it. */
  ordersPage?(shopId: string): ClosablePage;
  loadWorkspace(shopId: string, url: string): Promise<void>;
  /** Drive the shop's workspace like a browser tab; `go` URLs are already validated. */
  navigate(shopId: string, cmd: NavCommand, homeUrl: string): void;
  navState(shopId: string): NavState | null;
}
