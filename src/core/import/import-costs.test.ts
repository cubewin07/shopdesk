import { beforeEach, describe, expect, test } from 'vitest';
import { CostsStore } from '../finance/costs-store';
import { writeXlsx } from '../sheet/write-xlsx';
import { importFixture } from './test-helpers';

let f: ReturnType<typeof importFixture>;
beforeEach(() => void (f = importFixture()));
const costs = () => f.db.prepare('SELECT kind, amount, spread, on_day, platform, shop_id, note FROM costs ORDER BY on_day, rowid').raw().all();

describe('ad spend', () => {
  const HEAD = 'Ngày;Tên chiến dịch;Chi phí\n';
  test('is a cost of the shop for each day; the same file twice adds nothing, a newer one corrects', () => {
    const csv = (a: string) => `${HEAD}15/12/2026;Tìm kiếm;${a}\n16/12/2026;Tìm kiếm;0\n15/12/2026;Khám phá;50.000\nTổng;;999\n`;
    expect(f.run(csv('200.000'), { kind: 'ads' }, '2026-12-17T00:00:00Z').counts).toEqual({ added: 3, known: 0, updated: 0, skipped: 1 });
    expect(costs()).toEqual([
      ['ads', 200000, 'day', '2026-12-15', null, f.shop.id, 'Tìm kiếm'],
      ['ads', 50000, 'day', '2026-12-15', null, f.shop.id, 'Khám phá'],
      ['ads', 0, 'day', '2026-12-16', null, f.shop.id, 'Tìm kiếm'],
    ]);
    expect(f.run(csv('200.000'), { kind: 'ads' }, '2026-12-17T00:00:00Z')).toMatchObject({ counts: { added: 0, known: 3, updated: 0 }, notes: [] });
    expect(f.run(csv('210.000'), { kind: 'ads' }, '2026-12-18T00:00:00Z').counts).toMatchObject({ added: 0, known: 3, updated: 1 });
    expect(f.run(csv('200.000'), { kind: 'ads' }, '2026-12-17T00:00:00Z').counts).toMatchObject({ known: 3, updated: 0 });
  });

  test('ad costs already there for those days are pointed out, since both would count', () => {
    new CostsStore(f.db).add({ kind: 'ads', amount: 3_000_000, spread: 'month', onDay: '2026-12-01', shopId: f.shop.id });
    expect(f.preview(`${HEAD}05/12/2026;A;1\n06/12/2026;A;1\n30/11/2026;A;1\n`, { kind: 'ads' }).notes).toEqual([{ code: 'ads_overlap', days: 2 }]);
  });

  test('another report of the same days replaces the first unless the owner says to add it', () => {
    const report = (a: string) => `Ngày;Chi phí\n15/12/2026;${a}\n16/12/2026;30.000\n`;
    const total = () => f.db.prepare('SELECT SUM(amount) FROM costs').pluck().get();
    const [first, second] = ['2026-12-17T00:00:00Z', '2026-12-18T00:00:00Z'];
    f.run(report('200.000'), { kind: 'ads' }, first);
    expect(f.preview(report('50.000'), { kind: 'ads' }, second)).toMatchObject({ counts: { added: 0, known: 2, updated: 1 }, notes: [{ code: 'costs_differ', count: 1 }] });
    const add = { kind: 'ads', addToKnown: true } as const;
    expect(f.run(report('50.000'), add, second)).toMatchObject({ counts: { added: 2, known: 0, updated: 0 }, notes: [{ code: 'costs_differ', count: 1 }, { code: 'ads_overlap', days: 2 }] });
    expect(total()).toBe(310_000);
    // Either file again, added or not, changes nothing.
    for (const o of [add, { kind: 'ads' } as const]) {
      expect(f.run(report('50.000'), o, second).counts).toMatchObject({ added: 0, known: 2, updated: 0 });
      expect(f.run(report('200.000'), o, first).counts).toMatchObject({ added: 0, known: 2, updated: 0 });
    }
    expect(total()).toBe(310_000);
  });

  test('a file without days needs its month', () => {
    const csv = 'Tên chiến dịch;Chi phí\nTìm kiếm;-200.000\nKhám phá;-50.000\n';
    expect(f.preview(csv, { kind: 'ads' }).missing).toEqual([['day']]);
    expect(f.run(csv, { kind: 'ads', month: '2026-11' }).counts.added).toBe(2);
    expect(costs()[0]).toEqual(['ads', 200000, 'month', '2026-11-01', null, f.shop.id, 'Tìm kiếm']);
  });
});

