import { beforeEach, describe, expect, test } from 'vitest';
import { financeFixture } from './test-helpers';

const PAN = 'Chảo vân đá';
const POT = 'Nồi inox';
let f: ReturnType<typeof financeFixture>;
let a: string;
const always = '2026-01-01';
const price = (name: string, cost: number, appliesFrom = always) => f.prices.add([{ name, cost, appliesFrom }], 'manual');
const december = (shops = [a], everything = true) => f.scope(shops, '2026-12-01', '2026-12-31', everything);
/** Settled sales outside December, so that they only serve the estimate: fees are 12% of 100.000 ₫ each. */
const settledBefore = (count: number, shop = a) => {
  for (let i = 0; i < count; i++) f.settle(shop, f.order(shop, '2026-11-10', 100_000), { commission: 8_000, paymentFee: 4_000, net: 88_000 });
};

beforeEach(() => {
  f = financeFixture();
  a = f.shop('shopee', 'A');
});

test('every step from sales to net profit', () => {
  price(PAN, 95_000);
  const o = f.order(a, '2026-12-10', 400_000, [{ quantity: 2, price: 200_000 }]);
  f.settle(a, o, { commission: 32_000, paymentFee: 16_000, net: 352_000 });
  f.costs.add({ kind: 'ads', amount: 20_000, spread: 'day', onDay: '2026-12-10', shopId: a });
  f.costs.add({ kind: 'rent', amount: 31_000, spread: 'month', onDay: '2026-12-01' });
  f.costs.add({ kind: 'packaging', amount: 5_000, spread: 'day', onDay: '2026-12-11' });
  // 400.000 − 2 × 95.000 = 210.000; − 48.000 − 20.000 − 36.000 = 106.000
  expect(f.finance.figures(december())).toEqual({
    sales: 400_000,
    coveredSales: 400_000,
    goods: 190_000,
    fees: 48_000,
    feesEstimated: 0,
    ordersEstimated: 0,
    feeParts: { commission: 32_000, paymentFee: 16_000 },
    ads: 20_000,
    operating: 36_000,
    sharedLeftOut: 0,
    gross: 210_000,
    net: 106_000,
    ordersWithoutCost: 0,
    salesWithoutCost: 0,
    ordersWithoutFees: 0,
    salesWithoutFees: 0,
    gaps: [],
    received: 352_000,
    returnedFees: 0,
    refunds: 0,
  });
});

test('a cost price that changes on the 15th charges each order what it cost that day', () => {
  price(PAN, 90_000);
  f.settle(a, f.order(a, '2026-12-14', 200_000), { commission: 0, net: 200_000 });
  f.settle(a, f.order(a, '2026-12-15', 200_000), { commission: 0, net: 200_000 });
  expect(f.finance.figures(december()).goods).toBe(180_000);
  price(PAN, 110_000, '2026-12-15');
  expect(f.finance.figures(december()).goods).toBe(90_000 + 110_000);
});

test('an order just after midnight in Vietnam belongs to the new day, although it is still the 14th in UTC', () => {
  price(PAN, 90_000);
  price(PAN, 110_000, '2026-12-15');
  f.settle(a, f.order(a, '2026-12-15', 200_000, [{}], { createdAt: '2026-12-14T17:30:00.000Z' }), { commission: 0, net: 200_000 });
  expect(f.finance.figures(december()).goods).toBe(110_000);
});

test('an order with one line of unknown cost is left out whole, and said', () => {
  price(PAN, 95_000);
  const known = f.order(a, '2026-12-10', 900_000, [{ quantity: 4, price: 225_000 }]);
  const half = f.order(a, '2026-12-11', 200_000, [{ price: 120_000 }, { name: POT, price: 80_000 }]);
  f.settle(a, known, { commission: 90_000, net: 810_000 });
  f.settle(a, half, { commission: 20_000, net: 180_000 });
  const x = f.finance.figures(december());
  expect(x).toMatchObject({ sales: 1_100_000, coveredSales: 900_000, goods: 380_000, fees: 90_000, gross: 520_000, ordersWithoutCost: 1, salesWithoutCost: 200_000, ordersWithoutFees: 0 });
  expect(x.gaps).toEqual(['goods', 'ads', 'operating']);
  // What the platform paid is known whether or not the goods are.
  expect(x.received).toBe(990_000);
});

