import { beforeEach, describe, expect, test } from 'vitest';
import type { Order } from '../../connectors/types';
import { OrdersStore } from '../orders/orders-store';
import { orderStatusOf } from './order-status';
import { Overview } from '../stats/overview';
import { ShopSyncStore } from '../stats/shop-sync-store';
import { writeXlsx } from '../sheet/write-xlsx';
import { importFixture } from './test-helpers';

const HEAD = 'Mã đơn hàng;Ngày đặt hàng;Trạng Thái Đơn Hàng;Tên sản phẩm;Số lượng;Tổng giá trị đơn hàng (VND);Người Mua\n';
const row = (id: string, day: string, status = 'Hoàn thành', total = '199.000', name = 'Chảo vân đá') => `${id};${day}/12/2026 09:00;${status};${name};1;${total};nguoimua1\n`;
const O = { kind: 'orders' } as const;

let f: ReturnType<typeof importFixture>;
let orders: OrdersStore;
let sync: ShopSyncStore;
beforeEach(() => {
  f = importFixture();
  orders = new OrdersStore(f.db);
  sync = new ShopSyncStore(f.db);
});
const held = () => f.db.prepare('SELECT complete_from, synced_at, via FROM order_sync').raw().get();
const fromConnector = (o: Partial<Order>): Order => ({
  platformOrderId: 'A1', buyerId: 'b1', status: 'shipping', platformStatus: 'SHIPPED', total: 199000, currency: 'VND',
  items: [{ name: 'Chảo vân đá', quantity: 1, price: 199000 }], createdAt: '2026-12-05T02:00:07.000Z', updatedAt: '2026-12-05T02:00:07.000Z', sourceId: 'src-1', ...o,
});

test('a preview says what will happen and changes nothing', () => {
  const p = f.preview(HEAD + row('A1', '05') + row('A2', '06') + row('A3', '99'), O);
  expect(p.counts).toEqual({ added: 2, known: 0, updated: 0, skipped: 1 });
  expect(p.skipped).toEqual([{ line: 4, reason: 'bad_date', value: '99/12/2026 09:00' }]);
  expect(p.samples[0]).toEqual({ at: '2026-12-05T02:00:00.000Z', title: 'A1', detail: 'Chảo vân đá ×1', amount: 199000, status: 'completed' });
  for (const t of ['orders', 'imports', 'order_sync', 'import_columns', 'audit_log']) expect(f.db.prepare(`SELECT COUNT(*) FROM ${t}`).pluck().get(), t).toBe(0);
  expect(f.events).toEqual([]);
});

test('the same file twice adds nothing the second time', () => {
  const csv = HEAD + row('A1', '05') + row('A2', '06', 'Đã hủy', '');
  expect(f.run(csv, O).counts).toEqual({ added: 2, known: 0, updated: 0, skipped: 0 });
  expect(f.run(csv, O).counts).toEqual({ added: 0, known: 2, updated: 0, skipped: 0 });
  expect(orders.list({}).map((o) => [o.platformOrderId, o.status, o.total])).toEqual([['A2', 'cancelled', 0], ['A1', 'completed', 199000]]);
  expect(f.events.filter((e) => e.type === 'orders.synced')).toHaveLength(2);
  expect(f.events.some((e) => e.type === 'order.updated')).toBe(false);
});

test('of two files the newer one wins, in whatever order they come in', () => {
  const older = HEAD + row('A1', '05', 'Đang giao');
  const newer = HEAD + row('A1', '05', 'Hoàn thành');
  f.run(older, O, '2026-12-06T00:00:00Z');
  expect(f.run(newer, O, '2026-12-20T00:00:00Z').counts).toMatchObject({ known: 1, updated: 1 });
  expect(f.run(older, O, '2026-12-06T00:00:00Z').counts).toMatchObject({ known: 1, updated: 0 });
  expect(orders.get(f.shop.id, 'A1')!.status).toBe('completed');
});

test('a status ShopDesk doesn’t know never replaces one it knows: a cancelled order doesn’t become a sale', () => {
  f.run(HEAD + row('A1', '15', 'Đã hủy') + row('A2', '15'), O, '2026-12-16T00:00:00Z');
  const p = f.run(HEAD + row('A1', '15', 'Giao không thành công') + row('A2', '15') + row('A3', '15', 'Giao không thành công'), O, '2026-12-18T00:00:00Z');
  expect(p.notes).toEqual([{ code: 'unknown_status', values: [{ text: 'Giao không thành công', count: 2 }] }]);
  expect(['A1', 'A2', 'A3'].map((id) => orders.get(f.shop.id, id)!.status)).toEqual(['cancelled', 'completed', 'other']);
  expect(orders.get(f.shop.id, 'A1')!.platformStatus).toBe('Đã hủy');
});

