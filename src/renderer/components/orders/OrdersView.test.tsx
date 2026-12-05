// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { StoredOrder } from '../../../core/orders/orders-store';
import type { ShopDeskApi } from '../../../shared/ipc';
import { ORDERS_PAGE_LIMIT, OrdersView } from './OrdersView';

afterEach(cleanup);

const order = (i: number): StoredOrder => ({
  shopId: 's1',
  platformOrderId: String(i),
  buyerId: 'b',
  status: 'shipping',
  platformStatus: 'shipping',
  total: 1,
  currency: 'VND',
  items: [{ name: 'X', quantity: 1, price: 1 }],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
});

function mount(count: number) {
  const list = vi.fn(async () => Array.from({ length: count }, (_, i) => order(i)));
  window.shopdesk = {
    orders: { list, forConversation: vi.fn(async () => []) },
    inbox: { list: vi.fn(async () => []) },
    onEvent: () => () => {},
  } as unknown as ShopDeskApi;
  render(<OrdersView shops={[]} onOpenConversation={() => {}} />);
  return list;
}

test('says so when the list is cut off at the limit', async () => {
  const list = mount(ORDERS_PAGE_LIMIT);
  expect(await screen.findByText(`Đang hiện ${ORDERS_PAGE_LIMIT} đơn mới nhất. Dùng bộ lọc để xem đơn cũ hơn.`)).toBeTruthy();
  expect(list).toHaveBeenCalledWith(expect.objectContaining({ limit: ORDERS_PAGE_LIMIT }));
});

test('no notice when everything fits', async () => {
  mount(3);
  await screen.findByTestId('order-2');
  expect(screen.queryByText(/đơn mới nhất/)).toBeNull();
});
