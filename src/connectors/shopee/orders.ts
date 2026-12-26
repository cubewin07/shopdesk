import { z } from 'zod';
import type { Order } from '../types';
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
