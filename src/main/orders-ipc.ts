import { z } from 'zod';
import { PLATFORMS } from '../core/domain';
import type { EventBus } from '../core/events';
import { ORDER_SORTS, type OrdersStore } from '../core/orders/orders-store';
import { UNUSUAL_REASONS } from '../core/orders/unusual';
import { UnusualLimitsSchema, type UnusualOrders } from '../core/orders/unusual-orders';
import { CHANNELS } from '../shared/ipc';
import { DateBound, OrderStatusSchema, type IpcMainLike } from './ipc';

const Id = z.string().min(1).max(200);
export const OrderFilterSchema = z.object({
  shopId: Id.optional(),
  platform: z.enum(PLATFORMS).optional(),
  statuses: z.array(OrderStatusSchema).min(1).max(OrderStatusSchema.options.length).optional(),
  unusual: z.boolean().optional(),
  prepared: z.boolean().optional(),
  search: z.string().max(200).optional(),
  sort: z.object({ by: z.enum(ORDER_SORTS), dir: z.enum(['asc', 'desc']) }).optional(),
  from: DateBound.optional(),
  to: DateBound.optional(),
  limit: z.number().int().min(1).max(500).optional(),
});

/** Đơn hàng: its pages, buyers and unusual orders. */
export function registerOrdersIpc(ipc: IpcMainLike, { orders, unusual }: { orders: OrdersStore; unusual: UnusualOrders }): void {
  ipc.handle(CHANNELS.ordersPage, (_e, raw) => orders.page(OrderFilterSchema.parse(raw)));
  ipc.handle(CHANNELS.ordersBuyerGap, (_e, id) => orders.buyerGap(Id.parse(id)));
  ipc.handle(CHANNELS.ordersDismissUnusual, (_e, shopId, orderId, reason, dismissed) =>
    unusual.dismiss(Id.parse(shopId), Id.parse(orderId), z.enum(UNUSUAL_REASONS).parse(reason), z.boolean().parse(dismissed)),
  );
  ipc.handle(CHANNELS.ordersUnusualLimits, () => unusual.limits());
  ipc.handle(CHANNELS.ordersSetUnusualLimits, (_e, raw) => unusual.setLimits(UnusualLimitsSchema.parse(raw)));
}

/** Several shops finish reading at about the same time: one look covers them. */
export const UNUSUAL_COALESCE_MS = 1500;
/** Waiting grows even when nothing happens. */
const TICK_MS = 60 * 60_000;

/** Looks for unusual orders now, soon after orders change, and every hour. */
export function watchUnusualOrders(bus: EventBus, unusual: Pick<UnusualOrders, 'scan'>, { onError }: { onError: (e: unknown) => void }): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const look = () => {
    timer = null;
    try {
      unusual.scan();
    } catch (e) {
      onError(e);
    }
  };
  const soon = () => void (timer ??= setTimeout(look, UNUSUAL_COALESCE_MS));
  const offs = [bus.on('orders.synced', soon), bus.on('order.updated', soon)];
  const tick = setInterval(soon, TICK_MS);
  soon();
  return () => {
    for (const off of offs) off();
    clearInterval(tick);
    if (timer) clearTimeout(timer);
  };
}
