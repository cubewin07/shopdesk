import { beforeEach, expect, test } from 'vitest';
import { importFixture } from './test-helpers';

const B = { kind: 'bank', shopId: undefined } as const;
let f: ReturnType<typeof importFixture>;
beforeEach(() => void (f = importFixture()));
const entries = () => f.db.prepare('SELECT booked_at, amount, description, reference FROM bank_entries ORDER BY booked_at, rowid').raw().all();

test('a statement with a column each way, under the bank’s own lines', () => {
  const csv = `NGÂN HÀNG THỬ;;;;
SAO KÊ TÀI KHOẢN;;;;
Ngày giao dịch;Số tham chiếu;Số tiền ghi nợ;Số tiền ghi có;Mô tả
05/12/2026;FT01;;1.500.000;SHOPEE TT DON HANG
05/12/2026;FT02;200.000;;MUA BANG KEO
05/12/2026;FT02;200.000;;MUA BANG KEO
06/12/2026;FT03;1;2;SAI
Tổng cộng;;400.000;1.500.000;
`;
  const p = f.run(csv, B);
  expect(p).toMatchObject({ headerLine: 3, counts: { added: 3, known: 0, updated: 0, skipped: 2 } });
  expect(p.skipped.map((s) => [s.line, s.reason])).toEqual([[7, 'both_ways'], [8, 'total_row']]);
  expect(entries()).toEqual([
    ['2026-12-04T17:00:00.000Z', 1500000, 'SHOPEE TT DON HANG', 'FT01'],
    ['2026-12-04T17:00:00.000Z', -200000, 'MUA BANG KEO', 'FT02'],
    ['2026-12-04T17:00:00.000Z', -200000, 'MUA BANG KEO', 'FT02'],
  ]);
  expect(f.run(csv, B).counts).toMatchObject({ added: 0, known: 3 });
  expect(f.importer.history()[0]).toMatchObject({ kind: 'bank', shopId: null, coversFrom: '2026-12-05', coversTo: '2026-12-05' });
});

test('one amount column: by its sign, or by a column that says which way', () => {
  f.run('Ngày;Số tiền;Nội dung\n05/12/2026;+1.000;A\n05/12/2026;-2.000;B\n', B);
  f.run('Ngày;Số tiền;Nợ/Có;Nội dung\n06/12/2026;1.000;Có;C\n06/12/2026;2.000;Nợ;D\n06/12/2026;3.000;?;E\n', B);
  expect(entries().map((e) => (e as unknown[])[1])).toEqual([1000, -2000, 1000, -2000]);
});

test('nothing says which way the money went: nothing is imported', () => {
  expect(f.preview('Ngày;Số tiền;Nội dung\n05/12/2026;1.000;A\n', B)).toMatchObject({ directionUnknown: true, counts: { added: 0 } });
  expect(f.preview('Ngày;Ghi có;Nội dung\n05/12/2026;1.000;A\n', B)).toMatchObject({ directionUnknown: true });
});

test('a column of + and - says which way, also when there is only money out', () => {
  const csv = (rows: string) => `Ngày;Số tiền;Nợ/Có;Nội dung\n${rows}`;
  expect(f.run(csv('05/12/2026;1.000;+;A\n05/12/2026;2.000;-;B\n05/12/2026;3.000;;C\n'), B).counts).toMatchObject({ added: 2, skipped: 1 });
  expect(f.run(csv('06/12/2026;4.000;-;D\n'), B).directionUnknown).toBe(false);
  expect(entries().map((e) => (e as unknown[])[1])).toEqual([1000, -2000, -4000]);
});
