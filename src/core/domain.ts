import { z } from 'zod';

export const PLATFORMS = ['shopee', 'tiktok', 'lazada', 'fake'] as const;
export type Platform = (typeof PLATFORMS)[number];
export type ShopMode = 'auto' | 'draft_only' | 'off';

/**
 * Platforms whose connector reads chats, orders and products. The others are "web only": the
 * seller site works in the shop view, but ShopDesk reads and sends nothing (decision 2026-12-21).
 * Phase 7 adds 'shopee', Phase 8 'tiktok', Phase 9 'lazada'.
 */
const CONNECTED_PLATFORMS: ReadonlySet<Platform> = new Set<Platform>(['fake']);

export function hasDataConnector(platform: Platform): boolean {
  return CONNECTED_PLATFORMS.has(platform);
}
export type ShopStatus = 'active' | 'needs_login' | 'degraded' | 'paused';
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
  status: ShopStatus;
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

export type ShopSource = 'native' | 'sapo';

export const ProxyConfigSchema = z.object({
  scheme: z.enum(['http', 'https', 'socks5']),
  host: z.string().trim().min(1).max(253),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1).optional(),
  password: z.string().min(1).optional(),
});

export const NewShopInputSchema = z.object({
  platform: z.enum(PLATFORMS),
  displayName: z.string().trim().min(1).max(40),
  proxy: ProxyConfigSchema.optional(),
});

export type NewShopInput = z.infer<typeof NewShopInputSchema>;

export function partitionFor(shopId: string): string {
  return `persist:shop-${shopId}`;
}
