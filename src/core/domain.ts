import { z } from 'zod';

/** Platforms with a website, a login and buyers who write. */
export const ONLINE_PLATFORMS = ['shopee', 'tiktok', 'lazada', 'fake'] as const;
export type OnlinePlatform = (typeof ONLINE_PLATFORMS)[number];
/** `store`: sales over the counter (#37). It has orders and money, and none of the above. */
export const PLATFORMS = [...ONLINE_PLATFORMS, 'store'] as const;
export type Platform = (typeof PLATFORMS)[number];
export type ShopMode = 'auto' | 'draft_only' | 'off';

/**
 * Whether ShopDesk reads this shop's chats, orders and products (and can send). Otherwise the shop is
 * "web only": its seller site works in the shop view, but ShopDesk reads and sends nothing
 * (decision 2026-12-21). Mirrors how main.ts picks a connector: ShopManager (Shopee, TikTok), Sapo,
 * the fake platform, or ShopDesk's own Shopee connector (phase 9). For a TikTok shop
 * without ShopManager, ShopDesk reads the orders but no chats, so it still counts as web only.
 */
export function hasDataConnector(shop: Pick<Shop, 'platform' | 'source' | 'sapoPageId' | 'shopManagerId'>): boolean {
  if (shop.platform === 'fake') return true;
  if (shop.shopManagerId && (shop.platform === 'shopee' || shop.platform === 'tiktok')) return true;
  if (shop.source === 'sapo') return shop.sapoPageId !== null;
  // Phase 9: ShopDesk reads Shopee shops itself, in their own logged-in session.
  return shop.platform === 'shopee';
}

/**
 * Whether ShopDesk can send for this shop. Every shop with a data connector can: the native Shopee
 * connector sends through Seller Center's own chat box since Phase 10. Kept apart from
 * hasDataConnector for connectors that read before they can send (TikTok, Phase 11).
 */
export function canSend(shop: Pick<Shop, 'platform' | 'source' | 'sapoPageId' | 'shopManagerId'>): boolean {
  return hasDataConnector(shop);
}
/**
 * The rollout stage the owner picks per shop (phase 7): Chạy thử (dry run: nothing reaches buyers),
 * Duyệt hết (only drafts; the owner's taps send), Tự động, Tắt. Stored as `mode` + `dryRun`.
 */
export const SHOP_STAGES = ['shadow', 'approve_all', 'auto', 'off'] as const;
export type ShopStage = (typeof SHOP_STAGES)[number];

export function shopStage(shop: Pick<Shop, 'mode' | 'dryRun'>): ShopStage {
  if (shop.mode === 'off') return 'off';
  if (shop.dryRun) return 'shadow';
  return shop.mode === 'auto' ? 'auto' : 'approve_all';
}

/** In Chạy thử Claude acts as in Tự động, so the digest shows what auto would have sent. */
export function stagePatch(stage: ShopStage): { mode: ShopMode; dryRun?: boolean } {
  switch (stage) {
    case 'shadow':
      return { mode: 'auto', dryRun: true };
    case 'approve_all':
      return { mode: 'draft_only', dryRun: false };
    case 'auto':
      return { mode: 'auto', dryRun: false };
    case 'off':
      return { mode: 'off' };
  }
}

export type ShopStatus = 'active' | 'needs_login' | 'degraded' | 'paused';
/** Why a shop doesn't work, the one to deal with first at the top. */
export const SHOP_PROBLEMS = ['verification_required', 'logged_out', 'shopmanager_refused', 'shopmanager_closed', 'unreachable', 'changed', 'messages', 'orders', 'products'] as const;
/**
 * `messages`, `orders`, `products`: that part could not be read and is tried again. `unreachable`: the shop's page
 * can't make requests. `changed`: the platform answers in a format ShopDesk doesn't know.
 */
export type ShopProblem = (typeof SHOP_PROBLEMS)[number];
export type SessionState = 'ok' | 'logged_out' | 'verification_required' | 'unknown';

export interface ProxyConfig {
  scheme: 'http' | 'https' | 'socks5';
  host: string;
  port: number;
  username?: string;
  hasPassword: boolean;
}

export interface Shop {
  id: string;
  platform: Platform;
  displayName: string;
  partition: string;
  proxy: ProxyConfig | null;
  mode: ShopMode;
  /** Chạy thử: the outbox records this shop's replies instead of sending them. */
  dryRun: boolean;
  status: ShopStatus;
  /** Why the status isn't `active`. Ask `shopProblem()`: shops marked by an older version have none. */
  problem?: ShopProblem | null;
  platformShopId: string | null;
  color: string;
  createdAt: string;
  /** `sapo`: reached through the Sapo Chat OmniAI inbox via the Chrome extension, not a logged-in shop view. */
  source: ShopSource;
  /** The Sapo page id for `source: 'sapo'` shops; null otherwise. */
  sapoPageId: string | null;
  /** ShopManager's shop UUID when ShopManager (AutoShopee) serves this shop's chats and orders; null otherwise. */
  shopManagerId: string | null;
}

/** What is wrong with a shop right now; null when nothing is, or the owner paused it. */
export function shopProblem(shop: Pick<Shop, 'status'> & Partial<Pick<Shop, 'problem'>>): ShopProblem | null {
  if (shop.status === 'needs_login') return shop.problem === 'verification_required' ? 'verification_required' : 'logged_out';
  return shop.status === 'degraded' ? (shop.problem ?? 'messages') : null;
}

export type ShopSource = 'native' | 'sapo';

/** What everything about websites, chats and Claude works with. Only sales, orders and money know the store. */
export type OnlineShop = Shop & { platform: OnlinePlatform };
export const isOnline = (shop: Shop): shop is OnlineShop => shop.platform !== 'store';

export const ProxyConfigSchema = z.object({
  scheme: z.enum(['http', 'https', 'socks5']),
  host: z.string().trim().min(1).max(253),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1).optional(),
  password: z.string().min(1).optional(),
});

export const NewShopInputSchema = z.object({
  platform: z.enum(ONLINE_PLATFORMS),
  displayName: z.string().trim().min(1).max(40),
  proxy: ProxyConfigSchema.optional(),
});

export type NewShopInput = z.infer<typeof NewShopInputSchema>;

export function partitionFor(shopId: string): string {
  return `persist:shop-${shopId}`;
}
