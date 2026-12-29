// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { ShopDeskApi } from '../../../shared/ipc';
import { OrdersFreshness } from './OrdersFreshness';

afterEach(cleanup);
const shop = (id: string, displayName: string) => ({ id, displayName, platform: 'shopee' }) as Shop;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

test('says when orders were read, which shop stopped, and which was never read', async () => {
  window.shopdesk = {
    orders: { reads: vi.fn(async () => [{ shopId: 'a', syncedAt: ago(2) }, { shopId: 'b', syncedAt: ago(300) }]) },
    onEvent: () => () => {},
  } as unknown as ShopDeskApi;
  render(<OrdersFreshness shops={[shop('a', 'Bếp A'), shop('b', 'Bếp B'), shop('c', 'Bếp C')]} />);
  const text = (await screen.findByTestId('orders-freshness')).textContent!;
  expect(text).toContain('Cập nhật lúc');
  expect(text).toContain('Bếp B: ngừng cập nhật từ');
  expect(text).toContain('Chưa đọc được đơn của: Bếp C');
  expect(text).not.toContain('Bếp A');
});