test('a status that happens to be a word of the programming language is only an unknown one', () => {
  expect(f.run(HEAD + row('A1', '15', 'constructor'), O).notes).toEqual([{ code: 'unknown_status', values: [{ text: 'constructor', count: 1 }] }]);
  expect(orders.get(f.shop.id, 'A1')!.status).toBe('other');
});

test('pieces whose own codes Excel rounded to the same number are still two pieces', () => {
  f = importFixture('lazada');
  const headers = ['orderNumber', 'orderItemId', 'status', 'createTime', 'paidPrice', 'itemName'].map((header) => ({ header }));
  const piece = [372812345678901, 4123456789012340, 'delivered', '15 Dec 2026 10:00', 200000, 'Chảo'];
  const file = f.importer.open(writeXlsx([{ name: 'o', columns: headers, rows: [piece, piece] }]), 'o.xlsx', Date.parse('2026-12-28T00:00:00Z')) as { id: string };
  expect(f.importer.preview(file.id, { ...O, shopId: f.shop.id }).samples).toMatchObject([{ amount: 400000, detail: 'Chảo ×2' }]);
});

describe('an order a connector reads too', () => {
  test('stays one order, and keeps what only the connector knows', () => {
    orders.upsert(f.shop.id, fromConnector({}));
    sync.recordOrders(f.shop.id, '2026-12-01T00:00:00.000Z', '2026-12-10T00:00:00.000Z');
    expect(f.run(HEAD + row('A1', '05'), O).counts).toMatchObject({ added: 0, known: 1, updated: 1 });
    expect(orders.list({})).toMatchObject([{ status: 'completed', buyerId: 'b1', createdAt: '2026-12-05T02:00:07.000Z' }]);
    const raw = JSON.parse(f.db.prepare('SELECT raw_json FROM orders').pluck().get() as string) as Order;
    expect(raw).toMatchObject({ sourceId: 'src-1', buyerName: 'nguoimua1', readAt: '2026-12-29T03:00:00.000Z' });
  });

  test('read after the file was made: the file is the older one', () => {
    orders.upsert(f.shop.id, fromConnector({ status: 'return_refund' }));
    sync.recordOrders(f.shop.id, '2026-12-01T00:00:00.000Z', '2026-12-28T00:00:00.000Z');
    f.run(HEAD + row('A1', '05'), O, '2026-12-20T00:00:00Z');
    expect(orders.get(f.shop.id, 'A1')!.status).toBe('return_refund');
  });

  test('an older file still says how an order ended, when ShopDesk doesn’t know', () => {
    orders.upsert(f.shop.id, fromConnector({ status: 'other', platformStatus: '' }));
    sync.recordOrders(f.shop.id, '2026-12-01T00:00:00.000Z', '2026-12-28T00:00:00.000Z');
    f.run(HEAD + row('A1', '05'), O, '2026-12-20T00:00:00Z');
    expect(orders.get(f.shop.id, 'A1')!.status).toBe('completed');
  });

  test('the next read of the connector wins over the file', () => {
    f.run(HEAD + row('A1', '05', 'Đang giao'), O);
    expect(orders.upsert(f.shop.id, fromConnector({ status: 'delivered', createdAt: '2026-12-05T02:00:00.000Z', updatedAt: '2026-12-05T02:00:00.000Z' }))).toBe('updated');
    expect(orders.get(f.shop.id, 'A1')!.status).toBe('delivered');
  });
});

describe('products of an order whose source names only the first, without prices', () => {
  const poor = fromConnector({ items: [{ name: 'Chảo vân đá', quantity: 1, price: 0 }, { name: '+1 món khác', quantity: 1, price: 0, unnamed: true }], total: 500000, status: 'completed', sourceId: undefined });
  const ROWS = 'Mã đơn hàng;Ngày đặt hàng;Trạng Thái Đơn Hàng;Tên sản phẩm;SKU phân loại hàng;Số lượng;Tổng giá bán (sản phẩm);Tổng giá trị đơn hàng (VND)\nA1;05/12/2026 09:00;Đang giao;Chảo vân đá;CVD;1;300.000;500.000\nA1;05/12/2026 09:00;Đang giao;Nồi inox;NOI;1;200.000;500.000\n';
  const full = [{ name: 'Chảo vân đá', sku: 'CVD', quantity: 1, price: 300000 }, { name: 'Nồi inox', sku: 'NOI', quantity: 1, price: 200000 }];

  test('come from the file, also when the order was read after the file was made; its status does not', () => {
    orders.upsert(f.shop.id, poor);
    sync.recordOrders(f.shop.id, '2026-12-01T00:00:00.000Z', '2026-12-29T02:50:00.000Z');
    expect(f.run(ROWS, O, '2026-12-29T02:45:00Z').counts).toMatchObject({ known: 1, updated: 1 });
    expect(orders.get(f.shop.id, 'A1')).toMatchObject({ status: 'completed', items: full });
  });

  test('stay after the next read', () => {
    orders.upsert(f.shop.id, poor);
    f.run(ROWS, O, '2026-12-29T02:45:00Z');
    orders.upsert(f.shop.id, poor);
    expect(orders.get(f.shop.id, 'A1')).toMatchObject({ status: 'completed', items: full });
  });
});