test('an order that names only its first product has an unknown cost', () => {
  price(PAN, 95_000);
  f.order(a, '2026-12-10', 300_000, [{ price: 100_000 }, { name: '+2 món khác', unnamed: true }]);
  f.order(a, '2026-12-10', 300_000, []);
  expect(f.finance.figures(december())).toMatchObject({ ordersWithoutCost: 2, goods: null, gross: null, net: null });
});

test('returned, cancelled and unpaid orders cost no goods; what the platform kept for them comes off profit', () => {
  price(PAN, 95_000);
  f.settle(a, f.order(a, '2026-12-10', 200_000), { commission: 20_000, net: 180_000 });
  const back = f.order(a, '2026-12-10', 200_000, [{}], { status: 'return_refund' });
  f.settle(a, back, { commission: 0, returnCost: 30_000, net: -30_000 });
  f.order(a, '2026-12-10', 200_000, [{}], { status: 'cancelled' });
  f.order(a, '2026-12-10', 200_000, [{}], { status: 'unpaid' });
  expect(f.finance.figures(december())).toMatchObject({ sales: 200_000, goods: 95_000, fees: 20_000, net: 55_000, received: 150_000, returnedFees: 30_000, ordersWithoutCost: 0, ordersWithoutFees: 0 });
});

describe('fees of orders the platform has not settled', () => {
  beforeEach(() => price(PAN, 40_000));

  test('20 settled orders are enough to estimate from', () => {
    settledBefore(20);
    f.order(a, '2026-12-10', 200_000);
    // 12% of 200.000
    expect(f.finance.figures(december())).toMatchObject({ fees: 24_000, feesEstimated: 24_000, ordersEstimated: 1, feeParts: {}, coveredSales: 200_000, net: 136_000, received: null });
  });

  test('19 are not', () => {
    settledBefore(19);
    f.order(a, '2026-12-10', 200_000);
    const x = f.finance.figures(december());
    expect(x).toMatchObject({ fees: null, feesEstimated: 0, ordersEstimated: 0, coveredSales: 0, goods: null, net: null, ordersWithoutFees: 1, salesWithoutFees: 200_000 });
    expect(x.gaps).toContain('fees');
  });

  test('another shop’s orders, returned orders and those settled over 90 days ago do not count', () => {
    settledBefore(19);
    settledBefore(5, f.shop('shopee', 'B'));
    f.settle(a, f.order(a, '2026-11-10', 100_000, [{}], { status: 'return_refund' }), { commission: 50_000, net: 50_000 });
    f.settle(a, f.order(a, '2026-08-01', 100_000), { settledAt: '2026-09-29T03:00:00.000Z', commission: 50_000, net: 50_000 });
    f.order(a, '2026-12-10', 200_000);
    expect(f.finance.figures(december()).fees).toBeNull();
  });

  test('settled and unsettled orders side by side', () => {
    settledBefore(20);
    f.settle(a, f.order(a, '2026-12-10', 200_000), { commission: 20_000, net: 180_000 });
    f.order(a, '2026-12-11', 100_000);
    // December's settled order also teaches the estimate: (20 × 12.000 + 20.000) / (20 × 100.000 + 200.000)
    const estimate = Math.round((100_000 * 260_000) / 2_200_000);
    expect(f.finance.figures(december())).toMatchObject({ fees: 20_000 + estimate, feesEstimated: estimate, ordersEstimated: 1, feeParts: { commission: 20_000 } });
  });

  test('a payout line that names no deduction leaves the fees unknown, not 0', () => {
    f.settle(a, f.order(a, '2026-12-10', 200_000), { net: 170_000 });
    expect(f.finance.figures(december())).toMatchObject({ fees: null, ordersWithoutFees: 1, received: 170_000 });
  });
});

