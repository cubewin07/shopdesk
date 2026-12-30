import { describe, expect, test } from 'vitest';
import type { PageOrder } from './order-page';
import { toTikTokOrder } from './orders';

const READ = '2026-12-30T05:00:00.000Z';
const line = (over: Partial<PageOrder['lines'][number]> = {}) => ({ name: 'Nắp kính ví dụ', variant: 'Nắp kính 16cm, Mặc định', sku: 'NK16', quantity: 2, price: '50000', status: 111, ...over });
const raw = (over: Partial<PageOrder> = {}): PageOrder => ({ id: '580000000000000001', createdAt: '1798430400', total: '108000', currency: 'VND', status: 111, tracking: [], lines: [line()], ...over });

describe('toTikTokOrder', () => {
  test('every line keeps its size, SKU, quantity and the price of one piece', () => {
    expect(toTikTokOrder(raw({ lines: [line(), line({ name: 'Chảo ví dụ', variant: '28 CM ', sku: '', quantity: 1, price: '300000' })], tracking: ['860000000001'] }), READ)).toEqual({
      platformOrderId: '580000000000000001',
      sourceId: '580000000000000001',
      buyerId: '',
      status: 'to_ship',
      platformStatus: '111',
      total: 108000,
      currency: 'VND',
      items: [
        { name: 'Nắp kính ví dụ', variant: 'Nắp kính 16cm, Mặc định', sku: 'NK16', quantity: 2, price: 50000 },
        { name: 'Chảo ví dụ', variant: '28 CM', quantity: 1, price: 300000 },
      ],
      trackingNo: '860000000001',
      createdAt: '2026-12-28T04:00:00.000Z',
      updatedAt: READ,
    });
  });

  test.each([
    [100, 'unpaid'],
    [105, 'to_confirm'],
    [111, 'to_ship'],
    [112, 'to_ship'],
    [114, 'shipping'],
    [121, 'shipping'],
    [122, 'delivered'],
    [130, 'completed'],
    [140, 'cancelled'],
    [999, 'other'],
  ])("TikTok's state %i is %s", (status, expected) => {
    expect(toTikTokOrder(raw({ status }), READ)).toMatchObject({ status: expected, platformStatus: String(status) });
  });

  test('a cancelled line of an order that goes on is left out; a cancelled order keeps its lines', () => {
    const lines = [line(), line({ name: 'Bỏ', status: 140 })];
    expect(toTikTokOrder(raw({ lines }), READ).items.map((i) => i.name)).toEqual(['Nắp kính ví dụ']);
    expect(toTikTokOrder(raw({ status: 140, lines: lines.map((l) => ({ ...l, status: 140 })) }), READ).items).toHaveLength(2);
  });

  test.each([
    ['an id that is not a number', { id: 'abc' }],
    ['a time in milliseconds', { createdAt: '1798430400000' }],
    ['a formatted price', { total: '108.000₫' }],
    ['another currency', { currency: 'USD' }],
    ['no lines', { lines: [] }],
    ['a line without a quantity', { lines: [line({ quantity: 0 })] }],
  ])('refuses %s', (_what, over) => {
    expect(() => toTikTokOrder(raw(over as Partial<PageOrder>), READ)).toThrow();
  });
});
