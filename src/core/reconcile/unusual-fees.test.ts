import { expect, test } from 'vitest';
import { unusualFees, usualFees, type ChargedOrder } from './unusual-fees';

/** Commission is 10% of sales, handling always 3.000 ₫. */
const normal = (i: number): ChargedOrder => ({ sales: 200_000 + i * 50_000, fees: { commission: 20_000 + i * 5_000, otherFee: 3_000 } });
const settled = Array.from({ length: 24 }, (_, i) => normal(i));
const plain = { cancelled: false, refunded: false };
const flags = (o: ChargedOrder, more: Partial<typeof plain> = {}, others = settled) => unusualFees({ ...o, ...plain, ...more }, usualFees([...others, o]), 1_000);

test('normal fees are not pointed out, however cheap or dear the order', () => {
  expect(flags({ sales: 40_000, fees: { commission: 4_000, otherFee: 3_000 } })).toEqual([]);
  expect(flags({ sales: 5_000_000, fees: { commission: 500_000, otherFee: 3_000 } })).toEqual([]);
});

test('far above the usual, with both figures', () => {
  expect(flags({ sales: 100_000, fees: { commission: 24_000 } })).toEqual([{ kind: 'high', part: 'commission', charged: 24_000, usual: 10_000, carrying: 25, orders: 25 }]);
  expect(flags({ sales: 900_000, fees: { commission: 90_000, otherFee: 9_000 } })).toMatchObject([{ kind: 'high', part: 'otherFee', charged: 9_000, usual: 3_000 }]);
  expect(flags({ sales: 100_000, fees: { commission: 19_000 } })).toEqual([]);
});

test('a kind of fee the other orders do not have', () => {
  expect(flags({ sales: 300_000, fees: { commission: 30_000, affiliate: 45_000 } })).toEqual([{ kind: 'new', part: 'affiliate', charged: 45_000, usual: 0, carrying: 1, orders: 25 }]);
  // One order in four has it: normal here, but too few to say how much is usual.
  const mixed = settled.map((o, i) => (i % 4 ? o : { ...o, fees: { ...o.fees, affiliate: 10_000 } }));
  expect(flags({ sales: 300_000, fees: { affiliate: 45_000 } }, {}, mixed)).toEqual([]);
});

test('with too few settled orders nothing is known to be usual', () => {
  expect(flags({ sales: 300_000, fees: { affiliate: 45_000 } }, {}, settled.slice(0, 10))).toEqual([]);
});

test('a cancelled order is charged nothing, normally', () => {
  expect(flags({ sales: 0, fees: { returnCost: 15_000 } }, { cancelled: true }, [])).toMatchObject([{ kind: 'cancelled', part: 'returnCost', charged: 15_000 }]);
  expect(flags({ sales: 0, fees: { returnCost: 900 } }, { cancelled: true }, [])).toEqual([]);
});

test('a refunded order is not held against ordinary ones', () => {
  expect(flags({ sales: 300_000, fees: { returnCost: 40_000 } }, { refunded: true })).toEqual([]);
});
