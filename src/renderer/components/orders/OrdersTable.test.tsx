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

test('shows per-platform to_ship labels for Shopee, TikTok and Lazada', () => {
  const multiShops = [
    { id: 's-shopee', displayName: 'Shopee bếp', color: '#ee4d2d', platform: 'shopee' } as Shop,
    { id: 's-tiktok', displayName: 'TikTok bếp', color: '#111111', platform: 'tiktok' } as Shop,
    { id: 's-lazada', displayName: 'Lazada bếp', color: '#1a2bb8', platform: 'lazada' } as Shop,
  ];
  const multiOrders = [
    order({ shopId: 's-shopee', platformOrderId: 'S1', status: 'to_ship' }),
    order({ shopId: 's-tiktok', platformOrderId: 'T1', status: 'to_ship' }),
    order({ shopId: 's-lazada', platformOrderId: 'L1', status: 'to_ship' }),
  ];
  render(<OrdersTable orders={multiOrders} shops={multiShops} links={new Map()} onOpenConversation={() => {}} />);
  expect(within(screen.getByTestId('order-S1')).getByText('Chờ lấy hàng')).toBeTruthy();
  expect(within(screen.getByTestId('order-T1')).getByText('Chờ vận chuyển')).toBeTruthy();
  expect(within(screen.getByTestId('order-L1')).getByText('Chờ đóng gói')).toBeTruthy();
});

test('clicking a row selects the order while clicking buyer button opens conversation only', () => {
  const openConversation = vi.fn();
  const selectOrder = vi.fn();
  render(<OrdersTable orders={orders} shops={[shop]} links={links} onOpenConversation={openConversation} onSelectOrder={selectOrder} />);

  fireEvent.click(within(screen.getByTestId('order-2781')).getByRole('button', { name: 'Khách Hà' }));
  expect(openConversation).toHaveBeenCalledWith('c1');
  expect(selectOrder).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('order-2790'));
  expect(selectOrder).toHaveBeenCalledWith(expect.objectContaining({ platformOrderId: '2790' }));
});
