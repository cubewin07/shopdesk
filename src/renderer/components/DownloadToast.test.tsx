// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { AppEvent } from '../../core/events';
import type { ShopDeskApi } from '../../shared/ipc';
import { DownloadToast } from './DownloadToast';

afterEach(cleanup);

let emit: (e: AppEvent) => void;
let showInFolder: ReturnType<typeof vi.fn>;

beforeEach(() => {
  const listeners: ((e: AppEvent) => void)[] = [];
  emit = (e) => act(() => listeners.forEach((l) => l(e)));
  showInFolder = vi.fn(async () => {});
  window.shopdesk = {
    browser: { navigate: vi.fn(), state: vi.fn(), showInFolder },
    onEvent: (fn: (e: AppEvent) => void) => {
      listeners.push(fn);
      return () => {};
    },
  } as unknown as ShopDeskApi;
});

test('a finished download shows its name and opens the folder', () => {
  render(<DownloadToast />);
  emit({ type: 'download.done', shopId: 's1', downloadId: 'd1', filename: 'export (1).csv', state: 'completed' });
  expect(screen.getByText('Đã tải xuống “export (1).csv”')).toBeTruthy();
  fireEvent.click(screen.getByTestId('download-show'));
  expect(showInFolder).toHaveBeenCalledWith('d1');
});

test('a failed download says so', () => {
  render(<DownloadToast />);
  emit({ type: 'download.done', shopId: 's1', downloadId: 'd2', filename: 'big.xlsx', state: 'interrupted' });
  expect(screen.getByText('Tải xuống thất bại: big.xlsx')).toBeTruthy();
  expect(screen.queryByTestId('download-show')).toBeNull();
});

test('it can be closed', () => {
  render(<DownloadToast />);
  emit({ type: 'download.done', shopId: 's1', downloadId: 'd1', filename: 'a.csv', state: 'completed' });
  fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
  expect(screen.queryByText('Đã tải xuống “a.csv”')).toBeNull();
});