test('other costs: kinds by the owner’s words, months, and whom they belong to', () => {
  const csv = `Ngày;Loại chi phí;Ghi chú;Số tiền;Shop
Tháng 12/2026;Thuê kho;Gò Vấp;7.000.000;
05/12/2026;Lương;Chị Tư;3.000.000;Chung
05/12/2026;Thùng carton;;400.000;Shopee
06/12/2026;Sửa máy in;;150.000;Bếp Nhà A
07/12/2026;Điện;;150.000;Shop lạ
08/12/2026;Điện;;-5;
09/12/2026;Điện;;;
`;
  const p = f.run(csv, { kind: 'costs', shopId: undefined });
  expect(costs()).toEqual([
    ['rent', 7000000, 'month', '2026-12-01', null, null, 'Gò Vấp'],
    ['wages', 3000000, 'day', '2026-12-05', null, null, 'Chị Tư'],
    ['packaging', 400000, 'day', '2026-12-05', 'shopee', null, ''],
    ['other', 150000, 'day', '2026-12-06', null, f.shop.id, 'Sửa máy in'],
  ]);
  expect(p.skipped).toEqual([{ line: 6, reason: 'unknown_owner', value: 'Shop lạ' }, { line: 7, reason: 'negative', value: '-5' }, { line: 8, reason: 'no_amount' }]);
});

test('only a row that is nothing but a total is left out as one', () => {
  const csv = 'Khoản chi;Ngày;Số tiền\nCông nhân đóng gói;05/12/2026;5.000.000\nTổng vệ sinh kho;06/12/2026;300.000\nCông tháng 12;07/12/2026;1\nTổng cộng;;5.300.000\nCộng:;;5.300.000\nTổng chi phí tháng 12/2026;;5.300.000\n';
  const p = f.preview(csv, { kind: 'costs' });
  expect(p.counts).toMatchObject({ added: 3, skipped: 3 });
  expect(p.skipped.map((s) => [s.line, s.reason])).toEqual([[5, 'total_row'], [6, 'total_row'], [7, 'total_row']]);
  expect(f.preview('Tên sản phẩm;Giá vốn\nCông tắc bếp từ;50.000\nTổng;50.000\n', { kind: 'products' }).counts).toMatchObject({ added: 1, skipped: 1 });
});

test('Excel turns a typed 11/2026 into the first of the month: under "Tháng" that is still the month', () => {
  const run = (header: string, days: string[]) => {
    f = importFixture();
    const bytes = writeXlsx([{ name: 'Chi', columns: [{ header, format: 'date' }, { header: 'Khoản mục' }, { header: 'Số tiền', format: 'money' }], rows: days.map((d) => [d, 'Tiền nhà', 10_000_000]) }]);
    const file = f.importer.open(bytes, 'chi.xlsx', Date.parse('2026-12-28T00:00:00Z')) as { id: string };
    f.importer.run(file.id, { kind: 'costs' });
    return costs().map((c) => (c as unknown[]).slice(2, 4));
  };
  expect(run('Tháng', ['2026-11-01', '2026-12-05'])).toEqual([['month', '2026-11-01'], ['day', '2026-12-05']]);
  expect(run('Ngày', ['2026-11-01'])).toEqual([['day', '2026-11-01']]);
});

test('a row the owner corrected by hand is never changed back by a file', () => {
  const csv = (a: string) => `Ngày;Ghi chú;Số tiền\n05/12/2026;Băng keo;${a}\n`;
  f.run(csv('10.000'), { kind: 'costs' }, '2026-12-06T00:00:00Z');
  f.db.prepare("UPDATE costs SET amount = 12000, updated_at = '2026-12-30T00:00:00.000Z'").run();
  expect(f.run(csv('11.000'), { kind: 'costs' }, '2026-12-20T00:00:00Z').counts).toMatchObject({ known: 1, updated: 0 });
  expect(f.db.prepare('SELECT amount FROM costs').pluck().all()).toEqual([12000]);
});
