// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ShopDeskApi, ShopManagerStatus } from '../../shared/ipc';
import { ShopManagerSettings } from './ShopManagerSettings';

afterEach(cleanup);

const base: ShopManagerStatus = { enabled: true, readOnly: false, hasToken: true, dryRun: true, connected: true, shops: 2, autoShops: 0 };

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
  [{ enabled: false, readOnly: true }, 'Chỉ đọc — lấy đơn hàng, đánh giá và chat TikTok, không gửi gì cho khách'],
  [{ enabled: false, readOnly: true, connected: false }, 'Không kết nối được'],
  [{ hasToken: false, connected: false, shops: 0 }, 'Chưa có mã kết nối'],
  [{ connected: false }, 'Không kết nối được'],
  [{ dryRun: false }, 'Duyệt hết — chỉ gửi khi bạn bấm Gửi hoặc tự trả lời'],
  [{ dryRun: false, autoShops: 1 }, 'Đang gửi thật — 1 shop Tự động'],
])('%o reads "%s"', async (s, text) => {
  expect(await statusFor(s)).toContain(text);
});
