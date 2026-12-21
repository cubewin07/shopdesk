import { hasDataConnector, type Shop, type ShopStatus } from '../../core/domain';

export type DisplayStatus = ShopStatus | 'web_only';

/** What to show for a shop: login and connection problems first, then "web only" for shops ShopDesk can't read. */
export function displayStatus(shop: Pick<Shop, 'platform' | 'status' | 'source' | 'sapoPageId' | 'shopManagerId'>): DisplayStatus {
  if (shop.status !== 'active') return shop.status;
  return hasDataConnector(shop) ? 'active' : 'web_only';
}

/** The shadow week: ShopManager reads this shop's chats, but replies are only recorded (dry run). */
export function inShadowWeek(shop: Pick<Shop, 'shopManagerId'>, shopManagerDryRun: boolean): boolean {
  return shopManagerDryRun && Boolean(shop.shopManagerId);
}
