import type { AuditLog } from '../../core/audit';
import type { OnlineShop } from '../../core/domain';
import type { Settings } from '../../core/settings';
import { secretKeys, type SecretStore } from '../../core/secrets';
import type { ShopsRepo } from '../../core/store/shops-repo';
import type { Detection } from '../../connectors/sapo/detection';
import { ShopManagerClient } from '../../connectors/shopmanager/client';
import { SmSellersSchema } from '../../connectors/shopmanager/schema';
import { ShopManagerConnector } from '../../connectors/shopmanager/shopmanager-connector';
import { shopManagerReads } from '../../connectors/shopmanager/reads';
import type { PlatformConnector, ShopReads } from '../../connectors/types';
import { tg } from '../../telegram/strings.vi';
import { loadShopManagerConfig, type ShopManagerConfig } from './local-config';
import { DetectionRouter, type RouteTarget } from './router';
import { importTokenFromClaudeConfig, readShopManagerToken } from './token';

type Client = Pick<ShopManagerClient, 'call' | 'health'>;

export interface ShopManagerWiring {
  config: ShopManagerConfig;
  /** The ShopManager connector for a ShopManager shop, or null for any other shop (or without a token). */
  connectorFor(shop: OnlineShop): PlatformConnector | null;
  /** Read-only mode: what ShopManager reads for a Shopee shop that keeps its own connector. Null otherwise. */
  readsFor(shop: OnlineShop): ShopReads | null;
  /** A Sapo detection: debounced, then read from ShopManager by the shop that owns it. */
  route(d: Detection): void;
  /** What the Settings page shows: is the engine on, dry run, and does ShopManager answer right now. */
  status(): Promise<ShopManagerStatus>;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export interface ShopManagerStatus {
  enabled: boolean;
  /** The engine is off, but ShopManager still fills in what ShopDesk can't read. Never sends. */
  readOnly: boolean;
  hasToken: boolean;
  dryRun: boolean;
  connected: boolean;
  shops: number;
  /** ShopManager shops in Tự động: with dry run off and none in auto, it is approve-all. */
  autoShops: number;
}

const SHADOW_SEEN = 'shopmanager.shadowSeen';

const PLATFORM_NAME = { shopee: 'Shopee', tiktok: 'TikTok' } as const;
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });

/**
 * AutoShopee ShopManager as the engine for Shopee and TikTok (docs/2026-12-13-chat-autopilot-discovery.md):
 * one draft_only ShopDesk shop per connected ShopManager shop, a connector each, and the router
 * that turns Sapo detections into ShopManager reads. Dry run unless shopmanager.local.json says otherwise.
 */
