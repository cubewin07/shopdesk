import { PLATFORMS, type Platform, type Shop } from '../../../core/domain';
import type { InboxItem, InboxView } from '../../../core/inbox/inbox-store';

/** Which shops the inbox shows: all of them, one platform's, or one. */
export type InboxScope = 'all' | `platform:${Platform}` | `shop:${string}`;

export const inScope = (shop: Pick<Shop, 'id' | 'platform'>, scope: InboxScope): boolean =>
  scope === 'all' || scope === `platform:${shop.platform}` || scope === `shop:${shop.id}`;

/** Conversation counts per shop id. A shop without conversations is missing. */
export type CountsByShop = Record<string, Record<InboxView, number>>;

const NONE: Record<InboxView, number> = { all: 0, unread: 0, needs_reply: 0, waiting_owner: 0 };

export function sumCounts(counts: CountsByShop, shops: readonly Shop[]): Record<InboxView, number> {
  return shops.reduce((sum, s) => {
    const c = counts[s.id] ?? NONE;
    return { all: sum.all + c.all, unread: sum.unread + c.unread, needs_reply: sum.needs_reply + c.needs_reply, waiting_owner: sum.waiting_owner + c.waiting_owner };
  }, NONE);
}

export interface PlatformGroup {
  platform: Platform;
  shops: { shop: Shop; items: InboxItem[] }[];
}

/** Platforms in the order of the rail, then shops in theirs, then chats in the order they came (newest first). */
export function groupByShop(items: readonly InboxItem[], shops: readonly Shop[]): PlatformGroup[] {
  const byShop = Map.groupBy(items, (i) => i.shopId);
  return PLATFORMS.map((platform) => ({
    platform,
    shops: shops.filter((s) => s.platform === platform).map((shop) => ({ shop, items: byShop.get(shop.id) ?? [] })),
  })).filter((g) => g.shops.length > 0);
}

/** How the owner left the list: kept while ShopDesk runs, so going to another page and back changes nothing. */
export const listLayout: { scope: InboxScope; folded: ReadonlySet<string> } = { scope: 'all', folded: new Set() };
