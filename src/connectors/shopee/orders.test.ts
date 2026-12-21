import { describe, expect, test } from 'vitest';
import type { PageResponse } from './page-api';
import { ORDER_LIST, listShopeeOrders } from './orders';

const res = (json: unknown, status = 200): PageResponse => ({ status, redirected: false, finalUrl: '', json });

describe('Shopee orders (not verified on a real order yet)', () => {
  test("asks for the 'all' tab exactly as Seller Center does", () => {
    expect(ORDER_LIST).toEqual({
      method: 'POST',
      path: '/api/v3/order/search_order_list_index',
      body: { order_list_tab: 100, entity_type: 1, pagination: { from_page_number: 1, page_number: 1, page_size: 40 }, filter: { fulfillment_type: 0, is_drop_off: 0, fulfillment_source: 0, action_filter: 0 }, sort: { sort_type: 3, ascending: false } },
    });
  });

  test('no orders is an empty list', async () => {
    const r = await listShopeeOrders(async () => res({ code: 0, data: { index_list: [], pagination: { total: 0 } } }), () => {});
    expect(r).toEqual([]);
  });

  test('orders it cannot map yet are logged by field names only, once', async () => {
    const logs: unknown[] = [];
    const body = { code: 0, data: { index_list: [{ order_id: 123456789, buyer_phone: '0900000000', nested: { address: 'x' } }], pagination: { total: 1 } } };
    const fetchPage = async () => res(body);
    expect(await listShopeeOrders(fetchPage, (m, d) => logs.push([m, d]))).toEqual([]);
    expect(JSON.stringify(logs)).not.toMatch(/123456789|0900000000|"x"/);
    expect(logs).toEqual([['shopee orders present, not mapped yet', { total: 1, fields: ['buyer_phone', 'nested', 'order_id'] }]]);
  });

  test('a failed call is an error, not "no orders"', async () => {
    await expect(listShopeeOrders(async () => res(null, 403), () => {})).rejects.toThrow();
    await expect(listShopeeOrders(async () => res({ code: 0, data: {} }), () => {})).rejects.toThrow();
  });
});
