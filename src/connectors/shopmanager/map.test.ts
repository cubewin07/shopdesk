import { describe, expect, test } from 'vitest';
import orders from '../../../test/fixtures/shopmanager/orders.json';
import shopeeMessages from '../../../test/fixtures/shopmanager/shopee_messages.json';
import shopeeSearch from '../../../test/fixtures/shopmanager/shopee_search.json';
import tiktokMessages from '../../../test/fixtures/shopmanager/tiktok_messages.json';
import tiktokSearch from '../../../test/fixtures/shopmanager/tiktok_search.json';
import { orderStatusOf, toConversation, toMessage, toOrder, toProduct } from './map';
import { SmMessageListSchema, SmOrderRowSchema, SmSearchResultSchema } from './schema';

describe('ShopManager mapping', () => {
  test('search rows parse for both platforms and keep the local id', () => {
    const s = SmSearchResultSchema.parse(shopeeSearch);
    const t = SmSearchResultSchema.parse(tiktokSearch);
    expect(s.items[0]).toMatchObject({ localId: 'loc-conv-1', conversationId: '900000000000000001', shopRef: 'sm-shop-shopee-1' });
    expect(t.items[0]).toMatchObject({ localId: 'loc-tt-1', shopRef: 'sm-shop-tiktok-1' });
    expect(toConversation(s.items[0]!)).toMatchObject({ platformConversationId: 'loc-conv-1', buyerName: 'khachtest1', lastMessageAt: '2026-12-13T03:39:45.000Z' });
  });

  test('shopee customer message maps to buyer text', () => {
    const m = SmMessageListSchema.parse(shopeeMessages).items;
    expect(toMessage('loc-conv-1', m[1]!)).toEqual({ platformMessageId: 'm2', platformConversationId: 'loc-conv-1', sender: 'buyer', kind: 'text', text: 'còn nồi 20cm không shop', sentAt: '2026-12-13T02:41:14.000Z' });
    expect(toMessage('loc-conv-1', m[0]!).sender).toBe('seller_human');
  });

  test('product message maps to product_card', () => {
    const m = SmMessageListSchema.parse(shopeeMessages).items;
    expect(toMessage('c', m[2]!)).toMatchObject({ kind: 'product_card', text: null });
  });

  test('tiktok system invite card maps to platform_bot other', () => {
    const m = SmMessageListSchema.parse(tiktokMessages).items;
    expect(toMessage('loc-tt-1', m[3]!)).toMatchObject({ sender: 'platform_bot', kind: 'other' });
    expect(toMessage('loc-tt-1', m[0]!)).toMatchObject({ sender: 'buyer', kind: 'text' });
  });

  test('order status map covers both platforms and the misspelled WAITING_APRROVAL', () => {
    expect(orderStatusOf('shopee', 'ORDER_STATUS_WAITING_APRROVAL')).toBe('unpaid');
    expect(orderStatusOf('tiktok', 'ORDER_STATUS_WAITING_APRROVAL')).toBe('to_ship');
    expect(orderStatusOf('shopee', 'ORDER_STATUS_PENDING')).toBe('to_ship');
    expect(orderStatusOf('tiktok', 'ORDER_STATUS_APPROVAL')).toBe('to_ship');
    expect(orderStatusOf('shopee', 'ORDER_STATUS_SHIPPING')).toBe('shipping');
    expect(orderStatusOf('shopee', 'ORDER_STATUS_COMPLETED')).toBe('completed');
    expect(orderStatusOf('shopee', 'ORDER_STATUS_CANCELED_BY_BUYER')).toBe('cancelled');
    expect(orderStatusOf('shopee', 'ORDER_STATUS_RETURN_REFUNDED')).toBe('return_refund');
    expect(orderStatusOf('shopee', 'SOMETHING_NEW')).toBe('other');
  });

  test.each([
    ['Chờ xác nhận', 'to_confirm', 'unpaid'],
    [' CHO XAC NHAN ', 'to_confirm', 'unpaid'],
    ['Chờ gửi hàng', 'to_ship', 'unpaid'],
    [undefined, 'to_ship', 'unpaid'],
    [null, 'to_ship', 'unpaid'],
    ['Đang xử lý riêng', 'to_ship', 'unpaid'],
  ])('WAITING_APRROVAL labelled %j is Chờ xác nhận only in TikTok\'s own words; Shopee calls its unpaid orders that', (statusText, tiktok, shopee) => {
    const read = (platform: 'tiktok' | 'shopee') => toOrder(platform, SmOrderRowSchema.parse({ ...orders[platform], status: 'ORDER_STATUS_WAITING_APRROVAL', statusText })).status;
    expect(read('tiktok')).toBe(tiktok);
    expect(read('shopee')).toBe(shopee);
  });

  test('the label moves no other status', () => {
    expect(orderStatusOf('tiktok', 'ORDER_STATUS_SHIPPING', 'Chờ xác nhận')).toBe('shipping');
  });

  test('order rows map items from the summary and keep the visible code', () => {
    const o = toOrder('tiktok', SmOrderRowSchema.parse(orders.tiktok));
    expect(o).toMatchObject({ platformOrderId: '580000000000000001', status: 'to_ship', platformStatus: 'ORDER_STATUS_WAITING_APRROVAL', total: 300000, currency: 'VND', trackingNo: 'VN0001' });
    expect(o.items).toEqual([{ name: 'Quánh 16cm', quantity: 2, price: 0 }, { name: 'Chảo 26cm', quantity: 1, price: 0 }]);
    expect(toOrder('shopee', SmOrderRowSchema.parse(orders.shopee)).platformOrderId).toBe('261213TEST0001');
  });

  test('product rows become one variant with price and stock', () => {
    expect(toProduct({ productId: '1', name: 'Nồi 20cm', sku: 'N20', priceMin: 200000, priceMax: 220000, stock: 5 })).toEqual({
      platformProductId: '1',
      name: 'Nồi 20cm',
      variants: [{ name: 'Nồi 20cm', sku: 'N20', price: 200000, stock: 5 }],
    });
  });

  test('schema rejects a search row without conversationId', () => {
    const bad = { items: [{ _id: 'x', timeLasted: '2026-12-13T00:00:00Z' }], total: 1 };
    expect(SmSearchResultSchema.safeParse(bad).success).toBe(false);
  });
});

test('a TikTok photo (file_image) is a photo, not an unknown message', () => {
  expect(toMessage('c', { _id: 'm', sendBy: 'customer', type: 'file_image', text: '', timeChat: '2026-12-21T03:24:32.317Z' })).toMatchObject({ kind: 'image', text: null });
});
