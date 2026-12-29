import { describe, expect, test } from 'vitest';
import { DEFAULT_LIMITS, unusualOrders, type OrderFacts, type ShopOrders, type UnusualLimits } from './unusual';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-29T05:00:00.000Z');
const OFF: UnusualLimits = { shipDays: null, deliveryDays: null, largeTimes: null, priceBelow: null, buyerLost: null, rateTimes: null };
const pan = { name: 'Chảo vân đá', variant: '26cm', quantity: 1, price: 200_000 };

let seq = 0;
const order = (daysAgo: number, over: Partial<OrderFacts> = {}): OrderFacts => ({ id: `o${++seq}`, buyerId: '', status: 'completed', total: 200_000, items: [pan], at: NOW - daysAgo * DAY, ...over });
/** One finished order a day or more, days 8 to 60. */
const history = (n: number, over: Partial<OrderFacts> = {}) => Array.from({ length: n }, (_, i) => order(8 + ((i * 52) / n), over));
const look = (orders: OrderFacts[], limits: Partial<UnusualLimits>, shop: Partial<ShopOrders> = {}) =>
  unusualOrders({ orders, asOf: NOW, completeFrom: NOW - 60 * DAY, ...shop }, { ...OFF, ...limits }).map((u) => [u.orderId, u.reason, u.detail.replaceAll('\u00a0', ' ')]);

describe('waiting', () => {
  const both = { shipDays: 3, deliveryDays: 10 };

  test('names how long an order has waited to be sent, or been on its way', () => {
    const orders = [order(4, { id: 'ship', status: 'to_ship' }), order(5.9, { id: 'confirm', status: 'to_confirm' }), order(12, { id: 'way', status: 'shipping' })];
    expect(look(orders, both).toSorted()).toEqual([
      ['confirm', 'late_to_ship', 'Khách đặt đã 5 ngày mà shop chưa gửi hàng (báo từ 3 ngày)'],
      ['ship', 'late_to_ship', 'Khách đặt đã 4 ngày mà shop chưa gửi hàng (báo từ 3 ngày)'],
      ['way', 'slow_delivery', 'Khách đặt đã 12 ngày mà hàng vẫn đang giao (báo từ 10 ngày)'],
    ]);
  });

  test('not before the limit, not once it is over, and not from data too old to be true', () => {
    expect(look([order(2.9, { status: 'to_ship' }), order(9.9, { status: 'shipping' }), order(20), order(4, { status: 'unpaid' }), order(61.5, { status: 'to_ship' })], both)).toEqual([]);
  });

  test('time since the last read is not counted as waiting', () => {
    expect(look([order(4, { status: 'to_ship' })], both, { asOf: NOW - 2 * DAY })).toEqual([]);
  });
});

describe('large orders', () => {
  const big = order(1, { id: 'big', status: 'to_ship', total: 2_600_000, items: [{ ...pan, quantity: 13 }] });

  test('a total and a quantity far above the normal order, with both figures', () => {
    expect(look([...history(40), big], { largeTimes: 5 })).toEqual([
      ['big', 'large_order', 'Tổng 2.600.000 ₫, gấp 13 lần đơn thường của shop (200.000 ₫, tính từ 40 đơn). Mua 13 sản phẩm, đơn thường của shop chỉ 1 (tính từ 40 đơn)'],
    ]);
  });

  test('nothing is normal yet in a shop with few orders', () => {
    expect(look([...history(29), big], { largeTimes: 5 })).toEqual([]);
  });

  test('a big set the shop sells regularly is not unusual, nor is an order already sent', () => {
    const set = order(1, { status: 'to_ship', total: 1_290_000 });
    expect(look([...history(60), ...history(2, { total: 1_290_000 }), set], { largeTimes: 5 })).toEqual([]);
    expect(look([...history(40), { ...big, status: 'shipping' }], { largeTimes: 5 })).toEqual([]);
  });
});

describe('low prices', () => {
  const sold = (price: number, daysAgo: number, id = `p${++seq}`) => order(daysAgo, { id, status: 'to_ship', total: price, items: [{ ...pan, price }] });

  test("a price far below the product's own, with both prices", () => {
    expect(look([...history(12), sold(80_000, 1, 'low')], { priceBelow: 50 })).toEqual([
      ['low', 'low_price', 'Chảo vân đá (26cm) bán 80.000 ₫, thấp hơn 60% so với giá thường 200.000 ₫ (tính từ 12 lần bán)'],
    ]);
  });

  test('not from too few sales, not for another size, and not for a normal discount', () => {
    expect(look([...history(9), sold(80_000, 1)], { priceBelow: 50 })).toEqual([]);
    expect(look([...history(12), order(1, { items: [{ ...pan, variant: '18cm', price: 80_000 }] })], { priceBelow: 50 })).toEqual([]);
    expect(look([...history(12), sold(140_000, 1)], { priceBelow: 50 })).toEqual([]);
  });

  test('a sale is told for its first orders, then it is simply the price', () => {
    const sale = Array.from({ length: 20 }, (_, i) => sold(90_000, 6 - i * 0.2));
    expect(look([...history(12), ...sale], { priceBelow: 50 })).toHaveLength(5);
  });

  test('without line prices the total of a one-product order counts, and only against others like it', () => {
    const noPrice = { items: [{ ...pan, price: 0 }] };
    expect(look([...history(12, noPrice), order(1, { id: 'low', total: 90_000, ...noPrice })], { priceBelow: 50 })).toMatchObject([['low', 'low_price', expect.stringContaining('90.000 ₫ (tính từ tổng đơn)')]]);
    expect(look([...history(12), order(1, { total: 90_000, ...noPrice })], { priceBelow: 50 })).toEqual([]);
    // Two products and no prices: nobody knows what either cost.
    expect(look([...history(12, noPrice), order(1, { total: 1_000, items: [{ ...pan, price: 0 }, { ...pan, name: 'Vá', price: 0 }] })], { priceBelow: 50 })).toEqual([]);
  });
});

