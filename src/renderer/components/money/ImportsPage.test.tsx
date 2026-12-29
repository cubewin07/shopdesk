// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { AppEvent } from '../../../core/events';
import type { ImportOptions, ImportPreview, ImportRecord } from '../../../core/import/types';
import { ImportsPage } from './ImportsPage';

const shop = (id: string, platform: Shop['platform'], displayName: string) => ({ id, platform, displayName }) as Shop;
const SHOPS = [shop('s1', 'shopee', 'Bếp Nhà A'), shop('s2', 'tiktok', 'Bếp Nhà A')];
const PREVIEW: ImportPreview = {
  sheets: ['orders'],
  sheet: 0,
  headerLine: 1,
  columns: [
    { index: 0, header: 'Mã đơn hàng', sample: 'A1', field: 'orderId', by: 'name' },
    { index: 1, header: 'Tình trạng', sample: 'Hoàn thành', field: 'status', by: 'remembered' },
    { index: 2, header: 'Ghi chú', sample: '', field: null, by: null },
  ],
  missing: [],
  directionUnknown: false,
  counts: { added: 120, known: 30, updated: 5, skipped: 1 },
  skipped: [{ line: 14, reason: 'bad_date', value: '32/12/2026' }],
  notes: [{ code: 'unknown_status', values: [{ text: 'Đang bay', count: 2 }] }, { code: 'dates_unsure', text: '05/12/2026 08:30', day: '2026-12-05' }],
  samples: [{ at: '2026-12-05T01:30:00.000Z', title: 'A1', detail: 'Chảo vân đá ×1', amount: 199000, status: 'completed' }],
  days: { from: '2026-12-05', to: '2026-12-07' },
  complete: true,
  covers: [{ from: '2026-12-04T17:00:00.000Z', to: '2026-12-07T17:00:00.000Z' }],
  holds: { from: '2026-12-04T17:00:00.000Z', to: '2026-12-29T02:00:00.000Z' },
  costPrices: 0,
  payouts: 0,
};
const RECORD: ImportRecord = { id: 'i1', kind: 'orders', shopId: 's2', fileName: 'don-11.xlsx', added: 90, known: 0, skipped: 2, coversFrom: '2026-10-31T17:00:00.000Z', coversTo: '2026-11-30T17:00:00.000Z', createdAt: '2026-12-01T03:00:00.000Z' };

let listeners: ((e: AppEvent) => void)[];
const api = {
  choose: vi.fn(),
  open: vi.fn(),
  preview: vi.fn<(id: string, o: ImportOptions) => Promise<ImportPreview>>(),
  run: vi.fn<(id: string, o: ImportOptions) => Promise<ImportPreview>>(),
  close: vi.fn(async () => {}),
  history: vi.fn<() => Promise<ImportRecord[]>>(),
};
beforeEach(() => {
  listeners = [];
  vi.clearAllMocks();
  api.choose.mockResolvedValue({ ok: true, id: 'f1', name: 'don-12.xlsx', guess: 'orders' });
  api.open.mockResolvedValue({ ok: true, id: 'f2', name: 'tha.csv', guess: null });
  api.preview.mockResolvedValue(PREVIEW);
  api.run.mockResolvedValue(PREVIEW);
  api.history.mockResolvedValue([RECORD]);
  (window as unknown as { shopdesk: unknown }).shopdesk = { imports: api, onEvent: (fn: (e: AppEvent) => void) => (listeners.push(fn), () => {}) };
});
afterEach(cleanup);

const page = (shops = SHOPS) => render(<ImportsPage shops={shops} onOpenSection={() => {}} />);
const openFile = async (shops = SHOPS) => {
  const view = page(shops);
  fireEvent.click(screen.getByTestId('import-choose'));
  await screen.findByTestId('import-file-name');
  return view;
};
const lastOptions = () => api.preview.mock.calls.at(-1)![1];

test('past imports say what came in, for which shop and which days', async () => {
  page();
  const row = await screen.findByTestId('import-record');
  for (const text of ['Đơn hàng', 'don-11.xlsx', 'Bếp Nhà A (TikTok Shop) · từ 01/11/2026 đến 30/11/2026', '90 mới, 0 đã có, 2 bỏ qua']) expect(within(row).getByText(text)).toBeTruthy();
});

test('choose a file, pick the shop, see what it brings, import it', async () => {
  await openFile();
  expect(document.activeElement?.textContent).toBe('don-12.xlsx');
  expect(screen.getByText('Chọn shop mà file này thuộc về.')).toBeTruthy();
  expect(api.preview).not.toHaveBeenCalled();

  fireEvent.change(screen.getByTestId('import-shop'), { target: { value: 's2' } });
  const summary = await screen.findByTestId('import-summary');
  expect(summary.textContent).toBe('Sẽ thêm 120 đơn30 đơn đã có, trong đó 5 được cập nhật · 1 dòng bị bỏ qua');
  expect(api.preview).toHaveBeenLastCalledWith('f1', { kind: 'orders', shopId: 's2' });
  expect(screen.getByTestId('import-skipped').textContent).toBe('Dòng 14không đọc được ngày: 32/12/2026');
  expect(screen.getByTestId('import-notes').textContent).toContain('Đang bay (2)');
  expect(screen.getByTestId('import-notes').textContent).toContain('ShopDesk đọc “05/12/2026 08:30” là ngày 5 tháng 12.');
  expect(screen.getByText('Sau khi nhập, ShopDesk có đủ đơn của shop từ 05/12/2026 đến 29/12/2026.')).toBeTruthy();

  fireEvent.click(screen.getByTestId('import-run'));
  expect((await screen.findByTestId('import-result')).textContent).toContain('Đã thêm 120 đơn');
  expect(api.run).toHaveBeenCalledExactlyOnceWith('f1', { kind: 'orders', shopId: 's2' });
  expect(screen.queryByTestId('import-run')).toBeNull();
  api.history.mockResolvedValue([{ ...RECORD, id: 'i2', fileName: 'don-12.xlsx' }, RECORD]);
  act(() => listeners.forEach((fn) => fn({ type: 'import.done', kind: 'orders' })));
  await waitFor(() => expect(screen.getAllByTestId('import-record')).toHaveLength(2));

  fireEvent.click(screen.getByTestId('import-another'));
  expect(api.close).toHaveBeenCalledWith('f1');
  expect(screen.getByTestId('import-drop')).toBeTruthy();
});

