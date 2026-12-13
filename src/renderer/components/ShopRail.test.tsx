// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import type { Shop } from '../../core/domain';
import { ShopRail } from './ShopRail';

const base: Shop = {
  id: 's1',
  platform: 'shopee',
  displayName: 'Áo Len Mộc',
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

describe('ShopRail', () => {
  test('shows the unread count per shop, and none when there is nothing unread', () => {
    const other: Shop = { ...base, id: 's2', displayName: 'Mộc Kids' };
    render(<ShopRail shops={[base, other]} unread={{ s1: 3 }} activeShopId={null} onSelect={() => {}} onAdd={() => {}} />);
    expect(screen.getByTestId('shop-unread-Áo Len Mộc').textContent).toBe('3');
    expect(screen.queryByTestId('shop-unread-Mộc Kids')).toBeNull();
  });

  test('a shop that needs login says so instead of its mode', () => {
    render(<ShopRail shops={[{ ...base, status: 'needs_login' }]} activeShopId={null} onSelect={() => {}} onAdd={() => {}} />);
    const item = screen.getByTestId('shop-item-Áo Len Mộc');
    expect(item.textContent).toContain('Cần đăng nhập');
    expect(item.textContent).not.toContain('Tự động');
  });

  test('marks the open shop as the current page', () => {
    render(<ShopRail shops={[base]} activeShopId="s1" onSelect={() => {}} onAdd={() => {}} />);
    expect(screen.getByTestId('shop-item-Áo Len Mộc').getAttribute('aria-current')).toBe('page');
  });
});