test('an order settled, then refunded in a later payout, has the fees of both and is charged once', () => {
  price(PAN, 95_000);
  const o = f.order(a, '2026-12-05', 500_000);
  f.settle(a, o, { settledAt: '2026-12-10T03:00:00.000Z', gross: 500_000, commission: 40_000, paymentFee: 20_000, net: 440_000 });
  f.settle(a, o, { settledAt: '2026-12-20T03:00:00.000Z', refund: 100_000, commission: -8_000, returnCost: 15_000, net: -107_000 });
  const x = f.finance.figures(december());
  expect(x).toMatchObject({ sales: 500_000, goods: 95_000, fees: 67_000, feeParts: { commission: 32_000, paymentFee: 20_000, returnCost: 15_000 }, received: 333_000 });
  // Sales are the order's total, so what went back to the buyer comes off profit: 500.000 − 95.000 − 67.000 − 100.000.
  expect(x).toMatchObject({ refunds: 100_000, net: 238_000 });
});

test('a refund on an order profit is not worked out from is not charged to the others', () => {
  price(PAN, 95_000);
  f.settle(a, f.order(a, '2026-12-05', 900_000, [{}]), { commission: 0, net: 900_000 });
  f.settle(a, f.order(a, '2026-12-06', 100_000, [{ name: POT }]), { commission: 0, refund: 40_000, net: 60_000 });
  expect(f.finance.figures(december())).toMatchObject({ coveredSales: 900_000, refunds: 0, net: 805_000 });
  // Chi phí counts every order, whether or not its goods have a cost price.
  expect(f.finance.fees(december()).refunds).toBe(40_000);
});

describe('refunds, and what they are taken from', () => {
  // Lazada's order total leaves out the piece that came back; its payouts pay for all pieces, then take one back.
  const order = () => {
    price(PAN, 90_000);
    const o = f.order(a, '2026-12-10', 200_000);
    return (gross: number | null) => {
      f.settle(a, o, { settledAt: '2026-12-15T03:00:00.000Z', ...(gross && { gross }), commission: 24_000, net: 276_000 });
      f.settle(a, o, { settledAt: '2026-12-20T03:00:00.000Z', refund: 100_000, commission: -8_000, net: -92_000 });
    };
  };
  test.each([300_000, null])('a piece the order total already leaves out is not taken off again (sales in the file: %s)', (gross) => {
    order()(gross);
    // 200.000 − 90.000 − 16.000
    expect(f.finance.figures(december())).toMatchObject({ sales: 200_000, fees: 16_000, refunds: 0, net: 94_000, received: 184_000 });
    expect(f.finance.fees(december())).toMatchObject({ refunds: 0 });
  });
  test('a refund on an order whose total still holds everything is', () => {
    price(PAN, 90_000);
    const o = f.order(a, '2026-12-10', 300_000);
    f.settle(a, o, { gross: 300_000, refund: 100_000, commission: 16_000, net: 184_000 });
    expect(f.finance.figures(december())).toMatchObject({ refunds: 100_000, net: 94_000 });
  });

  test('an order of which only a later refund is in the files has not told its fees yet', () => {
    price(PAN, 95_000);
    const o = f.order(a, '2026-12-10', 500_000);
    f.settle(a, o, { refund: 100_000, commission: -8_000, returnCost: 15_000, net: -107_000 });
    expect(f.finance.figures(december())).toMatchObject({ fees: null, ordersWithoutFees: 1, net: null });
    settledBefore(20);
    // 12% of 500.000, marked as an estimate; the refund is known.
    expect(f.finance.figures(december())).toMatchObject({ fees: 60_000, feesEstimated: 60_000, ordersEstimated: 1, refunds: 100_000, net: 245_000 });
  });
  test('such orders don’t pull down what the platform usually takes', () => {
    price(PAN, 95_000);
    settledBefore(20);
    for (let i = 0; i < 20; i++) f.settle(a, f.order(a, '2026-11-11', 100_000), { refund: 50_000, commission: -4_000, net: -46_000 });
    f.order(a, '2026-12-10', 200_000);
    expect(f.finance.figures(december())).toMatchObject({ fees: 24_000, ordersEstimated: 1 });
  });
});