test('a missing column is asked for, and the owner’s choice moves the field', async () => {
  api.preview.mockResolvedValue({ ...PREVIEW, missing: [['status']], columns: PREVIEW.columns.map((c) => (c.index === 1 ? { ...c, field: null, by: null } : c)), counts: { added: 0, known: 0, updated: 0, skipped: 0 } });
  await openFile([SHOPS[0]!]);
  expect((await screen.findByTestId('import-missing')).textContent).toContain('Chưa biết cột nào là trạng thái đơn');
  expect(screen.getByTestId<HTMLButtonElement>('import-run').disabled).toBe(true);
  expect(screen.getAllByTestId('import-column')).toHaveLength(3);
  fireEvent.change(screen.getByRole('combobox', { name: 'Cột Tình trạng là gì' }), { target: { value: 'status' } });
  await waitFor(() => expect(lastOptions()).toEqual({ kind: 'orders', shopId: 's1', columns: { 1: 'status' } }));
});

test('unused columns stay out of the way until asked for', async () => {
  await openFile([SHOPS[0]!]);
  await screen.findByTestId('import-summary');
  expect(screen.getAllByTestId('import-column')).toHaveLength(2);
  expect(screen.getByText('Hoàn thành · nhớ từ lần trước')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Xem 1 cột không dùng' }));
  expect(screen.getAllByTestId('import-column')).toHaveLength(3);
});

test('while an answer about other options is on its way, nothing can be imported', async () => {
  await openFile([SHOPS[0]!]);
  await screen.findByTestId('import-summary');
  let answer!: (p: ImportPreview) => void;
  api.preview.mockReturnValue(new Promise((r) => (answer = r)));
  fireEvent.click(screen.getByTestId('import-complete'));
  expect(lastOptions()).toMatchObject({ complete: false });
  expect(screen.getByTestId<HTMLButtonElement>('import-run').disabled).toBe(true);
  await act(async () => answer({ ...PREVIEW, complete: false, covers: [] }));
  expect(screen.getByTestId<HTMLButtonElement>('import-run').disabled).toBe(false);
});

test('a file that can’t be read says why and what to do; a failed import wrote nothing', async () => {
  api.choose.mockResolvedValueOnce({ ok: false, name: 'cu.xls', problem: 'old_format' });
  page([SHOPS[0]!]);
  fireEvent.click(screen.getByTestId('import-choose'));
  expect((await screen.findByRole('alert')).textContent).toBe('Không đọc được cu.xlsĐây là file Excel đời cũ (.xls). Mở bằng Excel, chọn Lưu thành .xlsx, rồi chọn file mới.');

  api.run.mockRejectedValue(new Error('boom'));
  fireEvent.click(screen.getByTestId('import-choose'));
  await screen.findByTestId('import-summary');
  fireEvent.click(screen.getByTestId('import-run'));
  expect((await screen.findByRole('alert')).textContent).toContain('chưa có gì được ghi');
});

test('a dropped file goes over as bytes; two files at once are refused', async () => {
  page([SHOPS[0]!]);
  const zone = screen.getByTestId('import-drop');
  const file = new File(['a;b'], 'tha.csv', { lastModified: 5 });
  Object.assign(file, { arrayBuffer: async () => new TextEncoder().encode('a;b').buffer });
  fireEvent.drop(zone, { dataTransfer: { files: [file, file] } });
  expect(screen.getByRole('alert').textContent).toContain('một file');
  fireEvent.drop(zone, { dataTransfer: { files: [file] } });
  expect((await screen.findByTestId('import-file-name')).textContent).toBe('tha.csv');
  expect(api.open).toHaveBeenCalledWith({ name: 'tha.csv', modifiedAt: 5, bytes: expect.anything() });
  expect(screen.getByText('Chọn xem file này là gì.')).toBeTruthy();
  // With nothing chosen yet, the first choice can still be reached from the keyboard.
  expect(screen.getAllByRole('radio').map((r) => r.tabIndex)[0]).toBe(0);
});

test('costs that differ from another file: the owner says whether to add them', async () => {
  api.choose.mockResolvedValue({ ok: true, id: 'f3', name: 'ads.csv', guess: 'ads' });
  api.preview.mockResolvedValue({ ...PREVIEW, days: null, notes: [{ code: 'costs_differ', count: 3 }] });
  await openFile();
  expect((await screen.findByTestId('import-notes')).textContent).toContain('3 khoản trong file này trùng');
  expect(lastOptions().addToKnown).toBeUndefined();
  fireEvent.click(screen.getByTestId('import-add'));
  await waitFor(() => expect(lastOptions().addToKnown).toBe(true));
});
