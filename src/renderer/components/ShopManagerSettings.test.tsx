// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ShopDeskApi, ShopManagerStatus } from '../../shared/ipc';
import { ShopManagerSettings } from './ShopManagerSettings';

afterEach(cleanup);

const base: ShopManagerStatus = { enabled: true, hasToken: true, dryRun: true, connected: true, shops: 2 };

async function statusFor(s: Partial<ShopManagerStatus>) {
  window.shopdesk = { shopManager: { status: vi.fn(async () => ({ ...base, ...s })) } } as unknown as ShopDeskApi;
  render(<ShopManagerSettings />);
  return (await screen.findByTestId('shopmanager-status')).textContent;
}

test('shadow week: dry run says nothing reaches buyers, with the shop count and where to switch it', async () => {
  expect(await statusFor({})).toContain('Chạy thử — chỉ ghi lại, không gửi cho khách');
  expect(screen.getByTestId('shopmanager-shops').textContent).toContain('2 shop');
  expect(screen.getByText(/shopmanager\.local\.json/)).toBeTruthy();
});

test.each([
  [{ enabled: false }, 'Đang tắt'],
  [{ hasToken: false, connected: false, shops: 0 }, 'Chưa có mã kết nối'],
  [{ connected: false }, 'Không kết nối được'],
  [{ dryRun: false }, 'Đang gửi thật'],
])('%o reads "%s"', async (s, text) => {
  expect(await statusFor(s)).toContain(text);
});
