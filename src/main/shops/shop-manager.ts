import type { AuditLog } from '../../core/audit';
import type { NavCommand, NavState } from '../../core/browser';
import { canSend, hasDataConnector, NewShopInputSchema, stagePatch, type NewShopInput, type OnlineShop, type Shop, type ShopStage } from '../../core/domain';
import type { EventBus } from '../../core/events';
import { secretKeys, type SecretStore } from '../../core/secrets';
import type { ShopsRepo } from '../../core/store/shops-repo';
import { connectorFor } from '../../connectors/registry';
import { pageToReopen } from '../browser/last-page';
import type { ViewHost } from './view-host';

export interface ShopManagerDeps {
  repo: ShopsRepo;
  bus: EventBus;
  audit: AuditLog;
  secrets: SecretStore;
  views: ViewHost;
  userAgent: string;
  /** Called once a shop's views exist (connectors attach here). Failures are audited, never fatal. */
  onShopReady?: (shop: OnlineShop) => Promise<void>;
  /** Called first when a shop is removed, before its views and data go. */
  onShopRemoved?: (shopId: string) => Promise<void>;
}

/** The platform's seller page, for every shop: the owner works there, also in shops whose data comes through Sapo or ShopManager. */
const homeUrlFor = (shop: OnlineShop): string => connectorFor(shop.platform).urls.home;

const proxyRulesFor = (shop: OnlineShop): string | null => (shop.proxy ? `${shop.proxy.scheme}://${shop.proxy.host}:${shop.proxy.port}` : null);

/** Spec §6.1: one isolated, persistent session (and optional proxy) per shop. */
export class ShopManager {
  private visible: string | null = null;

  constructor(private readonly deps: ShopManagerDeps) {
    deps.bus.on('browser.state', ({ state }) => this.rememberPage(state));
  }

  async start(): Promise<void> {
    // Every page first: connecting a shop reads its chats, and the owner may open the next shop meanwhile.
    const opened: OnlineShop[] = [];
    for (const shop of this.deps.repo.list()) {
      try {
        await this.openViews(shop, this.deps.repo.lastPage(shop.id) ?? homeUrlFor(shop));
        opened.push(shop);
      } catch (e) {
        this.deps.audit.record({ actor: 'system', action: 'shop.ready_failed', shopId: shop.id, details: { error: String(e) } });
      }
    }
    for (const shop of opened) {
      // Removed while the shops before it connected.
      if (this.deps.repo.get(shop.id)) await this.ready(shop);
    }
  }

  /** What the app's own pages know of: the store too, which has no views. */
  list(): Shop[] {
    const store = this.deps.repo.store();
    return [...this.deps.repo.list(), ...(store ? [store] : [])];
  }

  async add(input: NewShopInput): Promise<OnlineShop> {
    const parsed = NewShopInputSchema.parse(input);
    const shop = this.deps.repo.create(parsed);
    try {
      if (parsed.proxy?.password) this.deps.secrets.set(secretKeys.proxyPassword(shop.id), parsed.proxy.password);
      await this.openViews(shop, connectorFor(shop.platform).urls.login);
    } catch (e) {
      this.deps.repo.purge(shop.id);
      this.deps.secrets.delete(secretKeys.proxyPassword(shop.id));
      throw e;
    }
    this.deps.bus.emit({ type: 'shop.added', shop });
    // In the background: opening the login page must not wait for a (possibly slow) backfill.
    void this.ready(shop);
    this.deps.audit.record({ actor: 'operator', action: 'shop.add', shopId: shop.id, details: { platform: shop.platform, name: shop.displayName } });
    return shop;
  }

  /** A Sapo page or ShopManager shop seen for the first time (the shop row already exists, in draft_only mode). */
  async adoptExternalShop(shop: OnlineShop): Promise<void> {
    await this.openViews(shop, homeUrlFor(shop));
    this.deps.bus.emit({ type: 'shop.added', shop });
    this.deps.audit.record({ actor: 'system', action: 'shop.add', shopId: shop.id, details: { platform: shop.platform, name: shop.displayName, source: shop.shopManagerId ? 'shopmanager' : 'sapo', mode: shop.mode } });
    await this.ready(shop);
  }

  async remove(shopId: string, opts: { deleteData: boolean }): Promise<void> {
    const shop = this.deps.repo.get(shopId);
    if (!shop) return;
    await this.deps.onShopRemoved?.(shopId);
    if (this.visible === shopId) this.show(null);
    await this.deps.views.destroyShopViews(shopId);
    await this.deps.views.clearPartition(shop.partition);
    this.deps.secrets.delete(secretKeys.proxyPassword(shopId));
    if (opts.deleteData) this.deps.repo.purge(shopId);
    else this.deps.repo.remove(shopId);
    this.deps.bus.emit({ type: 'shop.removed', shopId });
    this.deps.audit.record({ actor: 'operator', action: 'shop.remove', shopId, details: { deleteData: opts.deleteData } });
  }

