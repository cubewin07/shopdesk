import { z } from 'zod';
import type { Order } from '../types';
import type { PageRequest, PageResponse } from './page-api';

/** The order list's "all" tab, as Seller Center requests it (recorded in Phase 8). */
export const ORDER_LIST: PageRequest = {
  method: 'POST',
  path: '/api/v3/order/search_order_list_index',
  body: { order_list_tab: 100, entity_type: 1, pagination: { from_page_number: 1, page_number: 1, page_size: 40 }, filter: { fulfillment_type: 0, is_drop_off: 0, fulfillment_source: 0, action_filter: 0 }, sort: { sort_type: 3, ascending: false } },
};

const IndexSchema = z.object({
  code: z.literal(0),
  data: z.object({ index_list: z.array(z.record(z.string(), z.unknown())), pagination: z.object({ total: z.number() }).passthrough() }).passthrough(),
});

/**
 * Kimcook had no orders at recon time, so no order fields are known. Until the first real order is mapped
 * this returns `[]` and logs the entries' field names (never values) so the mapping can be written.
 */
export async function listShopeeOrders(fetchPage: (req: PageRequest) => Promise<PageResponse>, log: (msg: string, details: Record<string, unknown>) => void): Promise<Order[]> {
  const r = await fetchPage(ORDER_LIST);
  if (r.status !== 200) throw new Error(`shopee orders: HTTP ${r.status}${r.redirect ? ' (redirect)' : ''}`);
  const index = IndexSchema.parse(r.json);
  const first = index.data.index_list[0];
  if (first) log('shopee orders present, not mapped yet', { total: index.data.pagination.total, fields: Object.keys(first).sort() });
  return [];
}
