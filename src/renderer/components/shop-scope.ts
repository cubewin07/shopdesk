import type { Platform, Shop } from '../../core/domain';

/** Which shops a page shows: all of them, one platform's, or one. */
export type ShopScope = 'all' | `platform:${Platform}` | `shop:${string}`;

export const inScope = (shop: Pick<Shop, 'id' | 'platform'>, scope: ShopScope): boolean =>
  scope === 'all' || scope === `platform:${shop.platform}` || scope === `shop:${shop.id}`;
