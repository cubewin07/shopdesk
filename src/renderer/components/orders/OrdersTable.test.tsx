// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { OrdersTable } from './OrdersTable';

afterEach(cleanup);

const shop = { id: 's1', displayName: 'Shop thử', color: '#f97316', platform: 'fake' } as Shop;
const order = (over: Partial<StoredOrder>): StoredOrder => ({
  shopId: 's1',
  platformOrderId: '2781',
  buyerId: 'buyer_1',
  status: 'shipping',
  platformStatus: 'shipping',
  total: 129000,
  currency: 'VND',
  items: [{ name: 'ÁO THUN BASIC', variant: 'M', quantity: 1, price: 129000 }],
  createdAt: '2026-12-03T08:00:00.000Z',
  updatedAt: '2026-12-03T08:00:00.000Z',
  ...over,
});
const orders = [
  order({}),
  order({ platformOrderId: '2790', buyerId: 'buyer_2', status: 'return_refund' }),
  order({ platformOrderId: '2779', items: [{ name: 'NÓN', quantity: 2, price: 1 }, { name: 'ÁO', quantity: 1, price: 1 }] }),
  order({ platformOrderId: '2795', buyerId: 'buyer_9', status: 'unpaid' }),
];
const links = new Map([['s1|buyer_1', { conversationId: 'c1', buyerName: 'Khách Hà' }]]);

test('alert statuses are lacquer red', () => {
  render(<OrdersTable orders={orders} shops={[shop]} links={links} onOpenConversation={() => {}} />);
  const status = within(screen.getByTestId('order-2790')).getByText('Trả hàng/Hoàn tiền');
  expect(status.className).toContain('text-lacquer');
});

test('several items show "+N sản phẩm"', () => {
  render(<OrdersTable orders={orders} shops={[shop]} links={links} onOpenConversation={() => {}} />);
  expect(within(screen.getByTestId('order-2779')).getByText('+1 sản phẩm')).toBeTruthy();
});

test('a buyer with a conversation opens it; others are plain text', () => {
  const open = vi.fn();
  render(<OrdersTable orders={orders} shops={[shop]} links={links} onOpenConversation={open} />);
  fireEvent.click(within(screen.getByTestId('order-2781')).getByRole('button', { name: 'Khách Hà' }));
  expect(open).toHaveBeenCalledWith('c1');
  expect(within(screen.getByTestId('order-2795')).queryByRole('button')).toBeNull();
  expect(within(screen.getByTestId('order-2795')).getByText('buyer_9')).toBeTruthy();
});
