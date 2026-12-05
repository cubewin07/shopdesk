import type { NavCommand, NavState } from '../../core/browser';
import type { Shop } from '../../core/domain';
import type { PageHandle } from '../../connectors/types';

/** Owns the Electron views for each shop. Injected into ShopManager so it can be unit-tested. */
export interface ViewHost {
  createShopViews(shop: Shop, opts: { userAgent: string; proxyRules: string | null }): Promise<void>;
  show(shopId: string | null): void;
  destroyShopViews(shopId: string): Promise<void>;
  clearPartition(partition: string): Promise<void>;
  workerPage(shopId: string): PageHandle;
  loadWorkspace(shopId: string, url: string): Promise<void>;
  /** Drive the shop's workspace like a browser tab; `go` URLs are already validated. */
  navigate(shopId: string, cmd: NavCommand, homeUrl: string): void;
  navState(shopId: string): NavState | null;
}
