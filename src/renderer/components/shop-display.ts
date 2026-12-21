import { hasDataConnector, type Shop, type ShopStatus } from '../../core/domain';

export type DisplayStatus = ShopStatus | 'web_only';

/** What to show for a shop: login and connection problems first, then "web only" for platforms ShopDesk can't read yet. */
export function displayStatus(shop: Pick<Shop, 'platform' | 'status'>): DisplayStatus {
  if (shop.status !== 'active') return shop.status;
  return hasDataConnector(shop.platform) ? 'active' : 'web_only';
}
