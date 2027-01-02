import { hasDataConnector, shopProblem, type Platform, type Shop, type ShopStatus } from '../../core/domain';
import { platformName, shopProblemText, shopStatus, webOnlyLabel } from '../../shared/labels.vi';

/** A shop's name in running text: with its platform when another shop has the same name. */
export function shopLabel(shop: Pick<Shop, 'displayName' | 'platform'>, shops: readonly Pick<Shop, 'displayName' | 'platform'>[]): string {
  const twins = shops.filter((s) => s.displayName === shop.displayName).length;
  return twins > 1 ? `${shop.displayName} (${platformName[shop.platform]})` : shop.displayName;
}

export type DisplayStatus = ShopStatus | 'web_only';

/** What to show for a shop: login and connection problems first, then "web only" for shops ShopDesk can't read. */
export function displayStatus(shop: Pick<Shop, 'platform' | 'status' | 'source' | 'sapoPageId' | 'shopManagerId'>): DisplayStatus {
  if (shop.status !== 'active') return shop.status;
  return hasDataConnector(shop) ? 'active' : 'web_only';
}

/** A shop's state in a few words: its problem by name, never just "error". */
export function statusText(shop: Shop): string {
  const problem = shopProblem(shop);
  if (problem) return shopProblemText(problem, shop.platform).short;
  const shown = displayStatus(shop);
  return shown === 'web_only' ? webOnlyLabel : shopStatus[shown];
}

/**
 * Chạy thử: ShopDesk reads this shop's chats, but its replies are only recorded. Either the shop's own
 * stage (phase 7), or a ShopManager shop on a platform ShopManager doesn't send for now.
 */
export function inShadowWeek(shop: Pick<Shop, 'platform' | 'source' | 'sapoPageId' | 'shopManagerId' | 'dryRun'>, shopManagerDryRun: readonly Platform[] = []): boolean {
  if (!hasDataConnector(shop)) return false;
  return Boolean(shop.dryRun) || (shopManagerDryRun.includes(shop.platform) && Boolean(shop.shopManagerId));
}
