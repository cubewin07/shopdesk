import { hasDataConnector, type Shop, type ShopStatus } from '../../core/domain';

export type DisplayStatus = ShopStatus | 'web_only';

/** What to show for a shop: login and connection problems first, then "web only" for shops ShopDesk can't read. */
export function displayStatus(shop: Pick<Shop, 'platform' | 'status' | 'source' | 'sapoPageId' | 'shopManagerId'>): DisplayStatus {
  if (shop.status !== 'active') return shop.status;
  return hasDataConnector(shop) ? 'active' : 'web_only';
}

/**
 * Chạy thử: ShopDesk reads this shop's chats, but its replies are only recorded. Either the shop's own
 * stage (phase 7), or a ShopManager shop while ShopManager itself is in dry run.
 */
export function inShadowWeek(shop: Pick<Shop, 'platform' | 'source' | 'sapoPageId' | 'shopManagerId' | 'dryRun'>, shopManagerDryRun: boolean): boolean {
  if (!hasDataConnector(shop)) return false;
  return Boolean(shop.dryRun) || (shopManagerDryRun && Boolean(shop.shopManagerId));
}