test('the same order read again is still one order', () => {
  price(PAN, 95_000);
  const line = { platformOrderId: 'x1', settledAt: '2026-12-10T03:00:00.000Z', commission: 20_000, net: 180_000, naturalKey: 'same' };
  for (let i = 0; i < 2; i++) {
    f.order(a, '2026-12-05', 200_000, [{}], { platformOrderId: 'x1' });
    f.settlements.add(a, [line]);
  }
  expect(f.finance.figures(december())).toMatchObject({ sales: 200_000, goods: 95_000, fees: 20_000, received: 180_000 });
});

test('two shops can have orders with one number, each with its own fees', () => {
  price(PAN, 50_000);
  const b = f.shop('tiktok', 'B');
  for (const [shop, commission] of [[a, 10_000], [b, 30_000]] as const) {
    f.order(shop, '2026-12-05', 200_000, [{}], { platformOrderId: 'same' });
    f.settle(shop, 'same', { commission, net: 200_000 - commission });
  }
  expect(f.finance.figures(december([a, b])).fees).toBe(40_000);
  expect(f.finance.figures(december([b], false)).fees).toBe(30_000);
});

describe('costs that belong to no order', () => {
  test('a week carries its share of a monthly rent, also over the end of the month', () => {
    f.costs.add({ kind: 'rent', amount: 6_200_000, spread: 'month', onDay: '2026-12-01' });
    f.costs.add({ kind: 'rent', amount: 3_100_000, spread: 'month', onDay: '2027-01-01' });
    expect(f.finance.figures(f.scope([a], '2026-12-07', '2026-12-13')).operating).toBe(1_400_000);
    // 4 days of December and 3 of January: 4 × 200.000 + 3 × 100.000
    expect(f.finance.figures(f.scope([a], '2026-12-28', '2027-01-03')).operating).toBe(1_100_000);
  });

  test('a shared cost counts with everything shown; under a filter it is left out and said', () => {
    const b = f.shop('tiktok', 'B');
    price(PAN, 95_000);
    f.settle(a, f.order(a, '2026-12-10', 200_000), { commission: 20_000, net: 180_000 });
    f.costs.add({ kind: 'wages', amount: 50_000, spread: 'day', onDay: '2026-12-10' });
    f.costs.add({ kind: 'packaging', amount: 5_000, spread: 'day', onDay: '2026-12-10', shopId: a });
    f.costs.add({ kind: 'shipping', amount: 7_000, spread: 'day', onDay: '2026-12-10', shopId: b });
    expect(f.finance.figures(december([a, b]))).toMatchObject({ operating: 62_000, sharedLeftOut: 0, net: 23_000 });
    expect(f.finance.figures(december([a], false))).toMatchObject({ operating: 5_000, sharedLeftOut: 50_000, net: 80_000 });
  });

  test('a platform’s cost counts for the platform, and is a shared one for only some of its shops', () => {
    const a2 = f.shop('shopee', 'A2');
    const b = f.shop('tiktok', 'B');
    f.costs.add({ kind: 'ads', amount: 30_000, spread: 'day', onDay: '2026-12-10', platform: 'shopee' });
    expect(f.finance.figures(december([a, a2], false))).toMatchObject({ ads: 30_000, sharedLeftOut: 0 });
    expect(f.finance.figures(december([a], false))).toMatchObject({ ads: null, sharedLeftOut: 30_000 });
    expect(f.finance.figures(december([b], false))).toMatchObject({ ads: null, sharedLeftOut: 0 });
    expect(f.finance.figures(december([a, a2, b]))).toMatchObject({ ads: 30_000, sharedLeftOut: 0 });
  });

  test('with everything shown, a platform’s cost counts although one of its shops is not read', () => {
    price(PAN, 95_000);
    f.settle(a, f.order(a, '2026-12-10', 200_000), { commission: 20_000, net: 180_000 });
    f.repo.create({ platform: 'shopee', displayName: 'Chưa đọc' });
    f.costs.add({ kind: 'ads', amount: 50_000, spread: 'day', onDay: '2026-12-10', platform: 'shopee' });
    expect(f.finance.figures(december([a]))).toMatchObject({ ads: 50_000, sharedLeftOut: 0, net: 35_000 });
    expect(f.finance.figures(december([a], false))).toMatchObject({ ads: null, sharedLeftOut: 50_000 });
  });
  test('with everything shown, costs of shops whose sales are unknown are left out and said', () => {
    price(PAN, 95_000);
    f.settle(a, f.order(a, '2026-12-10', 200_000), { commission: 20_000, net: 180_000 });
    const lazada = f.repo.create({ platform: 'lazada', displayName: 'Chưa đọc' }).id;
    f.costs.add({ kind: 'ads', amount: 50_000, spread: 'day', onDay: '2026-12-10', platform: 'lazada' });
    f.costs.add({ kind: 'packaging', amount: 5_000, spread: 'day', onDay: '2026-12-10', shopId: lazada });
    expect(f.finance.figures(december([a]))).toMatchObject({ ads: null, operating: null, sharedLeftOut: 55_000, net: 85_000 });
    // Nothing to do with Shopee, so nothing to say there.
    expect(f.finance.figures(december([a], false))).toMatchObject({ sharedLeftOut: 0 });
  });
  test('no ads entered is not known; ads of 0 is none', () => {
    expect(f.finance.figures(december())).toMatchObject({ ads: null, operating: null });
    expect(f.finance.figures(december()).gaps).toEqual(['ads', 'operating']);
    f.costs.add({ kind: 'ads', amount: 0, spread: 'month', onDay: '2026-12-01' });
    expect(f.finance.figures(december())).toMatchObject({ ads: 0, gaps: ['operating'] });
  });
});

