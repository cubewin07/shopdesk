import { describe, expect, test } from 'vitest';
import detail from '../../../test/fixtures/shopee/order-detail.json';
import meta from '../../../test/fixtures/shopee/order-list-meta.json';
import type { PageRequest, PageResponse } from './page-api';
import { listShopeeOrders, orderDetailRequest, orderMetaRequest, shopeeOrderCounts, toShopeeOrder } from './orders';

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

describe("one order's detail", () => {
  const AT = '2026-12-29T06:00:00.000Z';
  const withData = (over: Record<string, unknown>) => ({ ...detail, data: { ...detail.data, ...over } });

  test('is asked for by its number', () => {
    expect(orderDetailRequest('200000000000001')).toEqual({ method: 'GET', path: '/api/v3/order/get_one_order', query: { order_id: '200000000000001' } });
  });

  test('has the visible code, the buyer as chats know them, the exact time and every product', () => {
    expect(toShopeeOrder(detail, AT)).toEqual({
      platformOrderId: '261225TEST0001',
      buyerId: '3000001',
      buyerName: 'khach_thu',
      status: 'shipping',
      platformStatus: 'Đang giao',
      total: 1040000,
      sales: 1040000,
      currency: 'VND',
      items: [
        { name: 'Chảo chống dính vân đá', variant: '28cm', quantity: 2, price: 450000 },
        { name: 'Vá canh inox', quantity: 1, price: 140000 },
      ],
      createdAt: '2026-12-25T01:03:58.000Z',
      updatedAt: AT,
    });
  });

  test('keeps the SKU, and says nothing about a buyer without a name', () => {
    const o = toShopeeOrder(withData({ order_items: [{ amount: 1, order_price: '450000', product: { name: 'Chảo' }, item_model: { name: '28cm', sku: ' CVD-28 ' } }], buyer_user: { user_id: 3000001 } }), AT);
    expect(o.items).toEqual([{ name: 'Chảo', variant: '28cm', sku: 'CVD-28', quantity: 1, price: 450000 }]);
    expect(o).not.toHaveProperty('buyerName');
  });

  test("what the goods sold for stands beside what the buyer pays: Shopee's own vouchers cost the shop nothing", () => {
    const items = [{ amount: 2, order_price: '450000', product: { name: 'Chảo' } }, { amount: 1, order_price: '0', product: { name: 'Vá tặng kèm' } }];
    expect(toShopeeOrder(withData({ total_price: '700000', order_items: items }), AT)).toMatchObject({ total: 700000, sales: 900000 });
    // The buyer's delivery fee is in the total, and is nobody's sale.
    expect(toShopeeOrder(withData({ total_price: '930000', order_items: items }), AT)).toMatchObject({ total: 930000, sales: 900000 });
  });

  test('an order without any price keeps its total alone', () => {
    expect(toShopeeOrder(withData({ order_items: [{ amount: 1, order_price: '0', product: { name: 'Vá' } }] }), AT)).not.toHaveProperty('sales');
  });

  test('a product without variants has its SKU on the product; with variants that SKU names no size, so it is left out', () => {
    const line = (item_model: unknown) => toShopeeOrder(withData({ order_items: [{ amount: 1, order_price: '450000', product: { name: 'Chảo', sku: ' CVD ' }, item_model }] }), AT).items[0]!;
    expect(line({ name: '', sku: '' }).sku).toBe('CVD');
    expect(line(null).sku).toBe('CVD');
    expect(line({ name: '28cm', sku: '' })).not.toHaveProperty('sku');
    expect(line({ name: '28cm', sku: 'CVD-28' }).sku).toBe('CVD-28');
  });

  test('Shopee leaves its label out of orders that wait for shipping or were cancelled', () => {
    for (const status_info of [undefined, null, {}, { status: null }]) {
      expect(toShopeeOrder(withData({ status_info, list_type: 7 }), AT)).toMatchObject({ status: 'to_ship', platformStatus: '' });
      expect(toShopeeOrder(withData({ status_info, list_type: 4 }), AT)).toMatchObject({ status: 'cancelled', platformStatus: '' });
    }
  });

  test.each([
    [9, 0, 'unpaid'],
    [7, 0, 'to_ship'],
    [10, 0, 'to_ship'],
    [11, 1, 'to_ship'],
    [8, 2, 'shipping'],
    [8, 5, 'delivered'],
    [3, 5, 'completed'],
    [4, 0, 'cancelled'],
    [12, 5, 'return_refund'],
    [99, 0, 'other'],
  ])("Shopee's list type %i with logistics %i is %s", (list_type, logistics_status, status) => {
    expect(toShopeeOrder(withData({ list_type, logistics_status }), AT).status).toBe(status);
  });

  test('an answer without a price, code or time is a mismatch, never a 0 đồng order', () => {
    for (const over of [{ total_price: '' }, { total_price: '12,5' }, { order_sn: '' }, { create_time: 0 }, { order_items: undefined }]) {
      expect(() => toShopeeOrder(withData(over), AT)).toThrow();
    }
    expect(() => toShopeeOrder({ code: 2, data: null }, AT)).toThrow();
  });
});