export function wireShopManager(d: {
  userDataDir: string;
  homeDir: string;
  secrets: SecretStore;
  /** Remembers that a shadow week ran, so leaving it can be made safe. */
  settings: Pick<Settings, 'get' | 'set'>;
  repo: ShopsRepo;
  audit: AuditLog;
  adopt: (shop: OnlineShop) => Promise<void>;
  alert: (text: string) => void;
  log: (msg: string, details?: unknown) => void;
  makeClient?: (o: { url: string; token: string; reloadToken: () => string | null }) => Client;
  setTimer?: (fn: () => void, ms: number) => () => void;
}): ShopManagerWiring {
  const { config, error } = loadShopManagerConfig(d.userDataDir);
  if (error) d.log(error);
  const readOnly = !config.enabled && config.read;
  const on = config.enabled || readOnly;
  // Read-only never sends, whatever the file says.
  const dryRun = readOnly || config.dryRun;
  if (on && importTokenFromClaudeConfig(d.homeDir, d.secrets)) {
    d.audit.record({ actor: 'system', action: 'shopmanager.token_imported', details: { from: '~/.claude.json' } });
  }
  /** AutoShopee makes a new key now and then (e.g. on re-login). The owner's Claude Code config has the current one. */
  const reloadToken = (): string | null => {
    const fresh = readShopManagerToken(d.homeDir);
    if (fresh && fresh !== d.secrets.get(secretKeys.shopManagerToken)) {
      d.secrets.set(secretKeys.shopManagerToken, fresh);
      d.audit.record({ actor: 'system', action: 'shopmanager.token_refreshed', details: { from: '~/.claude.json' } });
    }
    return fresh;
  };
  const token = on ? d.secrets.get(secretKeys.shopManagerToken) : null;
  const client: Client | null = token ? (d.makeClient ?? ((o) => new ShopManagerClient(o)))({ url: config.url, token, reloadToken }) : null;
  const live = new Map<string, { shop: OnlineShop; connector: ShopManagerConnector }>();

  const targets = (): RouteTarget[] =>
    [...live.values()]
      .filter(({ shop }) => shop.platform === 'shopee' || shop.platform === 'tiktok')
      .map(({ shop, connector }) => ({ shopId: shop.id, platform: shop.platform as 'shopee' | 'tiktok', sellerId: shop.platformShopId, connector }));

  const router = new DetectionRouter({
    targets,
    setTimer: d.setTimer,
    log: d.log,
    onUnmatched: (det) => {
      d.audit.record({ actor: 'system', action: 'shopmanager.unmatched', details: { platform: det.platform, channelPageId: det.channelPageId, conversation: det.channelConversationId } });
      d.alert(tg.alerts.shopManagerUnmatched(PLATFORM_NAME[det.platform], hhmm(det.at)));
    },
  });

  /**
   * Leaving the shadow week never starts auto-sending (rollout: approve-all before auto-send). The
   * first live start after a dry-run week puts every ShopManager shop in auto back to draft_only.
   */
  const endShadowWeekSafely = () => {
    if (config.dryRun) {
      d.settings.set(SHADOW_SEEN, '1');
      return;
    }
    if (d.settings.get(SHADOW_SEEN) !== '1') return;
    const reset = d.repo.list().filter((s) => s.shopManagerId !== null && s.mode === 'auto');
    for (const s of reset) d.repo.update(s.id, { mode: 'draft_only' });
    d.settings.set(SHADOW_SEEN, '0');
    d.audit.record({ actor: 'system', action: 'shopmanager.shadow_ended', details: { resetToDraftOnly: reset.map((s) => s.id) } });
    d.alert(tg.alerts.shopManagerShadowEnded);
  };

  const make = (shop: OnlineShop): ShopManagerConnector | null => {
    if (!client || !shop.shopManagerId || (shop.platform !== 'shopee' && shop.platform !== 'tiktok')) return null;
    return new ShopManagerConnector(client, { platform: shop.platform, smShopId: shop.shopManagerId, sellerId: shop.platformShopId }, {
      dryRun,
      pollMs: config.pollMs,
      allChats: true,
      onDryRun: (c) => d.audit.record({ actor: 'system', action: 'shopmanager.dry_run_send', shopId: shop.id, details: { platform: shop.platform, conversation: c.conversationId, chars: c.chars } }),
    });
  };

  return {
    config,
    connectorFor(shop) {
      if (readOnly && shop.platform === 'shopee') return null; // ShopDesk reads and answers Shopee itself
      const connector = make(shop);
      if (!connector) return null;
      live.set(shop.id, { shop, connector });
      return connector;
    },
    readsFor(shop) {
      const connector = readOnly && shop.platform === 'shopee' ? make(shop) : null;
      return connector && shopManagerReads(connector);
    },
    route: (det) => router.route(det),
    async status() {
      const connected = client ? await client.health().catch(() => false) : false;
      const shops = d.repo.list().filter((s) => s.shopManagerId !== null);
      return { enabled: config.enabled, readOnly, hasToken: client !== null, dryRun, connected, shops: shops.length, autoShops: shops.filter((s) => s.mode === 'auto').length };
    },
    async start() {
      if (!config.enabled) return;
      if (!client) {
        d.audit.record({ actor: 'system', action: 'shopmanager.no_token' });
        d.alert(tg.alerts.shopManagerNoToken);
        return;
      }
      const sellers = (await client.call('sm_system_context', { sections: ['sellers'] }, SmSellersSchema)).data.sellers.items;
      for (const s of sellers) {
        if ((s.platform !== 'shopee' && s.platform !== 'tiktok') || !s.connected) continue;
        if (config.allowShops && !config.allowShops.includes(s.id)) continue;
        // ShopManager hides TikTok seller ids ("[redacted]"); only digits are a real platform id.
        const sellerId = /^\d+$/.test(s.sellerId) ? s.sellerId : null;
        const { shop, created } = d.repo.upsertShopManagerShop({ smShopId: s.id, platform: s.platform, name: s.name, sellerId });
        if (created) await d.adopt(shop).catch((e: unknown) => d.log('shopmanager shop adopt failed', { error: String(e) }));
      }
      endShadowWeekSafely();
      d.log('shopmanager engine started', { dryRun: config.dryRun, shops: live.size });
    },
    stop() {
      router.dispose();
      return Promise.resolve();
    },
  };
}
