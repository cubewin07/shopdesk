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

test('asks for a new login when the shop is logged out', () => {
  render(<ShopStatusBanner shop={{ ...shop, status: 'needs_login' }} />);
  expect(screen.getByTestId('shop-status-banner').textContent).toContain('Mộc Store cần đăng nhập lại');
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