describe('the days a file covers', () => {
  test('are complete from its first to its last order', () => {
    const p = f.run(HEAD + row('A1', '05') + row('A2', '07', 'Đã hủy'), O);
    expect(p.days).toEqual({ from: '2026-12-05', to: '2026-12-07' });
    expect(held()).toEqual(['2026-12-04T17:00:00.000Z', '2026-12-07T17:00:00.000Z', 'file']);
    expect(p.holds).toEqual({ from: '2026-12-04T17:00:00.000Z', to: '2026-12-07T17:00:00.000Z' });
  });

  test('a gap before the connector’s first day is never claimed; the file that fills it joins both', () => {
    sync.recordOrders(f.shop.id, '2026-12-19T17:00:00.000Z', '2026-12-29T02:55:00.000Z');
    const early = HEAD + row('A1', '05') + row('A2', '10', 'Đã hủy');
    expect(f.run(early, O).holds!.from).toBe('2026-12-19T17:00:00.000Z');
    expect(held()).toEqual(['2026-12-19T17:00:00.000Z', '2026-12-29T02:55:00.000Z', 'sync']);
    f.run(HEAD + row('A3', '11') + row('A4', '19', 'Đã hủy'), O);
    expect(held()).toEqual(['2026-12-04T17:00:00.000Z', '2026-12-29T02:55:00.000Z', 'sync']);
  });

  test('the owner can widen the days, within reason, or say the file isn’t complete', () => {
    const csv = HEAD + row('A1', '05') + row('A2', '07', 'Đã hủy');
    expect(f.preview(csv, { ...O, from: '2026-12-01', to: '2026-12-31' })).toMatchObject({ covers: [{ from: '2026-11-30T17:00:00.000Z', to: '2026-12-29T03:00:00.000Z' }] });
    expect(f.preview(csv, { ...O, from: '2016-12-01' }).days!.from).toBe('2026-08-27');
    expect(f.run(csv, { ...O, complete: false })).toMatchObject({ covers: [], holds: null });
    expect(held()).toBeUndefined();
  });

  test('a file with one status only claims no days unless the owner says so', () => {
    const csv = HEAD + row('A1', '15') + row('A2', '17');
    expect(f.preview(csv, O)).toMatchObject({ complete: false, covers: [], notes: [{ code: 'one_status', status: 'completed' }] });
    expect(f.preview(csv, { ...O, complete: true }).covers).toHaveLength(1);
  });
});

test('an order waits to be confirmed only when the platform says exactly that', () => {
  expect(['Chờ xác nhận', 'Pending', 'On hold', 'Tạm giữ', 'Chờ lấy hàng'].map((s) => orderStatusOf(s, 'tiktok'))).toEqual(['to_confirm', 'to_ship', 'to_ship', 'to_ship', 'to_ship']);
});

test('an order that got past payment never goes back to unpaid', () => {
  f.run(HEAD + row('A1', '05', 'Chờ lấy hàng') + row('A2', '05', 'Chưa thanh toán'), O, '2026-12-20T00:00:00Z');
  f.run(HEAD + row('A1', '05', 'Chờ xác nhận') + row('A2', '05', 'Chờ xác nhận'), O, '2026-12-21T00:00:00Z');
  expect(['A1', 'A2'].map((id) => orders.get(f.shop.id, id)!.status)).toEqual(['to_ship', 'unpaid']);
});

test('on Shopee, "Chờ xác nhận" is also where unpaid orders are: they never count as sales', () => {
  f.run(HEAD + row('A1', '05', 'Chờ xác nhận') + row('A2', '05'), O);
  expect(orders.get(f.shop.id, 'A1')!.status).toBe('unpaid');
  expect(['lazada', 'tiktok', null].map((p) => orderStatusOf('Chờ xác nhận', p as 'lazada' | null))).toEqual(['to_confirm', 'to_confirm', 'to_confirm']);
});

test('a shop only files are read for has figures in Tổng quan, its cancelled orders included', () => {
  f.run(HEAD + row('A1', '26') + row('A2', '27') + row('A3', '27', 'Đã hủy', ''), { ...O, to: '2026-12-29' });
  const report = new Overview(f.db, () => new Date('2026-12-29T03:00:00Z')).report({ period: { kind: '7d' } });
  const figures = JSON.stringify(report);
  expect(figures).toContain('"revenue":398000');
  expect(figures).toContain('"cancelled":1');
});
