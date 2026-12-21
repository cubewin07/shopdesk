import { describe, expect, test } from 'vitest';
import meta from '../../../test/fixtures/shopee/order-list-meta.json';
import type { PageRequest, PageResponse } from './page-api';
import { listShopeeOrders, orderMetaRequest, shopeeOrderCounts } from './orders';

const res = (json: unknown, status = 200): PageResponse => ({ status, redirected: false, finalUrl: '', json });

describe('Shopee orders', () => {
  test('uses the counts call, never the signed order list', () => {
    expect(orderMetaRequest('1000001')).toEqual({ method: 'POST', path: '/api/v3/order/get_order_list_meta_v2', body: { shop_list: [{ shop_id: 1000001, region_id: 'VN' }], current_time: 0 } });
  });

  test('reads the per-tab counts', async () => {
    const calls: PageRequest[] = [];
    const counts = await shopeeOrderCounts(async (r) => (calls.push(r), res(meta)), '1000001');
    expect(counts).toEqual({ all: 3, unpaid: 0, toShip: 1, shipping: 1, completed: 1 });
    expect(calls.map((c) => c.path)).toEqual(['/api/v3/order/get_order_list_meta_v2']);
  });

  test('the order list stays empty and the counts are logged', async () => {
    const logs: unknown[] = [];
    expect(await listShopeeOrders(async () => res(meta), '1000001', (m, d) => logs.push([m, d]))).toEqual([]);
    expect(logs).toEqual([['shopee orders present; details are not readable yet', { counts: { all: 3, unpaid: 0, toShip: 1, shipping: 1, completed: 1 } }]]);
  });

  test('no orders logs nothing', async () => {
    const zero = structuredClone(meta);
    zero.data.OrderListTabMeta[0]!.all_tab_meta.l1_meta = 0;
    const logs: unknown[] = [];
    await listShopeeOrders(async () => res(zero), '1', (m) => logs.push(m));
    expect(logs).toEqual([]);
  });

  test('a failed or unexpected answer is an error, not "no orders"', async () => {
    await expect(shopeeOrderCounts(async () => res(null, 403), '1')).rejects.toThrow();
    await expect(shopeeOrderCounts(async () => res({ code: 0, data: { OrderListTabMeta: [] } }), '1')).rejects.toThrow();
  });
});
