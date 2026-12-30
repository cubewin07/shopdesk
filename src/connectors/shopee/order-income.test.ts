import { describe, expect, test } from 'vitest';
import income from '../../../test/fixtures/shopee/order-income.json';
import { IncomeFormatError, orderIncomeRequest, toSettlements } from './order-income';

type Line = { field_name: string; amount: number; sub_breakdown?: Line[] };
/** The fixture with something changed. */
function answer(change: (d: { data: { order_info: { released_time: number }; seller_income_breakdown: { breakdown: Line[] } | null; adjustment_info: { components: { description?: string; adj_complete_date: unknown; date: number; adjustment_amount: number; adjustment_breakdown: Line[] | null }[] } | null } }, group: (name: string) => Line) => void): unknown {
  const d = structuredClone(income) as unknown as Parameters<typeof change>[0];
  change(d, (name) => d.data.seller_income_breakdown!.breakdown.find((g) => g.field_name === name)!);
  return d;
}
const payment = (json: unknown) => toSettlements(json).lines[0]!;

test("says Shopee's own number of the order", () => {
  expect(toSettlements(income).sourceId).toBe('900000000000001');
});

test('asks by the code buyers see, for the income and its later changes', () => {
  expect(orderIncomeRequest('261210FAKE0001')).toEqual({ method: 'POST', path: '/api/v4/accounting/pc/seller_income/income_detail/get_order_income_components', body: { order_sn: '261210FAKE0001', components: [2, 5] } });
});

describe('what Shopee took off an order', () => {
  test('the payment, by kind of fee, in đồng', () => {
    expect(payment(income)).toMatchObject({
      platformOrderId: '261210FAKE0001',
      settledAt: '2026-12-18T13:20:00.000Z',
      naturalKey: 'read|261210FAKE0001',
      gross: 400_000,
      refund: 0,
      commission: 72_000,
      paymentFee: 24_000,
      shippingFee: 0,
      affiliate: 20_000,
      returnCost: 0,
      tax: 6_000,
      otherFee: 12_700,
      net: 265_300,
    });
  });

  test('a return after the payment is a line of its own, and gives fees back', () => {
    const { lines } = toSettlements(income);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatchObject({
      platformOrderId: '261210FAKE0001',
      settledAt: '2026-12-23T04:26:40.000Z',
      naturalKey: 'read|261210FAKE0001|1798000000|0',
      refund: 200_000,
      commission: -36_000,
      paymentFee: -12_000,
      shippingFee: 0,
      affiliate: 0,
      returnCost: 0,
      tax: -3_000,
      otherFee: 0,
      net: -149_000,
    });
  });

  test("an order Shopee hasn't paid has no lines: what it shows is a forecast", () => {
    expect(toSettlements(answer((d) => ((d.data.order_info.released_time = 0), (d.data.adjustment_info = null)))).lines).toEqual([]);
  });

  test("a change that isn't complete waits", () => {
    for (const date of ['', '0', null]) expect(toSettlements(answer((d) => (d.data.adjustment_info!.components[0]!.adj_complete_date = date))).lines).toHaveLength(1);
  });

  test('two changes at the same moment are two', () => {
    const { lines } = toSettlements(answer((d) => d.data.adjustment_info!.components.push(structuredClone(d.data.adjustment_info!.components[0]!))));
    expect(new Set(lines.map((l) => l.naturalKey)).size).toBe(3);
  });

  test('a change without lines is another fee, or money given', () => {
    const json = answer((d) => (d.data.adjustment_info!.components = [{ date: 1798000000, adj_complete_date: '1798000000', adjustment_amount: 5_000 * 100_000, adjustment_breakdown: null }]));
    expect(toSettlements(json).lines[1]).toMatchObject({ otherFee: -5_000, net: 5_000 });
  });
});

describe("Shopee's own names", () => {
  test('are kept with every amount that is not 0, and add up to the line', () => {
    const { lines } = toSettlements(income);
    expect(lines[0]!.charges).toContainEqual({ part: 'affiliate', name: 'AMS_COMMISSION_FEE', label: 'Phí hoa hồng Tiếp thị liên kết', amount: -20_000 });
    expect(lines[1]!.charges![0]).toEqual({ part: 'refund', name: 'REFUND_AMOUNT', label: 'Số tiền hoàn lại', amount: -200_000 });
    for (const l of lines) expect(l.charges!.reduce((n, c) => n + c.amount, 0)).toBe(l.net);
    expect(lines.flatMap((l) => l.charges!).every((c) => c.amount !== 0)).toBe(true);
  });

  test("a change without lines has only Shopee's description", () => {
    const json = answer((d) => (d.data.adjustment_info!.components = [{ description: 'Chương trình thử', date: 1798000000, adj_complete_date: '1798000000', adjustment_amount: -5_000 * 100_000, adjustment_breakdown: null }]));
    expect(toSettlements(json).lines[1]!.charges).toEqual([{ part: 'otherFee', name: 'ADJUSTMENT', label: 'Chương trình thử', amount: -5_000 }]);
  });
});

describe('lines ShopDesk has no name for', () => {
  test('count under their group, and are named', () => {
    const json = answer((_, group) => {
      group('TAX_SUBTOTAL').sub_breakdown![0]!.field_name = 'NEW_TAX';
      group('FEES_AND_CHARGES').sub_breakdown![0]!.field_name = 'NEW_FEE';
    });
    expect(payment(json)).toMatchObject({ tax: 6_000, commission: 12_000, otherFee: 72_700, net: 265_300 });
    expect(toSettlements(json).unnamed).toEqual(['NEW_FEE', 'NEW_TAX']);
  });

  test('one that is 0 is nothing to name', () => {
    expect(toSettlements(answer((_, group) => group('TAX_SUBTOTAL').sub_breakdown!.push({ field_name: 'NEW', amount: 0 }))).unnamed).toEqual([]);
  });

  test('a group without lines counts as a whole', () => {
    expect(payment(answer((_, group) => delete group('TAX_SUBTOTAL').sub_breakdown))).toMatchObject({ tax: 6_000 });
  });
});

describe('an answer that can not be trusted', () => {
  test.each([
    ["lines that don't add up to their group", answer((_, group) => (group('FEES_AND_CHARGES').sub_breakdown![0]!.amount -= 100_000))],
    ["groups that don't add up to what was paid", answer((_, group) => (group('ESCROW_AMOUNT').amount += 100_000))],
    ['no word of what was paid', answer((d) => void d.data.seller_income_breakdown!.breakdown.pop())],
    ['a payment without its breakdown', answer((d) => (d.data.seller_income_breakdown = null))],
    ["a change that doesn't add up", answer((d) => (d.data.adjustment_info!.components[0]!.adjustment_amount -= 100_000))],
    ['another format', { code: 0, data: { order_info: { order_sn: 'x' } } }],
  ])('%s', (_name, json) => {
    expect(() => toSettlements(json)).toThrow(IncomeFormatError);
  });

  test('says where, never the amounts', () => {
    const json = answer((_, group) => ((group('TAX_SUBTOTAL').amount as unknown) = '600000000'));
    let error!: IncomeFormatError;
    try {
      toSettlements(json);
    } catch (e) {
      error = e as IncomeFormatError;
    }
    expect(error.fields).toEqual(['data.seller_income_breakdown.breakdown.4.amount']);
  });
});
