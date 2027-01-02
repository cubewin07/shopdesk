import type { OrderStatus } from '../../../connectors/types';
import type { Platform } from '../../../core/domain';
import { groupOf, type OrderGroup } from '../../../core/orders/groups';
import type { OrderSort } from '../../../core/orders/orders-store';

/** What Đơn hàng opens with: every order, those of one status, or the unusual ones. */
export type OrdersStart = OrderStatus | 'unusual' | '';
export type Picked = OrderGroup | 'unusual' | '';
export type Period = 'all' | 'today' | '7d' | '30d' | 'custom';

/** Everything the owner can set on Đơn hàng. */
export interface Filters {
  platform: Platform | '';
  shopId: string;
  picked: Picked;
  typed: string;
  period: Period;
  from: string;
  to: string;
  sort: OrderSort;
}
export const NO_FILTERS: Filters = { platform: '', shopId: '', picked: '', typed: '', period: 'all', from: '', to: '', sort: { by: 'date', dir: 'desc' } };

/** Only while ShopDesk is open: dates of yesterday would hide today's orders. */
let kept: Filters = NO_FILTERS;
export const keepFilters = (f: Filters): void => void (kept = f);

/** A link opens what it names. Without one the page is as the owner left it, unless the shop is gone. */
export function startFilters(filter: OrdersStart, shopId: string, shopIds: readonly string[]): Filters {
  if (filter || shopId) return { ...NO_FILTERS, shopId, picked: filter === '' || filter === 'unusual' ? filter : groupOf(filter) };
  return kept.shopId && !shopIds.includes(kept.shopId) ? { ...kept, shopId: '' } : kept;
}
