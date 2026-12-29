import { expect, test } from 'vitest';
import { DEFAULT_LIMITS, unusualOrders } from '../../core/orders/unusual';
import type { Product } from '../types';
import { demoOrders } from './demo-orders';

const product = (name: string, prices: number[]): Product => ({ platformProductId: name, name, variants: prices.map((price, i) => ({ name: `${20 + i * 4}cm`, price, stock: 5 })) }) as unknown as Product;
const PRODUCTS = [product('Chảo', [189_000, 219_000]), product('Nồi', [259_000, 349_000]), product('Quánh', [149_000]), product('Bộ nồi', [1_290_000])];

test('whatever the shop and the hour, its orders have exactly one price that looks like a mistake', () => {
  const day = Date.parse('2026-12-29T00:00:00.000Z');
  const odd = Array.from({ length: 300 }, (_, i) => ({ id: `shop-${i}`, now: day + (i % 24) * 3_600_000 })).filter(({ id, now }) => {
    const orders = demoOrders(id, PRODUCTS, now).map((o) => ({ id: o.platformOrderId, buyerId: '', status: o.status, total: o.total, items: o.items, at: Date.parse(o.createdAt) }));
    return unusualOrders({ orders, asOf: now, completeFrom: 0 }, DEFAULT_LIMITS).filter((u) => u.reason === 'low_price').length !== 1;
  });
  expect(odd).toEqual([]);
});
