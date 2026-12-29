import { describe, expect, test } from 'vitest';
import { readSheets } from '../sheet/read';
import { findHeader, matchColumns, otherPlatform } from './columns';
import { coversOf, daysOf, readOrders } from './read-orders';
import { Table } from './table';
import type { Platform } from '../domain';

const NOW = Date.parse('2026-12-29T03:00:00Z');
/** Reads a made-up export the way an import does: header found by name, columns matched by name. */
const read = (csv: string, platform: Platform | null = 'shopee') => {
  const [sheet] = readSheets(new TextEncoder().encode(csv));
  const h = findHeader('orders', sheet!, platform)!;
  const r = readOrders(new Table(sheet!.rows.slice(h.at + 1), matchColumns('orders', h.headers, platform, new Map())), NOW, platform);
  return { ...r, skipped: r.skips.lines };
};

const SHOPEE = 'Mã đơn hàng;Ngày đặt hàng;Trạng Thái Đơn Hàng;Trạng thái Trả hàng/Hoàn tiền;SKU phân loại hàng;Tên sản phẩm;Tên phân loại hàng;Giá gốc;Giá ưu đãi;Số lượng;Tổng giá bán (sản phẩm);Tổng giá trị đơn hàng (VND);Mã vận đơn;Người Mua';
const LAZADA = 'orderItemId,sellerSku,createTime,orderNumber,deliveredDate,paidPrice,unitPrice,itemName,variation,trackingCode,status';
const TIKTOK = 'Order ID,Order Status,Order Substatus,Cancelation/Return Type,Seller SKU,Product Name,Variation,Quantity,SKU Subtotal After Discount,Order Amount,Created Time,Delivered Time,Tracking ID,Buyer Username';

