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
  render(<ShopStatusBanner shop={{ ...shop, platform: 'shopee' }} />);
  expect(screen.queryByTestId('shop-status-banner')).toBeNull();
  expect(screen.getByTestId('shop-web-only-note').textContent).toContain('chưa đọc tin');
});
