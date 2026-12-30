// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AppEvent } from '../../core/events';
import type { ShopDeskApi } from '../../shared/ipc';
import { DownloadToast } from './DownloadToast';
import { ToastProvider } from './ui/Toast';

afterEach(cleanup);

let emit: (e: AppEvent) => void;
let showInFolder: ReturnType<typeof vi.fn>;
const openPdf = vi.fn(async () => {});

beforeEach(() => {
  const listeners: ((e: AppEvent) => void)[] = [];
  emit = (e) => act(() => listeners.forEach((l) => l(e)));
  showInFolder = vi.fn(async () => {});
  window.shopdesk = {
    browser: { navigate: vi.fn(), state: vi.fn(), showInFolder, openPdf },
    onEvent: (fn: (e: AppEvent) => void) => {
      listeners.push(fn);
      return () => {};
    },
  } as unknown as ShopDeskApi;
});

function renderDownloadToast() {
  return render(
    <ToastProvider>
      <DownloadToast />
    </ToastProvider>,
  );
}

test('shipping labels open to be printed', () => {
  renderDownloadToast();
  emit({ type: 'download.done', shopId: 's1', downloadId: 'd2', filename: 'Phieu-giao.PDF', state: 'completed' });
  fireEvent.click(screen.getByTestId('download-print'));
  expect(openPdf).toHaveBeenCalledWith('d2');
});

test('a finished download shows its name and opens the folder', () => {
  renderDownloadToast();
  emit({ type: 'download.done', shopId: 's1', downloadId: 'd1', filename: 'export (1).csv', state: 'completed' });
  expect(screen.getByText('Đã tải xuống “export (1).csv”')).toBeTruthy();
  fireEvent.click(screen.getByTestId('download-show'));
  expect(showInFolder).toHaveBeenCalledWith('d1');
});

test('a failed download says so', () => {
  renderDownloadToast();
  emit({ type: 'download.done', shopId: 's1', downloadId: 'd2', filename: 'big.xlsx', state: 'interrupted' });
  expect(screen.getByText('Tải xuống thất bại: big.xlsx')).toBeTruthy();
  expect(screen.queryByTestId('download-show')).toBeNull();
});

test('it can be closed', () => {
  renderDownloadToast();
  emit({ type: 'download.done', shopId: 's1', downloadId: 'd1', filename: 'a.csv', state: 'completed' });
  fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
  expect(screen.queryByText('Đã tải xuống “a.csv”')).toBeNull();
});

test('a new download replaces the previous download toast', () => {
  renderDownloadToast();
  emit({ type: 'download.done', shopId: 's1', downloadId: 'd1', filename: 'export.csv', state: 'completed' });
  emit({ type: 'download.done', shopId: 's1', downloadId: 'd2', filename: 'export (1).csv', state: 'completed' });
  const toasts = screen.getAllByTestId('download-toast');
  expect(toasts).toHaveLength(1);
  expect(toasts[0]?.textContent).toContain('Đã tải xuống “export (1).csv”');
});