describe('how much of sales profit must cover', () => {
  /** `covered` of 1.000.000 ₫ has a known cost. */
  const sell = (covered: number) => {
    price(PAN, 100_000);
    f.settle(a, f.order(a, '2026-12-10', covered), { commission: 50_000, net: covered - 50_000 });
    f.settle(a, f.order(a, '2026-12-10', 1_000_000 - covered, [{ name: POT }]), { commission: 0, net: 1_000_000 - covered });
    return f.finance.figures(december());
  };

  test('80% is enough', () => {
    expect(sell(800_000)).toMatchObject({ coveredSales: 800_000, goods: 100_000, gross: 700_000, net: 650_000 });
  });
  test('just below is not', () => {
    expect(sell(799_999)).toMatchObject({ coveredSales: 799_999, goods: 100_000, fees: 50_000, gross: null, net: null, salesWithoutCost: 200_001 });
  });
});

test('nothing sold: the costs are a loss', () => {
  f.costs.add({ kind: 'rent', amount: 3_100_000, spread: 'month', onDay: '2026-12-01' });
  expect(f.finance.figures(december())).toMatchObject({ sales: 0, goods: 0, fees: 0, gross: 0, net: -3_100_000 });
});

test('no shop whose orders are read: nothing is known, whatever its old orders say', () => {
  const b = f.repo.create({ platform: 'lazada', displayName: 'B' }).id;
  price(PAN, 95_000);
  f.order(b, '2026-12-10', 200_000);
  expect(f.finance.figures(december([b], false))).toMatchObject({ sales: 0, goods: null, fees: null, gross: null, net: null, received: null, ordersWithoutCost: 0 });
});

test('what is typed in shows at once', () => {
  f.settle(a, f.order(a, '2026-12-10', 200_000), { commission: 20_000, net: 180_000 });
  expect(f.finance.figures(december()).net).toBeNull();
  price(PAN, 95_000);
  expect(f.finance.figures(december()).net).toBe(85_000);
  f.prices.correct(f.prices.all()[0]!.id, 100_000);
  expect(f.finance.figures(december()).net).toBe(80_000);
});

