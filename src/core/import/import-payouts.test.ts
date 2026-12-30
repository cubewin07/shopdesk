import { beforeEach, describe, expect, test } from 'vitest';
import { readKey, SettlementReads } from '../finance/settlement-reads';
import { SettlementsStore } from '../finance/settlements-store';
import { OrdersStore } from '../orders/orders-store';
import { importFixture } from './test-helpers';

const P = { kind: 'payouts' } as const;
let f: ReturnType<typeof importFixture>;
beforeEach(() => void (f = importFixture()));

const rows = () => f.db.prepare('SELECT platform_order_id AS id, payout_ref AS ref, settled_at AS at, gross, refund, commission, payment_fee AS pay, shipping_fee AS ship, tax, other_fee AS other, net FROM settlements ORDER BY settled_at, rowid').all();
const payouts = () => f.db.prepare('SELECT ref, paid_at, amount FROM payouts ORDER BY ref').raw().all();
const order = (id: string, total: number, sales?: number) =>
  new OrdersStore(f.db).upsert(f.shop.id, { platformOrderId: id, buyerId: '', status: 'completed', platformStatus: '', total, ...(sales && { sales }), currency: 'VND', items: [], createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' });

describe('one row per order', () => {
  const HEAD = 'Mã đơn hàng;Xem theo;Ngày hoàn thành thanh toán;Giá sản phẩm;Số tiền hoàn lại;Phí cố định;Phí Dịch Vụ;Phí thanh toán;Phí vận chuyển Người mua trả;Phí vận chuyển thực tế;Thuế;Tổng tiền đã thanh toán\n';
  const A1 = 'A1;Order;2026-12-10;200.000;0;-10.000;-6.000;-5.000;20.000;-32.000;-3.000;164.000\n';

  test('fees written below zero are what was taken off; columns of one part add up', () => {
    ['A1', 'A2', 'A3'].forEach((id) => order(id, 200000));
    const csv = `${HEAD}${A1}A1;Sku;2026-12-10;200.000;;;;;;;;\n${A1.replace('A1', 'A2')}${A1.replace('A1', 'A3')}`;
    expect(f.run(csv, P)).toMatchObject({ counts: { added: 3, known: 0, updated: 0, skipped: 0 }, notes: [] });
    expect(rows()[0]).toEqual({ id: 'A1', ref: null, at: '2026-12-09T17:00:00.000Z', gross: 200000, refund: 0, commission: 16000, pay: 5000, ship: 12000, tax: 3000, other: null, net: 164000 });
    expect(new SettlementsStore(f.db).feesByOrder(f.shop.id).get('A1')!.total).toBe(36000);
    expect(f.importer.history()[0]).toMatchObject({ coversFrom: '2026-12-10', coversTo: '2026-12-10' });
  });

  test('fees written above zero mean the same', () => {
    f.run(`${HEAD}A1;Order;2026-12-10;200.000;0;10.000;6.000;5.000;;12.000;3.000;164.000\n`, P);
    expect(rows()[0]).toMatchObject({ commission: 16000, pay: 5000, ship: 12000, tax: 3000 });
  });

  test('without commission, payment or tax, the sums or the other fees say which way the signs go; else nothing is guessed', () => {
    const read = (head: string, line: string) => {
      f = importFixture('tiktok');
      const p = f.preview(`Order ID,Order settled time,Total settlement amount,${head}\nA1,2026/12/10,480000,${line}\n`, P);
      if (!p.directionUnknown) f.run(`Order ID,Order settled time,Total settlement amount,${head}\nA1,2026/12/10,480000,${line}\n`, P);
      return p.directionUnknown ? 'unknown' : f.db.prepare('SELECT shipping_fee, affiliate FROM settlements').raw().get();
    };
    expect(read('Affiliate commission', '20000')).toEqual([null, 20000]);
    expect(read('Affiliate commission', '-20000')).toEqual([null, 20000]);
    expect(read('Net sales,Seller shipping fee', '500000,20000')).toEqual([20000, null]);
    expect(read('Net sales,Seller shipping fee', '460000,20000')).toEqual([-20000, null]);
    expect(read('Seller shipping fee', '20000')).toBe('unknown');
    expect(read('Net sales,Seller shipping fee', '900000,20000')).toBe('unknown');
    expect(read('Seller shipping fee', '0')).toEqual([0, null]);
  });

  test('a deduction the file doesn’t have stays unknown, and is not 0', () => {
    f.run('Mã đơn hàng;Ngày thanh toán;Phí cố định;Thực nhận\nA1;10/12/2026;0;164.000\nA2;10/12/2026;;164.000\n', P);
    expect(rows()).toMatchObject([{ commission: 0, tax: null, gross: null }, { commission: null }]);
  });

  test('the file counts what the goods sold for, and so does ShopDesk where it knows', () => {
    ['A1', 'A2', 'A3'].forEach((id) => order(id, 180000, 200000));
    const p = f.run(`${HEAD}${A1}${A1.replace('A1', 'A2')}${A1.replace('A1', 'A3')}`, P);
    expect(p.notes).toEqual([]);
    expect(rows()).toMatchObject([{ gross: 200000 }, { gross: 200000 }, { gross: 200000 }]);
  });

  test('sales that are not what ShopDesk has as order totals are left out, and it says so', () => {
    ['A1', 'A2', 'A3'].forEach((id) => order(id, 180000));
    const p = f.run(`${HEAD}${A1}${A1.replace('A1', 'A2')}${A1.replace('A1', 'A3')}`, P);
    expect(p.notes).toEqual([{ code: 'gross_differs', count: 3 }]);
    expect(rows()).toMatchObject([{ gross: null, net: 164000 }, { gross: null }, { gross: null }]);
  });

  test('with too few orders to compare, sales are left out too; later the same file can fill them in', () => {
    const csv = `${HEAD}${A1}${A1.replace('A1', 'A2')}${A1.replace('A1', 'A3')}`;
    expect(f.run(csv, P).notes).toEqual([]);
    expect(rows()[0]).toMatchObject({ gross: null });
    ['A1', 'A2', 'A3'].forEach((id) => order(id, 200000));
    expect(f.run(csv, P).counts).toEqual({ added: 0, known: 3, updated: 3, skipped: 0 });
    expect(rows()[0]).toMatchObject({ gross: 200000, commission: 16000 });
    expect(f.run(csv, P).counts).toEqual({ added: 0, known: 3, updated: 0, skipped: 0 });
  });

  test('parts that don’t come to what was paid are noticed', () => {
    expect(f.preview(`${HEAD}${A1.replace('164.000', '150.000')}`, P).notes).toEqual([{ code: 'unexplained', count: 1 }]);
  });

  test('a later file corrects an earlier one, never the other way round; a refund later is another row', () => {
    const old = `${HEAD}${A1}`;
    const corrected = `${HEAD}A1;Order;2026-12-10;200.000;0;-12.000;-6.000;-5.000;20.000;-32.000;-3.000;162.000\nA1;Order;2026-12-15;0;-200.000;12.000;;;;;;-188.000\n`;
    f.run(old, P, '2026-12-11T00:00:00Z');
    expect(f.run(corrected, P, '2026-12-16T00:00:00Z').counts).toEqual({ added: 1, known: 1, updated: 1, skipped: 0 });
    expect(f.run(old, P, '2026-12-11T00:00:00Z').counts).toEqual({ added: 0, known: 1, updated: 0, skipped: 0 });
    expect(rows()).toMatchObject([{ net: 162000, commission: 18000 }, { net: -188000, refund: 200000, commission: -12000, gross: null }]);
  });

  test('a line that can’t be read is skipped by number', () => {
    const p = f.preview(`${HEAD}${A1};Order;2026-12-10;;;;;;;;;1\nA3;Order;;;;;;;;;;1\nA4;Order;2026-12-10;;;;;;;;;\nA5;Order;2026-12-10;;;x;;;;;;5\nTổng cộng;;;;;;;;;;;999\n`, P);
    expect(p.counts).toEqual({ added: 1, known: 0, updated: 0, skipped: 5 });
    expect(p.skipped.map((s) => [s.line, s.reason])).toEqual([[3, 'no_id'], [4, 'no_date'], [5, 'no_amount'], [6, 'bad_amount'], [7, 'total_row']]);
  });
});

describe("orders whose fees were read from the shop's own page", () => {
  const HEAD = 'Mã đơn hàng;Ngày hoàn thành thanh toán;Giá sản phẩm;Phí cố định;Phí Dịch Vụ;Thuế;Tổng tiền đã thanh toán\n';
  const reads = () => new SettlementReads(f.db);
  const payment = { platformOrderId: 'A1', settledAt: '2026-12-10T03:00:00.000Z', naturalKey: readKey('A1'), gross: 200000, refund: 0, commission: 16000, paymentFee: 0, shippingFee: 0, affiliate: 0, returnCost: 0, tax: 3000, otherFee: 5000, net: 176000 };
  const back = { ...payment, settledAt: '2026-12-15T03:00:00.000Z', naturalKey: readKey('A1', '1'), gross: undefined, refund: 200000, commission: -16000, tax: -3000, otherFee: 0, net: -181000 };
  const total = () => new SettlementsStore(f.db).feesByOrder(f.shop.id).get('A1')!;

  test('a file that tells the same payment on another day adds nothing, and its fewer names change nothing', () => {
    order('A1', 200000);
    reads().record(f.shop.id, [{ platformOrderId: 'A1', lines: [payment] }]);
    const csv = `${HEAD}A1;2026-12-12;200.000;-21.000;0;-3.000;176.000\n`;
    expect(f.run(csv, P).counts).toMatchObject({ added: 0, known: 1 });
    expect(total()).toMatchObject({ net: 176000, total: 24000, parts: { commission: 16000, otherFee: 5000 } });
    expect(f.run(csv, P).counts).toMatchObject({ added: 0, known: 1 });
    expect(total().net).toBe(176000);
  });

  test('nor does one that tells the payment and the return as one amount', () => {
    reads().record(f.shop.id, [{ platformOrderId: 'A1', lines: [payment, back] }]);
    expect(f.run(`${HEAD}A1;2026-12-16;0;0;0;0;-5.000\n`, P).counts).toMatchObject({ added: 0, known: 1 });
    expect(total().net).toBe(-5000);
  });

  test('nor does one whose amounts are rounded another way: Shopee was asked after that day', () => {
    new SettlementReads(f.db, () => new Date('2026-12-20T03:00:00.000Z')).record(f.shop.id, [{ platformOrderId: 'A1', lines: [payment] }]);
    expect(f.run(`${HEAD}A1;2026-12-12;200.000;-21.000;0;-3.001;175.999\n`, P).counts).toMatchObject({ added: 0, known: 1 });
    expect(total()).toMatchObject({ net: 176000, total: 24000 });
  });

  test('a file read while Shopee was being asked keeps the order', () => {
    f.run(`${HEAD}A1;2026-12-10;200.000;-21.000;0;-3.000;176.000\n`, P);
    expect(reads().record(f.shop.id, [{ platformOrderId: 'A1', lines: [payment] }])).toBe(0);
    expect(total().net).toBe(176000);
  });
});

describe('TikTok Shop', () => {
  const HEAD = 'Order/adjustment ID,Type,Related order ID,Order settled time(UTC),Payment ID,Total settlement amount,Transaction fee,TikTok Shop commission fee,SFP service fee\n';
  beforeEach(() => void (f = importFixture('tiktok')));

  test('adjustments are rows of their own, for the order they are about; times follow the header', () => {
    f.run(`${HEAD}580000000000000001\t,Order,/,2026/12/10 20:00:00,PAY1,150000,-5000,-8000,-2000\n990000000000000001\t,Shipping fee adjustment,580000000000000001,2026/12/10 20:00:00,PAY1,-7000,0,0,0\n`, P);
    expect(rows()).toMatchObject([
      { id: '580000000000000001', ref: 'PAY1', at: '2026-12-10T20:00:00.000Z', pay: 5000, commission: 8000, other: 2000, net: 150000 },
      { id: '580000000000000001', ref: 'PAY1', net: -7000 },
    ]);
  });

  test('two equal adjustments of one order on one day are two, also when the file comes again', () => {
    const csv = `${HEAD}A1,Order,/,2026/12/10,PAY1,500000,-1,-1,0\nJ1,Logistics reimbursement,A1,2026/12/10,PAY1,-10000,0,0,0\nJ2,Logistics reimbursement,A1,2026/12/10,PAY1,-10000,0,0,0\n`;
    expect(f.run(csv, P).counts).toEqual({ added: 3, known: 0, updated: 0, skipped: 0 });
    expect(rows().map((r) => (r as { net: number }).net)).toEqual([500000, -10000, -10000]);
    expect(f.run(csv, P).counts).toEqual({ added: 0, known: 3, updated: 0, skipped: 0 });
  });

  test('the same money told by another report stays one row, and keeps the payout only one of them names', () => {
    const named = 'Order ID,Payout ID,Order settled time,Total settlement amount\nA1,PAY1,2026/12/10,500000\n';
    const fees = 'Order ID,Order settled time,Total settlement amount,TikTok Shop commission fee\nA1,2026/12/10,500000,-20000\n';
    f.run(named, P, '2026-12-11T00:00:00Z');
    expect(f.run(fees, P, '2026-12-12T00:00:00Z').counts).toEqual({ added: 0, known: 1, updated: 1, skipped: 0 });
    expect(rows()).toMatchObject([{ id: 'A1', ref: 'PAY1', net: 500000, commission: 20000 }]);

    // Two equal amounts in both reports: each is matched once.
    f = importFixture('tiktok');
    const twice = (ref: string) => `Order/adjustment ID,Type,Related order ID,${ref && 'Payment ID,'}Order settled time,Total settlement amount\nJ1,Reimbursement,A1,${ref}2026/12/10,-10000\nJ2,Reimbursement,A1,${ref}2026/12/10,-10000\n`;
    f.run(twice(''), P);
    expect(f.run(twice('PAY1,'), P).counts).toEqual({ added: 0, known: 2, updated: 2, skipped: 0 });
    expect(f.run(twice(''), P).counts).toEqual({ added: 0, known: 2, updated: 0, skipped: 0 });

    f = importFixture('tiktok');
    f.run(fees, P, '2026-12-12T00:00:00Z');
    expect(f.run(named, P, '2026-12-11T00:00:00Z').counts).toEqual({ added: 0, known: 1, updated: 1, skipped: 0 });
    expect(rows()).toMatchObject([{ id: 'A1', ref: 'PAY1', net: 500000, commission: 20000 }]);
  });

  test('payouts are added up only when the owner says the file has all of each, and never with a line missing', () => {
    const csv = `${HEAD}A1,Order,/,2026/12/10,PAY1,150000,-1,-1,0\nA2,Order,/,2026/12/11,PAY1,50000,-1,-1,0\nA3,Order,/,2026/12/11,PAY2,50000,-1,-1,0\nA4,Order,/,2026/12/11,PAY2,abc,-1,-1,0\n`;
    f.run(csv, P);
    expect(payouts()).toEqual([]);
    expect(f.run(csv, { ...P, wholePayouts: true }).payouts).toBe(1);
    expect(payouts()).toEqual([['PAY1', '2026-12-11T00:00:00.000Z', 200000]]);
  });

  test('a list of payouts without orders', () => {
    const csv = (amount: string) => `Payment ID,Payment date,Payment amount\nPAY1,2026/12/10,${amount}\nPAY2,2026/12/17,90000\n`;
    expect(f.run(csv('200000'), P, '2026-12-18T00:00:00Z').counts).toEqual({ added: 2, known: 0, updated: 0, skipped: 0 });
    expect(f.run(csv('210000'), P, '2026-12-17T00:00:00Z').counts).toEqual({ added: 0, known: 2, updated: 0, skipped: 0 });
    expect(f.run(csv('220000'), P, '2026-12-20T00:00:00Z').counts).toEqual({ added: 0, known: 2, updated: 1, skipped: 0 });
    expect(payouts()).toEqual([['PAY1', '2026-12-09T17:00:00.000Z', 220000], ['PAY2', '2026-12-16T17:00:00.000Z', 90000]]);
  });
});

describe('one row per fee (Lazada)', () => {
  const HEAD = 'Transaction Date,Transaction Type,Amount,Statement,Paid Status,Order No.,Order Item No.\n';
  const line = (type: string, amount: string, order = '900', paid = 'paid', item = '1', date = '10 Dec 2026') => `${date},${type},${amount},ST-1,${paid},${order},${item}\n`;
  beforeEach(() => void (f = importFixture('lazada')));

  test('all lines of an order in one payout become one settlement', () => {
    const p = f.run(`${HEAD}${line('Item Price Credit', '"200,000.00"')}${line('Commission', '-8000')}${line('Payment Fee', '-4000')}${line('Shipping Fee (Paid By Customer)', '20000')}${line('Shipping Fee (Charged by Lazada)', '-25000')}${line('Phí lạ', '-1000')}${line('Sponsored Product Fee', '-9000', '')}`, P);
    expect(p).toMatchObject({ counts: { added: 2, known: 0, updated: 0, skipped: 0 }, notes: [{ code: 'unknown_fee', values: [{ text: 'Phí lạ', count: 1 }] }] });
    expect(rows()).toMatchObject([
      { id: '900', ref: 'ST-1', commission: 8000, pay: 4000, ship: 5000, tax: null, other: 1000, net: 182000 },
      { id: null, ref: 'ST-1', other: 9000, net: -9000 },
    ]);
  });

  test('lines of one payout spread over two files add up, and a line in both counts once', () => {
    const one = line('Item Price Credit', '200000') + line('Commission', '-8000');
    f.run(HEAD + one, P);
    expect(f.run(HEAD + line('Commission', '-8000') + line('Payment Fee', '-4000', '900', 'paid', '1', '11 Dec 2026'), P).counts).toEqual({ added: 0, known: 1, updated: 1, skipped: 0 });
    expect(rows()).toMatchObject([{ commission: 8000, pay: 4000, net: 188000, at: '2026-12-10T17:00:00.000Z' }]);
    expect(f.run(HEAD + one, P).counts).toEqual({ added: 0, known: 1, updated: 0, skipped: 0 });
  });

  test('lines of a settlement first told by another report still add up with those of the next file', () => {
    f.run('Order No.,Transaction Date,Thực nhận\n900,10 Dec 2026,192000\n', P);
    expect(f.run(HEAD + line('Item Price Credit', '200000') + line('Commission', '-8000'), P).counts).toMatchObject({ added: 0, known: 1 });
    expect(f.run(HEAD + line('Payment Fee', '-4000', '900', 'paid', '1', '11 Dec 2026'), P).counts).toEqual({ added: 0, known: 1, updated: 1, skipped: 0 });
    expect(rows()).toMatchObject([{ id: '900', commission: 8000, pay: 4000, net: 188000 }]);
  });

  test('two equal lines in one file are two lines', () => {
    f.run(HEAD + line('Item Price Credit', '100000') + line('Item Price Credit', '100000'), P);
    expect(rows()).toMatchObject([{ net: 200000 }]);
  });

  test('what isn’t paid yet waits; one bad line leaves out the rest of its order', () => {
    const p = f.run(HEAD + line('Item Price Credit', '200000', '900', 'Not paid') + line('Item Price Credit', '200000', '901') + line('Commission', 'abc', '901') + line('Item Price Credit', '50000', '902'), P);
    expect(p.skipped.map((s) => [s.line, s.reason])).toEqual([[2, 'not_paid'], [3, 'other_line_bad'], [4, 'bad_amount']]);
    expect(rows()).toMatchObject([{ id: '902', net: 50000 }]);
  });

  test('fees without a sign can’t be told from money paid, so nothing is imported', () => {
    const csv = HEAD + line('Item Price Credit', '200000') + line('Commission', '8000');
    expect(f.preview(csv, P)).toMatchObject({ directionUnknown: true, counts: { added: 0 } });
    expect(() => f.run(csv, P)).toThrow('import_not_ready');
    expect(f.importer.history()).toEqual([]);
  });

  test('nor can fees whose names say nothing about the direction, when no amount has a minus', () => {
    const lines = (sign: string) => HEAD + line('Item Price Credit', '500000') + line('Shipping Fee Paid by Seller', `${sign}30000`) + line('Phí sàn mới', `${sign}50000`);
    expect(f.preview(lines(''), P)).toMatchObject({ directionUnknown: true, counts: { added: 0 } });
    f.run(lines('-'), P);
    expect(rows()).toMatchObject([{ ship: 30000, other: 50000, net: 420000 }]);
  });
});