  setMode(shopId: string, mode: Shop['mode']): OnlineShop {
    const current = this.deps.repo.get(shopId);
    // Nothing is read from a web-only shop, so "answer automatically" would be a promise we can't keep.
    if (current && mode === 'auto' && !canSend(current)) throw new Error(hasDataConnector(current) ? 'read_only' : 'web_only');
    const shop = this.deps.repo.update(shopId, { mode });
    this.deps.bus.emit({ type: 'shop.updated', shop });
    this.deps.audit.record({ actor: 'operator', action: 'shop.set_mode', shopId, details: { mode } });
    return shop;
  }

  /**
   * The owner picks a rollout stage (phase 7). Tự động is never one step from Chạy thử: a shop goes
   * through Duyệt hết first. A web-only shop reads nothing, so only Chạy thử and Tắt make sense.
   */
  setStage(shopId: string, stage: ShopStage): OnlineShop {
    const current = this.deps.repo.get(shopId);
    if (!current) throw new Error(`unknown shop ${shopId}`);
    const sends = canSend(current);
    // A shop ShopDesk can't send for (web-only, or read-only like native Shopee in phase 9) stays in Chạy thử or Tắt.
    if (!sends && stage !== 'shadow' && stage !== 'off') throw new Error(hasDataConnector(current) ? 'read_only' : 'web_only');
    // dryRun outlives Tắt, so turning a shop off and on is no way around Duyệt hết.
    if (stage === 'auto' && current.dryRun) throw new Error('stage_skip');
    const patch = stage === 'shadow' && !sends ? { mode: 'draft_only' as const, dryRun: true } : stagePatch(stage);
    const shop = this.deps.repo.update(shopId, patch);
    this.deps.bus.emit({ type: 'shop.updated', shop });
    this.deps.audit.record({ actor: 'operator', action: 'shop.stage_set', shopId, details: { stage } });
    return shop;
  }

  show(shopId: string | null): void {
    this.visible = shopId;
    this.deps.views.show(shopId);
  }

  navigate(shopId: string, cmd: NavCommand): void {
    const shop = this.deps.repo.get(shopId);
    if (!shop) throw new Error(`unknown shop ${shopId}`);
    this.deps.views.navigate(shopId, cmd, homeUrlFor(shop));
  }

  /** The shop has no page to show: open the seller page (not the last page, which may end up empty again). */
  leaveBlankPage(shopId: string): void {
    const shop = this.deps.repo.get(shopId);
    if (shop) void this.deps.views.loadWorkspace(shopId, homeUrlFor(shop));
  }

  navState(shopId: string): NavState | null {
    return this.deps.views.navState(shopId);
  }

  visibleShopId(): string | null {
    return this.visible;
  }

  /** Answers proxy auth challenges, only for a live shop's own partition. */
  proxyCredentialsFor(partition: string): { username: string; password: string } | null {
    const shop = this.deps.repo.list().find((s) => s.partition === partition);
    if (!shop?.proxy?.username) return null;
    let password: string | null;
    try {
      password = this.deps.secrets.get(secretKeys.proxyPassword(shop.id));
    } catch (e) {
      // e.g. Keychain unavailable: decline the challenge rather than crash the login handler
      this.deps.audit.record({ actor: 'system', action: 'proxy.credentials_unavailable', shopId: shop.id, details: { error: String(e) } });
      return null;
    }
    return password === null ? null : { username: shop.proxy.username, password };
  }

  /** Saved as the owner browses, so it survives a crash too. */
  private rememberPage({ shopId, url }: NavState): void {
    const shop = this.deps.repo.get(shopId);
    const page = shop && pageToReopen(url, homeUrlFor(shop));
    if (page && page !== this.deps.repo.lastPage(shopId)) this.deps.repo.setLastPage(shopId, page);
  }

  private async ready(shop: OnlineShop): Promise<void> {
    try {
      await this.deps.onShopReady?.(shop);
    } catch (e) {
      this.deps.audit.record({ actor: 'system', action: 'shop.ready_failed', shopId: shop.id, details: { error: String(e) } });
    }
  }

  private async openViews(shop: OnlineShop, url: string): Promise<void> {
    await this.deps.views.createShopViews(shop, { userAgent: this.deps.userAgent, proxyRules: proxyRulesFor(shop) });
    await this.deps.views.loadWorkspace(shop.id, url);
  }
}
