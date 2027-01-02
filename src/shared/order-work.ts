import type { OrderStory } from '../core/orders/order-story';
import type { PickList } from '../core/orders/pick-list';
import type { OrderRef } from '../core/orders/prep-store';

/** Working through orders in Đơn hàng (order-work design). Nothing here writes to a platform. */
export interface OrderWorkApi {
  /** What to take from the shelves for these orders. */
  picks(orders: OrderRef[]): Promise<PickList>;
  /** The same list, read again, as a PDF opened where it can be printed. */
  print(orders: OrderRef[]): Promise<void>;
  /** Returns how many orders changed. */
  prepared(orders: OrderRef[], prepared: boolean): Promise<number>;
  /** Null: no such order. */
  story(shopId: string, platformOrderId: string): Promise<OrderStory | null>;
}
