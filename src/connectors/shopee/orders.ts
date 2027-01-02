import { z } from 'zod';
import { UnreachableError } from '../registry';
import type { Order, OrderItem, OrderStatus } from '../types';
import type { PageRequest, PageResponse } from './page-api';

/**
 * Order counts per tab. Seller Center's order *list* (`search_order_list_index`) is sent with Shopee's
 * anti-bot signatures (`x-sap-sec`, `x-sap-ri`, `af-ac-enc-sz-token`) and answers 403 without them; ShopDesk
 * never forges those. The counts call needs none (docs/platforms/shopee.md → Q8).
 */
export function orderMetaRequest(shopId: string): PageRequest {
  return { method: 'POST', path: '/api/v3/order/get_order_list_meta_v2', body: { shop_list: [{ shop_id: Number(shopId), region_id: 'VN' }], current_time: 0 } };
}

const Tab = z.object({ l1_meta: z.number() }).passthrough();
const MetaSchema = z.object({
  code: z.literal(0),
  data: z.object({
    OrderListTabMeta: z.array(z.object({ all_tab_meta: Tab, unpaid_tab_meta: Tab, to_ship_tab_meta: Tab, shipping_tab_meta: Tab, completed_tab_meta: Tab }).passthrough()).min(1),
  }),
});

export interface OrderCounts {
  all: number;
  unpaid: number;
  toShip: number;
  shipping: number;
  completed: number;
}

export async function shopeeOrderCounts(fetchPage: (req: PageRequest) => Promise<PageResponse>, shopId: string): Promise<OrderCounts> {
  const r = await fetchPage(orderMetaRequest(shopId));
  if (r.error) throw new UnreachableError('shopee order counts');
  if (r.status !== 200) throw new Error(`shopee order counts: HTTP ${r.status}${r.redirect ? ' (redirect)' : ''}`);
  const t = MetaSchema.parse(r.json).data.OrderListTabMeta[0]!;
  return { all: t.all_tab_meta.l1_meta, unpaid: t.unpaid_tab_meta.l1_meta, toShip: t.to_ship_tab_meta.l1_meta, shipping: t.shipping_tab_meta.l1_meta, completed: t.completed_tab_meta.l1_meta };
}

/** Order details can't be read without the signed list call, so the list stays empty; counts are logged. */
export async function listShopeeOrders(fetchPage: (req: PageRequest) => Promise<PageResponse>, shopId: string, log: (msg: string, details: Record<string, unknown>) => void): Promise<Order[]> {
  const counts = await shopeeOrderCounts(fetchPage, shopId);
  if (counts.all > 0) log('shopee orders present; details are not readable yet', { counts });
  return [];
}

/** One order. Not on Shopee's list of signed calls, unlike the order list (docs/platforms/shopee.md). */
export function orderDetailRequest(orderId: string): PageRequest {
  return { method: 'GET', path: '/api/v3/order/get_one_order', query: { order_id: orderId } };
}

const Vnd = z
  .string()
  .regex(/^\d+(\.\d+)?$/, 'not a price')
  .transform(Number);

const OrderLine = z.object({
  amount: z.number(),
  order_price: Vnd,
  product: z.object({ name: z.string(), sku: z.string().nullish() }),
  item_model: z.object({ name: z.string(), sku: z.string().nullish() }).nullish(),
});

function toItem(i: z.infer<typeof OrderLine>): OrderItem {
  const variant = i.item_model?.name;
  // The product's own SKU says which goods it is only where there is a single variant.
  const sku = i.item_model?.sku?.trim() || (variant ? '' : i.product.sku?.trim());
  return { name: i.product.name, ...(variant && { variant }), ...(sku && { sku }), quantity: i.amount, price: i.order_price };
}

const DetailSchema = z.object({
  code: z.literal(0),
  data: z.object({
    order_sn: z.string().min(1),
    total_price: Vnd,
    list_type: z.number(),
    logistics_status: z.number(),
    // Left out of orders that wait for shipping or were cancelled (docs/platforms/shopee.md). `list_type` says what they are.
    status_info: z.object({ status: z.string().nullish() }).nullish(),
    create_time: z.number().positive(),
    order_items: z.array(OrderLine),
    buyer_user: z.object({ user_id: z.union([z.number(), z.string()]), user_name: z.string().nullish() }),
  }),
});

/** Shopee's own names for `list_type`, from its chat scripts (docs/platforms/shopee.md). */
const LIST_TYPE: Record<number, OrderStatus> = { 3: 'completed', 4: 'cancelled', 7: 'to_ship', 8: 'shipping', 9: 'unpaid', 10: 'to_ship', 11: 'to_ship', 12: 'return_refund' };
const DELIVERY_DONE = 5;

/** Throws on a body that doesn't match. `readAt` marks how fresh it is: Shopee gives no time of the last change. */
export function toShopeeOrder(json: unknown, readAt: string): Order {
  const d = DetailSchema.parse(json).data;
  const listed = LIST_TYPE[d.list_type] ?? 'other';
  // Shopee pays the shop for its own vouchers, so `total_price` is not what the shop sold for (docs/platforms/shopee.md).
  const sales = d.order_items.reduce((n, i) => n + i.order_price * i.amount, 0);
  return {
    platformOrderId: d.order_sn,
    buyerId: String(d.buyer_user.user_id),
    ...(d.buyer_user.user_name?.trim() && { buyerName: d.buyer_user.user_name.trim() }),
    status: listed === 'shipping' && d.logistics_status === DELIVERY_DONE ? 'delivered' : listed,
    platformStatus: d.status_info?.status ?? '',
    total: d.total_price,
    ...(sales > 0 && { sales }),
    currency: 'VND',
    items: d.order_items.map(toItem),
    createdAt: new Date(d.create_time * 1000).toISOString(),
    updatedAt: readAt,
  };
}