describe('profit per product', () => {
  test('an order’s fees are shared over its lines by their sales', () => {
    price(PAN, 90_000);
    price(POT, 150_000);
    const o = f.order(a, '2026-12-10', 500_000, [{ quantity: 1, price: 200_000 }, { name: POT, price: 300_000 }]);
    f.settle(a, o, { commission: 50_000, net: 450_000 });
    expect(f.finance.products(december(), 10)).toEqual({
      top: [
        { key: 'noi inox', name: POT, units: 1, profit: 300_000 - 150_000 - 30_000, unitsLeftOut: 0 },
        { key: 'chao van da', name: PAN, units: 1, profit: 200_000 - 90_000 - 20_000, unitsLeftOut: 0 },
      ],
      unknown: 0,
    });
  });

  test('a voucher is shared too, so the products add up to the orders', () => {
    price(PAN, 90_000);
    price(POT, 150_000);
    // Lines of 500.000, of which the buyer paid 450.000.
    const o = f.order(a, '2026-12-10', 450_000, [{ price: 200_000 }, { name: POT, price: 300_000 }]);
    f.settle(a, o, { commission: 33_333, net: 416_667 });
    const { top } = f.finance.products(december(), 10);
    expect(top.map((p) => p.profit)).toEqual([270_000 - 150_000 - 20_000, 180_000 - 90_000 - 13_333]);
    expect(top.reduce((n, p) => n + p.profit, 0)).toBe(f.finance.figures(december()).net);
  });

  test('only lines of known cost have a profit; a product with none is counted', () => {
    price(PAN, 90_000);
    f.settle(a, f.order(a, '2026-12-10', 500_000, [{ price: 200_000 }, { name: POT, price: 300_000 }]), { commission: 50_000, net: 450_000 });
    // No fees known here, and too few settled orders to estimate them.
    f.order(a, '2026-12-11', 600_000, [{ quantity: 3, price: 200_000 }]);
    expect(f.finance.products(december(), 10)).toEqual({ top: [{ key: 'chao van da', name: PAN, units: 1, profit: 90_000, unitsLeftOut: 3 }], unknown: 1 });
  });

  test('lines without a price can’t share an order; a gift can', () => {
    price(PAN, 90_000);
    price(POT, 10_000);
    f.settle(a, f.order(a, '2026-12-10', 500_000, [{ price: 0 }, { name: POT, price: 300_000 }]), { commission: 0, net: 500_000 });
    expect(f.finance.products(december(), 10)).toEqual({ top: [], unknown: 2 });
    f.settle(a, f.order(a, '2026-12-11', 200_000, [{ price: 200_000 }, { name: POT, price: 0 }]), { commission: 20_000, net: 180_000 });
    expect(f.finance.products(december(), 1)).toEqual({ top: [{ key: 'chao van da', name: PAN, units: 1, profit: 90_000, unitsLeftOut: 1 }], unknown: 0 });
    expect(f.finance.products(december(), 10).top[1]).toMatchObject({ name: POT, profit: -10_000 });
  });
});

test('in-store sales have no platform fees, which is known and not estimated', () => {
  price(PAN, 95_000);
  const x = f.finance.judge({ total: 200_000, items: [{ name: PAN, quantity: 1, price: 200_000 }], day: '2026-12-10', shopId: 'counter', platform: 'store', id: 's1' });
  expect(x).toEqual({ goods: 95_000, costs: [95_000], fees: { total: 0, parts: {}, estimated: false } });
});

test("a voucher the platform paid for is no loss: sales, fees' share and profit count what the goods sold for", () => {
  price(PAN, 95_000);
  const o = f.order(a, '2026-12-10', 170_000, [{ quantity: 1, price: 200_000 }], { sales: 200_000 });
  f.settle(a, o, { commission: 32_000, net: 168_000 });
  expect(f.finance.figures(december())).toMatchObject({ sales: 200_000, goods: 95_000, fees: 32_000, net: 73_000 });
});
