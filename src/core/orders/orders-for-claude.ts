import type { OrderFilter, OrdersStore, StoredOrder } from './orders-store';

/** An order without its buyer's name: Claude talks to one buyer and must not learn who else bought. */
export type OrderForClaude = Omit<StoredOrder, 'buyerName'> & { buyerName?: never };

/** The only way Claude's tools read orders. An `OrdersStore` doesn't fit this type, so a tool can't be given one by mistake. */
export interface OrdersForClaude {
  list(f: OrderFilter): OrderForClaude[];
  get(shopId: string, platformOrderId: string): OrderForClaude | null;
  forConversation(conversationId: string): OrderForClaude[];
}

/** Field by field, so that something new in an order reaches Claude only when it is added here. */
const forClaude = (o: StoredOrder): OrderForClaude => ({
  shopId: o.shopId,
  platformOrderId: o.platformOrderId,
  buyerId: o.buyerId,
  status: o.status,
  platformStatus: o.platformStatus,
  total: o.total,
  currency: o.currency,
  items: o.items,
  trackingNo: o.trackingNo,
  createdAt: o.createdAt,
  updatedAt: o.updatedAt,
});

export const ordersForClaude = (orders: OrdersStore): OrdersForClaude => ({
  list: (f) => orders.list(f).map(forClaude),
  get: (shopId, id) => {
    const o = orders.get(shopId, id);
    return o && forClaude(o);
  },
  forConversation: (id) => orders.forConversation(id).map(forClaude),
});