describe('Shopee', () => {
  test('an order over several rows is one order, wherever its rows are', () => {
    const { orders, skipped } = read(`${SHOPEE}
A1;2026-12-05 08:30;Hoàn thành;;CVD-24;Chảo vân đá;24cm;250.000;199.000;2;398.000;687.000;SPX1;nguoimua1
A2;2026-12-06 23:30;Chờ lấy hàng;;NOI-18;Nồi inox 18;;300.000;289.000;1;289.000;289.000;;nguoimua2
A1;2026-12-05 08:30;Hoàn thành;;NOI-18;Nồi inox 18;;300.000;289.000;1;289.000;687.000;SPX1;nguoimua1`);
    expect(skipped).toEqual([]);
    expect(orders).toEqual([
      {
        platformOrderId: 'A1',
        buyerId: '',
        buyerName: 'nguoimua1',
        status: 'completed',
        platformStatus: 'Hoàn thành',
        total: 687000,
        currency: 'VND',
        items: [
          { name: 'Chảo vân đá', variant: '24cm', sku: 'CVD-24', quantity: 2, price: 199000 },
          { name: 'Nồi inox 18', sku: 'NOI-18', quantity: 1, price: 289000 },
        ],
        trackingNo: 'SPX1',
        createdAt: '2026-12-05T01:30:00.000Z',
      },
      expect.objectContaining({ platformOrderId: 'A2', status: 'to_ship', total: 289000 }),
    ]);
  });

  test('a cancelled order without an amount counts; a sold one without an amount is not taken as 0', () => {
    const { orders, skipped, broken } = read(`${SHOPEE}
A1;05/12/2026 08:30;Đã hủy;;CVD-24;Chảo vân đá;24cm;;;1;;;;
A2;06/12/2026 08:30;Đang giao;;CVD-24;Chảo vân đá;24cm;;;1;;;;`);
    expect(orders).toMatchObject([{ platformOrderId: 'A1', status: 'cancelled', total: 0 }]);
    expect(skipped).toEqual([{ line: 3, reason: 'no_amount', value: 'A2' }]);
    expect(broken).toEqual(['2026-12-06']);
  });

  test('a line that can’t be read leaves its whole order out, by line and reason, and no other order', () => {
    const { orders, skipped } = read(`${SHOPEE}
A1;05/12/2026;Hoàn thành;;S;Chảo;;1;199.000;1;199.000;398.000;;
A1;05/12/2026;Hoàn thành;;S;Nồi;;1;199.000;một;199.000;398.000;;
A2;32/12/2026;Hoàn thành;;S;Nồi;;1;199.000;1;199.000;199.000;;
;05/12/2026;Hoàn thành;;S;Nồi;;1;199.000;1;199.000;199.000;;
5,8E+17;05/12/2026;Hoàn thành;;S;Nồi;;1;199.000;1;199.000;199.000;;
A5;05/12/2027;Hoàn thành;;S;Nồi;;1;199.000;1;199.000;199.000;;
A6;05/12/2026;Hoàn thành;;S;Nồi;;1;199.000;1;12.34.5;199.000;;
A7;05/12/2026;Hoàn thành;;S;Nồi;;1;199.000;1;199.000;199.000;;
Tổng cộng;;;;;;;;;;;999.000;;`);
    expect(orders.map((o) => o.platformOrderId)).toEqual(['A7']);
    expect(skipped).toEqual([
      { line: 2, reason: 'other_line_bad', value: 'A1' },
      { line: 3, reason: 'bad_quantity', value: 'một' },
      { line: 4, reason: 'bad_date', value: '32/12/2026' },
      { line: 5, reason: 'no_id' },
      { line: 6, reason: 'rounded_id', value: '5,8E+17' },
      { line: 7, reason: 'future_date', value: '05/12/2027' },
      { line: 8, reason: 'bad_amount', value: '12.34.5' },
      { line: 10, reason: 'total_row' },
    ]);
  });

  test('a return that went through is a return; one that was refused is not', () => {
    const { orders } = read(`${SHOPEE}
A1;05/12/2026;Hoàn thành;Đã Chấp Thuận Yêu Cầu;S;Chảo;;1;1;1;199.000;199.000;;
A2;05/12/2026;Hoàn thành;Yêu cầu bị từ chối;S;Chảo;;1;1;1;199.000;199.000;;
A3;05/12/2026;Người mua xác nhận đã nhận được hàng, nhưng vẫn có thể gửi yêu cầu Trả hàng/Hoàn tiền trước ngày 09/12/2026;;S;Chảo;;1;1;1;199.000;199.000;;`);
    expect(orders.map((o) => o.status)).toEqual(['return_refund', 'completed', 'delivered']);
  });

  test('a status ShopDesk doesn’t know is said, not guessed', () => {
    const { orders, notes } = read(`${SHOPEE}
A1;05/12/2026;Đang bay;;S;Chảo;;1;1;1;199.000;199.000;;
A2;05/12/2026;Hoàn thành;;S;Chảo;;1;1;1;199.000;199.000;;`);
    expect(orders[0]).toMatchObject({ status: 'other', platformStatus: 'Đang bay' });
    expect(notes).toEqual([{ code: 'unknown_status', values: [{ text: 'Đang bay', count: 1 }] }]);
  });

  test('rows of one order that give different totals: nobody knows which is right', () => {
    const { orders, skipped } = read(`${SHOPEE}
A1;05/12/2026;Hoàn thành;;S;Chảo;;1;1;1;199.000;199.000;;
A1;05/12/2026;Hoàn thành;;S;Nồi;;1;1;1;289.000;289.000;;`);
    expect(orders).toEqual([]);
    expect(skipped.map((s) => s.reason)).toEqual(['amounts_differ', 'other_line_bad']);
  });
});

describe('TikTok Shop', () => {
  test('the row that explains the columns is not an order, and codes keep every digit', () => {
    const { orders, skipped } = read(
      `${TIKTOK}
Platform unique order ID.,Current order status.,,,Seller sku,Platform product name.,,SKU sold quantity,,Order total amount,Order created time.,,,
580000000000000001\t,Shipped,In transit,,CVD-24,Chảo vân đá,24cm,1,199000,214000,05/12/2026 08:30:11\t,,TT1,buyer_1
580000000000000002\t,To ship,Awaiting shipment,Cancel,CVD-24,Chảo vân đá,24cm,1,199000,214000,05/12/2026 08:30:11\t,,,buyer_2
580000000000000003\t,Completed,Completed,Return/Refund,CVD-24,Chảo vân đá,24cm,1,199000,214000,05/12/2026 08:30:11\t,08/12/2026 10:00:00,,buyer_3`,
      'tiktok',
    );
    expect(skipped).toEqual([]);
    expect(orders.map((o) => [o.platformOrderId, o.status, o.total])).toEqual([
      ['580000000000000001', 'shipping', 214000],
      ['580000000000000002', 'to_ship', 214000],
      ['580000000000000003', 'return_refund', 214000],
    ]);
  });
});

