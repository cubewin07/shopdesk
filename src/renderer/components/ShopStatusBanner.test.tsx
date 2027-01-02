// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { Shop } from '../../core/domain';
import { ShopStatusBanner } from './ShopStatusBanner';

const shop: Shop = {
  id: 's1',
  platform: 'fake',
  displayName: 'Mộc Store',
  partition: 'persist:shop-s1',
  proxy: null,
  mode: 'auto',
  dryRun: false,
  status: 'active',
  platformShopId: null,
  color: '#f97316',
  createdAt: '2026-12-05T00:00:00.000Z',
  source: 'native',
  sapoPageId: null,
  shopManagerId: null,
};

afterEach(cleanup);

test('says nothing while the shop is fine', () => {
  render(<ShopStatusBanner shop={shop} />);
  expect(screen.queryByTestId('shop-status-banner')).toBeNull();
});

const banner = (over: Partial<Shop>) => {
  cleanup();
  render(<ShopStatusBanner shop={{ ...shop, ...over }} />);
  return screen.getByTestId('shop-status-banner').textContent!;
};

test('asks for a new login, or a verification, and where', () => {
  expect(banner({ status: 'needs_login' })).toBe('Mộc Store: cần đăng nhập lạiĐăng nhập ở trang bên dưới, kể cả mã OTP. Chưa đăng nhập thì tin và đơn mới không về ShopDesk.');
  expect(banner({ status: 'needs_login', problem: 'verification_required' })).toContain('Xác minh ở trang bên dưới.');
  // Its chats come from Shop Manager: only the orders are missing.
  expect(banner({ status: 'needs_login', platform: 'tiktok' })).toContain('thì đơn mới không về');
});

test('asks for a login only when that is what helps', () => {
  for (const problem of ['messages', 'orders', 'products', 'unreachable', 'shopmanager_closed', 'shopmanager_refused'] as const) expect(banner({ status: 'degraded', problem })).not.toMatch(/đăng nhập/i);
  expect(banner({ status: 'degraded', problem: 'changed', platform: 'shopee' })).toContain('Shopee đã đổi trang, ShopDesk cần cập nhật. Bạn không cần đăng nhập lại.');
  expect(banner({ status: 'degraded', problem: 'orders' })).toContain('Mộc Store: chưa đọc được đơn hàng');
});

test('a web-only shop gets a quiet note that its chats are not read yet', () => {
  render(<ShopStatusBanner shop={{ ...shop, platform: 'tiktok' }} />);
  expect(screen.queryByTestId('shop-status-banner')).toBeNull();
  expect(screen.getByTestId('shop-web-only-note').textContent).toContain('chưa đọc tin');
});

test('shadow week: a ShopManager shop says replies are recorded, not sent; other shops say nothing', () => {
  const { rerender } = render(<ShopStatusBanner shop={{ ...shop, platform: 'shopee', shopManagerId: 'sm-1' }} shopManagerDryRun={['shopee']} />);
  expect(screen.getByTestId('shop-dry-run-note').textContent).toContain('chưa gửi cho khách');
  rerender(<ShopStatusBanner shop={shop} shopManagerDryRun={['shopee']} />);
  expect(screen.queryByTestId('shop-dry-run-note')).toBeNull();
  rerender(<ShopStatusBanner shop={{ ...shop, platform: 'shopee', shopManagerId: 'sm-1' }} shopManagerDryRun={[]} />);
  expect(screen.queryByTestId('shop-dry-run-note')).toBeNull();
});

test('a connected shop in Chạy thử says replies are recorded, not sent; a web-only one keeps its web-only note', () => {
  const { rerender } = render(<ShopStatusBanner shop={{ ...shop, dryRun: true }} />);
  expect(screen.getByTestId('shop-dry-run-note').textContent).toContain('chưa gửi cho khách');
  expect(screen.getByTestId('shop-dry-run-note').textContent).not.toContain('ShopManager');
  rerender(<ShopStatusBanner shop={{ ...shop, platform: 'tiktok', dryRun: true }} />);
  expect(screen.queryByTestId('shop-dry-run-note')).toBeNull();
  expect(screen.getByTestId('shop-web-only-note')).toBeTruthy();
});