describe('buyers who keep cancelling or returning', () => {
  const by = (buyerId: string, ...list: [number, OrderFacts['status'], string?][]) => list.map(([d, status, id]) => order(d, { buyerId, status, ...(id && { id }) }));

  test('told on their newest order', () => {
    expect(look(by('u1', [30, 'cancelled'], [20, 'return_refund'], [15, 'completed'], [10, 'cancelled'], [1, 'to_ship', 'new']), { buyerLost: 3 })).toEqual([
      ['new', 'repeat_buyer', 'Khách này có 2 đơn hủy và 1 đơn trả trong 5 đơn đặt 90 ngày qua'],
    ]);
  });

  test('not a good customer, not someone unknown, and not long after', () => {
    expect(look(by('u1', [40, 'cancelled'], [30, 'cancelled'], [25, 'completed'], [20, 'completed'], [15, 'completed'], [10, 'cancelled'], [2, 'completed'], [1, 'to_ship']), { buyerLost: 3 })).toEqual([]);
    expect(look(by('', [30, 'cancelled'], [20, 'cancelled'], [1, 'cancelled']), { buyerLost: 3 })).toEqual([]);
    expect(look(by('u1', [30, 'cancelled'], [20, 'cancelled'], [10, 'cancelled']), { buyerLost: 3 })).toEqual([]);
    expect(look(by('u1', [30, 'cancelled'], [20, 'cancelled'], [10, 'cancelled'], [1, 'completed']), { buyerLost: 3 })).toEqual([]);
  });
});

describe('a jump in cancelled or returned orders', () => {
  /** `lost` of `n` orders of the last week cancelled. */
  const week = (n: number, lost: number, over: Partial<OrderFacts> = {}) => Array.from({ length: n }, (_, i) => order(6 - i * 0.4, { ...over, ...(i < lost && { status: 'cancelled' }), id: `w${i}` }));
  const before = history(80).map((o, i) => (i % 20 === 0 ? { ...o, status: 'cancelled' as const } : o));
  const vung = [{ name: 'Vung kính', quantity: 1, price: 50_000 }];

  test('one warning for the product, on its last cancelled order', () => {
    expect(look([...before, ...week(12, 6)], { rateTimes: 2 })).toEqual([['w5', 'cancel_rate', expect.stringMatching(/^Chảo vân đá: 6 trong 12 đơn đặt 7 ngày qua bị hủy \(50%\), trước đó chỉ \d%$/)]]);
  });

  test('the whole shop when no single product explains it', () => {
    const other = before.map((o, i) => ({ ...o, items: [{ ...pan, name: `Nồi ${i % 9}` }] }));
    const mixed = week(12, 6).map((o, i) => ({ ...o, items: [{ ...pan, name: `Nồi ${i % 9}` }] }));
    expect(look([...other, ...mixed], { rateTimes: 2 })).toEqual([['w5', 'cancel_rate', expect.stringMatching(/^Cả shop: 6 trong 12 đơn/)]]);
  });

  test('stays on the order it was told on while the jump lasts', () => {
    const anchors = new Map([['cancel_rate|chao van da', ['w2']]]);
    expect(look([...before, ...week(12, 6)], { rateTimes: 2 }, { anchors })).toEqual([['w2', 'cancel_rate', expect.any(String)]]);
  });

  test('not from few orders, a small rise, or days whose orders are not all known', () => {
    expect(look([...before, ...week(9, 6)], { rateTimes: 2 })).toEqual([]);
    expect(look([...before, ...week(12, 3)], { rateTimes: 2 })).toEqual([]);
    expect(look([...before.slice(0, 10), ...week(12, 6)], { rateTimes: 2 })).toEqual([]);
    expect(look([...before, ...week(12, 6)], { rateTimes: 2 }, { completeFrom: NOW - 5 * DAY })).toEqual([]);
    expect(look([...before, ...week(12, 6, { items: vung })], { rateTimes: null })).toEqual([]);
  });

  test('returns are told apart from cancellations', () => {
    const back = Array.from({ length: 12 }, (_, i) => order(13 - i, { id: `r${i}`, status: i < 5 ? 'return_refund' : 'completed' }));
    const old = Array.from({ length: 60 }, (_, i) => order(15 + i * 0.7));
    expect(look([...old, ...back], { rateTimes: 2 })).toMatchObject([['r4', 'return_rate', expect.stringContaining('5 trong 12 đơn đặt 14 ngày qua bị trả')]]);
  });
});

test('an ordinary shop raises nothing with the default limits', () => {
  const orders = [...history(100).map((o, i) => (i % 15 === 0 ? { ...o, status: 'cancelled' as const } : o)), ...Array.from({ length: 14 }, (_, i) => order(i * 0.5, { status: i < 5 ? 'to_ship' : 'shipping' }))];
  expect(unusualOrders({ orders, asOf: NOW, completeFrom: NOW - 60 * DAY }, DEFAULT_LIMITS)).toEqual([]);
});