describe('Lazada', () => {
  test('one row per piece: pieces add up, cancelled ones are left out of the sale, a repeated piece counts once', () => {
    const { orders, skipped } = read(
      `${LAZADA}
1,CVD-24,05 Dec 2026 08:30,900,08 Dec 2026 10:00,199000.00,250000.00,Chảo vân đá,24cm,LZ1,delivered
2,CVD-24,05 Dec 2026 08:30,900,08 Dec 2026 10:00,199000.00,250000.00,Chảo vân đá,24cm,LZ1,delivered
2,CVD-24,05 Dec 2026 08:30,900,08 Dec 2026 10:00,199000.00,250000.00,Chảo vân đá,24cm,LZ1,delivered
3,NOI,05 Dec 2026 08:30,900,,289000.00,300000.00,Nồi inox,,,canceled
4,NOI,06 Dec 2026 08:30,901,,,300000.00,Nồi inox,,,canceled`,
      'lazada',
    );
    expect(skipped).toEqual([]);
    expect(orders).toMatchObject([
      { platformOrderId: '900', status: 'delivered', total: 398000, deliveredAt: '2026-12-08T03:00:00.000Z', items: [{ name: 'Chảo vân đá', sku: 'CVD-24', quantity: 2, price: 199000 }] },
      { platformOrderId: '901', status: 'cancelled' },
    ]);
  });
});

test('a file of another platform is noticed', () => {
  expect(otherPlatform('orders', LAZADA.split(','), 'shopee')).toBe('lazada');
  expect(otherPlatform('orders', TIKTOK.split(','), 'shopee')).toBe('tiktok');
  expect(otherPlatform('orders', SHOPEE.split(';'), 'shopee')).toBeNull();
  expect(otherPlatform('orders', ['Mã đơn', 'Ngày tạo'], 'shopee')).toBeNull();
});

test('a file with one status only was probably filtered', () => {
  const { notes } = read(`${SHOPEE}\nA1;05/12/2026;Hoàn thành;;S;Chảo;;1;1;1;1;1;;\nA2;05/12/2026;Hoàn thành;;S;Chảo;;1;1;1;1;1;;`);
  expect(notes).toEqual([{ code: 'one_status', status: 'completed' }]);
});

describe('which days a file covers', () => {
  const day = (d: string) => `2026-12-${d}`;
  const days = { from: day('01'), to: day('05') };
  const later = Date.parse('2026-12-20T00:00:00Z');
  const vn = (d: string) => `${new Date(Date.parse(`2026-12-${d}T00:00:00Z`) - 7 * 3_600_000).toISOString()}`;

  test('whole days in Vietnam, but never past the moment the file was made', () => {
    expect(coversOf(days, [], later)).toEqual([{ from: vn('01'), to: vn('06') }]);
    expect(coversOf(days, [], Date.parse('2026-12-05T05:00:00Z'))).toEqual([{ from: vn('01'), to: '2026-12-05T05:00:00.000Z' }]);
  });
  test('not a day with an order that couldn’t be read; none at all when its day is unknown', () => {
    expect(coversOf(days, [day('03'), day('03'), day('09')], later)).toEqual([
      { from: vn('01'), to: vn('03') },
      { from: vn('04'), to: vn('06') },
    ]);
    expect(coversOf(days, [day('01'), day('05')], later)).toEqual([{ from: vn('02'), to: vn('05') }]);
    expect(coversOf(days, [null], later)).toEqual([]);
  });
  test('days come from the orders, in Vietnam time', () => {
    const { orders } = read(`${SHOPEE}\nA1;05/12/2026 00:10;Hoàn thành;;S;Chảo;;1;1;1;1;1;;\nA2;07/12/2026 23:50;Đã hủy;;S;Chảo;;1;1;1;1;1;;`);
    expect(daysOf(orders)).toEqual({ from: day('05'), to: day('07') });
  });
});
