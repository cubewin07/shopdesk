import { expect, test } from 'vitest';
import { writeXlsx } from '../sheet/write-xlsx';
import { importFixture } from './test-helpers';

const O = { kind: 'orders' } as const;
const PLAIN = 'Mã đơn;Ngày tạo;Tình trạng;Tổng tiền\nA1;05/12/2026;Hoàn thành;199.000\n';

test('a column nobody knows is left for the owner; the choice is remembered for that kind and platform', () => {
  const f = importFixture();
  const p = f.preview(PLAIN, O);
  expect(p.missing).toEqual([['status']]);
  expect(p.columns.find((c) => c.header === 'Tình trạng')).toEqual({ index: 2, header: 'Tình trạng', sample: 'Hoàn thành', field: null, by: null });
  expect(p.counts).toEqual({ added: 0, known: 0, updated: 0, skipped: 0 });
  expect(() => f.run(PLAIN, O)).toThrow('import_not_ready');

  expect(f.run(PLAIN, { ...O, columns: { 2: 'status' } }).counts.added).toBe(1);
  expect(f.preview(PLAIN, O).columns[2]).toMatchObject({ field: 'status', by: 'remembered' });
  f.preview(PLAIN, { ...O, columns: { 2: null } });
  expect(f.preview(PLAIN, O).missing).toEqual([]);
});

test('an import is written down: in the list, and in the activity log', () => {
  const f = importFixture();
  f.run(PLAIN, { ...O, columns: { 2: 'status' }, complete: true });
  expect(f.importer.history()).toEqual([
    { id: expect.any(String), kind: 'orders', shopId: f.shop.id, fileName: 'thu.csv', added: 1, known: 0, skipped: 0, coversFrom: '2026-12-04T17:00:00.000Z', coversTo: '2026-12-05T17:00:00.000Z', createdAt: '2026-12-29T03:00:00.000Z' },
  ]);
  expect(f.audit.recent(5)).toMatchObject([{ actor: 'operator', action: 'import.done', shopId: f.shop.id, details: { import: { kind: 'orders', file: 'thu.csv', added: 1, known: 0, skipped: 0 } } }]);
  expect(f.events.map((e) => e.type)).toEqual(['orders.synced', 'import.done']);
});

test('the right sheet and header are found under a title', () => {
  const f = importFixture();
  const text = (header: string) => ({ header, format: 'text' as const });
  const bytes = writeXlsx([
    { name: 'Hướng dẫn', columns: [text('Đọc trước')], rows: [['Báo cáo đơn hàng']] },
    { name: 'orders', columns: [text('Báo cáo'), text(''), text(''), text('')], rows: [['Bếp Nhà A', '', '', ''], ['Mã đơn hàng', 'Ngày đặt hàng', 'Trạng thái đơn hàng', 'Tổng tiền'], ['A1', '05/12/2026', 'Hoàn thành', '199.000']] },
  ]);
  const file = f.importer.open(bytes, 'don.xlsx', Date.parse('2026-12-28T00:00:00Z'));
  expect(file).toMatchObject({ ok: true, guess: 'orders' });
  expect(f.importer.preview((file as { id: string }).id, { ...O, shopId: f.shop.id })).toMatchObject({ sheets: ['Hướng dẫn', 'orders'], sheet: 1, headerLine: 3, counts: { added: 1 } });
});

test('a file that can’t be read says why; one that was closed is gone; a shop is needed', () => {
  const f = importFixture();
  expect(f.importer.open(new Uint8Array([0x50, 0x4b, 3, 4, 1]), 'hong.xlsx', 0)).toEqual({ ok: false, name: 'hong.xlsx', problem: 'broken' });
  const id = f.open(PLAIN);
  expect(() => f.importer.preview(id, O)).toThrow('import_needs_shop');
  expect(() => f.importer.preview(id, { ...O, shopId: 'nobody' })).toThrow('import_needs_shop');
  f.importer.close(id);
  expect(() => f.importer.preview(id, { ...O, shopId: f.shop.id })).toThrow('import_file_gone');
});

