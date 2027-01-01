// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { BackupState } from '../../shared/backup';
import type { ShopDeskApi } from '../../shared/ipc';
import { BackupSettings } from './BackupSettings';

afterEach(cleanup);
// 9:00 by this computer's own clock, wherever it is: the page shows local time.
const last = { at: new Date(2027, 0, 1, 9).toISOString(), file: '/x/a.sqlite', elsewhere: false };
const show = (state: BackupState, more: Partial<ShopDeskApi['backup']> = {}) => {
  const backup = { state: async () => state, now: vi.fn(async () => ({ ...state, last })), choose: vi.fn(async () => ({ ...state, folder: '/Volumes/O cung', last })), show: vi.fn(async () => {}), ...more };
  window.shopdesk = { backup } as unknown as ShopDeskApi;
  render(<BackupSettings />);
  return backup;
};

test('copies now, and says when; a folder is picked in the system’s dialog', async () => {
  show({ folder: null, last: null, failed: false });
  expect(await screen.findByText(/Chưa chọn thư mục/)).toBeTruthy();
  fireEvent.click(screen.getByTestId('backup-now'));
  expect(await screen.findByText(/^Bản gần nhất: 09:00 01\/01\/2027/)).toBeTruthy();
  fireEvent.click(screen.getByTestId('backup-choose'));
  expect(await screen.findByText(/\/Volumes\/O cung/)).toBeTruthy();
});

test('says when the folder was away, and when a copy failed', async () => {
  show({ folder: '/Volumes/O cung', last: { ...last, elsewhere: true }, failed: false }, { now: async () => Promise.reject(new Error('x')) });
  expect(await screen.findByText(/Không thấy thư mục đã chọn/)).toBeTruthy();
  fireEvent.click(screen.getByTestId('backup-now'));
  expect((await screen.findByRole('alert')).textContent).toContain('Chưa sao lưu được');
});
