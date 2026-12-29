// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ExportRequest, ExportResult } from '../../../shared/exports';
import { ExportButton, ExportReport } from './ExportButtons';
import { ToastProvider } from './Toast';

const save = vi.fn<(r: ExportRequest) => Promise<ExportResult | null>>();
const reveal = vi.fn(async () => {});
beforeEach(() => {
  save.mockReset();
  reveal.mockClear();
  window.shopdesk = { exports: { save, reveal } } as unknown as typeof window.shopdesk;
});
afterEach(cleanup);
const show = (ui: React.ReactNode) => render(<ToastProvider>{ui}</ToastProvider>);
const click = (b: HTMLElement) => act(async () => void fireEvent.click(b));
const busy = () => (screen.getByTestId('export-orders') as HTMLButtonElement).disabled;

test('a list is saved with the filters of its page, and the file can be shown in its folder', async () => {
  const saving = Promise.withResolvers<ExportResult | null>();
  save.mockReturnValue(saving.promise);
  show(<ExportButton request={{ what: 'orders', filter: { search: 'chảo' } }} />);
  await click(screen.getByTestId('export-orders'));
  expect(save).toHaveBeenCalledWith({ what: 'orders', filter: { search: 'chảo' } });
  // One file at a time.
  expect(busy()).toBe(true);
  saving.resolve({ file: 'don-hang-2026-12-29.xlsx', rows: 1250 });
  expect(await screen.findByText('Đã lưu don-hang-2026-12-29.xlsx')).toBeTruthy();
  expect(screen.getByText('1.250 dòng')).toBeTruthy();
  await click(screen.getByRole('button', { name: 'Mở thư mục' }));
  expect(reveal).toHaveBeenCalledOnce();
  expect(busy()).toBe(false);
});

test('the report comes as PDF or Excel; a closed dialog says nothing and a failure says so', async () => {
  const query = { period: { kind: 'month' as const }, platform: 'shopee' as const };
  save.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('ENOSPC'));
  show(<ExportReport query={query} />);
  await click(screen.getByRole('button', { name: 'Xuất PDF' }));
  expect(save).toHaveBeenLastCalledWith({ what: 'report', format: 'pdf', query });
  expect(screen.queryByText(/Đã lưu|Chưa tạo được/)).toBeNull();
  await click(screen.getByRole('button', { name: 'Xuất Excel' }));
  expect(save).toHaveBeenLastCalledWith({ what: 'report', format: 'xlsx', query });
  expect(await screen.findByText('Chưa tạo được file. Thử lại giúp nhé.')).toBeTruthy();
});