test('a file dated in the future is as new as now', () => {
  const f = importFixture();
  f.importer.run(f.open(PLAIN, '2030-01-01T00:00:00Z'), { ...O, shopId: f.shop.id, columns: { 2: 'status' } });
  expect(f.db.prepare('SELECT file_at FROM imports').pluck().get()).toBe('2026-12-29T03:00:00.000Z');
});

test('what a file is, is guessed from its headers, and only when one kind fits best', () => {
  const f = importFixture();
  const guess = (header: string) => (f.importer.open(new TextEncoder().encode(`${header}\n1;2;3;4;5;6\n`), 'a.csv', 0) as { guess: unknown }).guess;
  expect(guess('Mã đơn hàng;Ngày đặt hàng;Tình trạng;Tên sản phẩm;Số lượng;Tổng tiền')).toBe('orders');
  expect(guess('Mã đơn hàng;Ngày thanh toán;Phí cố định;Thực nhận')).toBe('payouts');
  expect(guess('Ngày giao dịch;Ghi nợ;Ghi có;Nội dung')).toBe('bank');
  expect(guess('Mã SKU;Tên hàng;Giá vốn')).toBe('products');
  expect(guess('Ngày;Số tiền')).toBeNull();
  expect(guess('Một;Hai;Ba')).toBeNull();
});

test('a unit in a money header is never dropped: unless it is đồng, the owner is asked', () => {
  const f = importFixture();
  const missing = (header: string) => f.preview(`${header}\n05/12/2026;A;12.50\n`, { kind: 'costs' }).missing;
  expect(missing('Ngày;Loại;Số tiền (USD)')).toEqual([['amount']]);
  expect(missing('Ngày;Loại;Số tiền (nghìn đồng)')).toEqual([['amount']]);
  expect(missing('Ngày;Loại;Số tiền (VND) (triệu)')).toEqual([['amount']]);
  for (const unit of ['VND', 'VNĐ', 'đ', '₫', 'đồng', 'ĐVT: đồng']) expect(missing(`Ngày;Loại;Số tiền (${unit})`), unit).toEqual([]);
  // Brackets of a column without money say nothing about an amount.
  expect(missing('Ngày (dd/mm/yyyy);Loại;Số tiền')).toEqual([]);
});

test('of two columns with one name, the one the owner chose is remembered', () => {
  const f = importFixture();
  const csv = (day: string) => `Ngày;Loại;Số tiền;Ghi chú;Số tiền\n${day}/12/2026;Khác;1;a;900.000\n`;
  f.run(csv('25'), { kind: 'costs', columns: { 4: 'amount' } });
  const p = f.preview(csv('26'), { kind: 'costs' });
  expect(p.samples).toMatchObject([{ amount: 900000 }]);
  expect(p.columns.filter((c) => c.header === 'Số tiền')).toMatchObject([{ index: 2, field: null }, { index: 4, field: 'amount', by: 'remembered' }]);
});

test('day or month first is decided by every date of the file; when none decides, the owner is asked to look', () => {
  const f = importFixture('tiktok');
  const read = (created: string, delivered: string) => {
    const p = f.preview(`Order ID,Order Status,Created Time,Delivered Time,Order Amount\n1,Completed,${created},${delivered},100000\n2,Canceled,${created},,100000\n`, O);
    return [p.samples[0]!.at!.slice(0, 10), p.notes];
  };
  expect(read('12/05/2026 10:00:00', '12/14/2026 09:00:00')).toEqual(['2026-12-05', []]);
  expect(read('05/12/2026 10:00:00', '14/12/2026 09:00:00')).toEqual(['2026-12-05', []]);
  expect(read('05/12/2026 10:00:00', '06/12/2026 09:00:00')).toEqual(['2026-12-05', [{ code: 'dates_unsure', text: '05/12/2026 10:00:00', day: '2026-12-05' }]]);
  expect(read('2026-12-05 10:00:00', '')).toEqual(['2026-12-05', []]);
});
