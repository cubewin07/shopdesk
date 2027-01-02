// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { ListedOrder, OrderSort } from '../../../core/orders/orders-store';
import { OrdersTable } from './OrdersTable';

afterEach(cleanup);

const shop = { id: 's1', displayName: 'Shop thử', color: '#f97316', platform: 'fake' } as Shop;
const order = (over: Partial<ListedOrder>): ListedOrder => ({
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
  conversationId: null,
  flags: [],
  ...over,
});
const orders = [
  order({ buyerName: 'Khách Hà', conversationId: 'c1' }),
  order({ platformOrderId: '2790', buyerId: 'buyer_2', status: 'return_refund' }),
  order({ platformOrderId: '2779', items: [{ name: 'NÓN', quantity: 2, price: 1 }, { name: 'ÁO', quantity: 1, price: 1 }] }),
  order({ platformOrderId: '2795', buyerId: 'buyer_9', status: 'unpaid' }),
];
const newest: OrderSort = { by: 'date', dir: 'desc' };
const rest = { sort: newest, onSort: () => {}, onDismiss: () => {}, onOpenConversation: () => {} };

test('alert statuses are lacquer red', () => {
  render(<OrdersTable orders={orders} shops={[shop]} {...rest} />);
  const status = within(screen.getByTestId('order-2790')).getByText('Trả hàng/Hoàn tiền');
  expect(status.className).toContain('text-lacquer');
});

test("an earlier year's date can break before the year, and reads the same", () => {
  render(<OrdersTable orders={[order({ createdAt: '2020-06-15T08:00:00.000Z' })]} shops={[shop]} {...rest} />);
  const when = screen.getByText('15/06/2020');
  expect(when.querySelector('wbr')?.previousSibling?.textContent).toBe('15/06/');
});

test('several items show "+N sản phẩm"', () => {
  render(<OrdersTable orders={orders} shops={[shop]} {...rest} />);
  expect(within(screen.getByTestId('order-2779')).getByText('+1 sản phẩm')).toBeTruthy();
});

test('a buyer with a conversation opens it; others are plain text', () => {
  const open = vi.fn();
  render(<OrdersTable orders={orders} shops={[shop]} {...rest} onOpenConversation={open} />);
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
  render(<OrdersTable orders={multiOrders} shops={multiShops} {...rest} />);
  expect(within(screen.getByTestId('order-S1')).getByText('Chờ lấy hàng')).toBeTruthy();
  expect(within(screen.getByTestId('order-T1')).getByText('Chờ vận chuyển')).toBeTruthy();
  expect(within(screen.getByTestId('order-L1')).getByText('Chờ đóng gói')).toBeTruthy();
});

test('clicking a row selects the order while clicking buyer button opens conversation only', () => {
  const openConversation = vi.fn();
  const selectOrder = vi.fn();
  render(<OrdersTable orders={orders} shops={[shop]} {...rest} onOpenConversation={openConversation} onSelectOrder={selectOrder} />);

  fireEvent.click(within(screen.getByTestId('order-2781')).getByRole('button', { name: 'Khách Hà' }));
  expect(openConversation).toHaveBeenCalledWith('c1');
  expect(selectOrder).not.toHaveBeenCalled();

  fireEvent.click(screen.getByTestId('order-2790'));
  expect(selectOrder).toHaveBeenCalledWith(expect.objectContaining({ platformOrderId: '2790' }));
});

test('a buyer nobody names is said to be unknown, with the reason', () => {
  render(<OrdersTable orders={[order({ buyerId: '' })]} shops={[shop]} {...rest} />);
  expect(screen.getByText('Chưa rõ người mua').title).toContain('không cho biết');
});

test('a total the source does not give is unknown, never 0 ₫; what the store gave away is 0 ₫', () => {
  const store = { id: 's2', displayName: 'Tại cửa hàng', platform: 'store' } as Shop;
  render(<OrdersTable orders={[order({ total: 0 }), order({ shopId: 's2', platformOrderId: 'CH0001', total: 0 })]} shops={[shop, store]} {...rest} />);
  expect(within(screen.getByTestId('order-2781')).getByText('Chưa rõ')).toBeTruthy();
  expect(screen.getByTestId('order-2781').textContent).not.toMatch(/(^|[^\d.])0\s₫/);
  expect(within(screen.getByTestId('order-CH0001')).getByText(/^0\s₫$/)).toBeTruthy();
});

test('column headers sort, say how, and turn round on a second press', () => {
  const onSort = vi.fn();
  const { rerender } = render(<OrdersTable orders={orders} shops={[shop]} {...rest} onSort={onSort} />);
  const header = (name: string) => screen.getByRole('columnheader', { name });
  expect(header('Ngày đặt').getAttribute('aria-sort')).toBe('descending');
  expect(header('Tổng').getAttribute('aria-sort')).toBe('none');
  fireEvent.click(within(header('Tổng')).getByRole('button'));
  expect(onSort).toHaveBeenLastCalledWith({ by: 'total', dir: 'desc' });
  fireEvent.click(within(header('Trạng thái')).getByRole('button'));
  expect(onSort).toHaveBeenLastCalledWith({ by: 'status', dir: 'asc' });
  rerender(<OrdersTable orders={orders} shops={[shop]} {...rest} onSort={onSort} sort={{ by: 'total', dir: 'desc' }} />);
  fireEvent.click(within(header('Tổng')).getByRole('button'));
  expect(onSort).toHaveBeenLastCalledWith({ by: 'total', dir: 'asc' });
});

test('an unusual order names its reason, and in full with a way to dismiss it when asked to explain', () => {
  const flagged = order({ flags: [{ reason: 'late_to_ship', detail: 'Khách đặt đã 4 ngày' }] });
  const onDismiss = vi.fn();
  const onSelectOrder = vi.fn();
  const { rerender } = render(<OrdersTable orders={[flagged]} shops={[shop]} {...rest} />);
  expect(screen.getByText('Chưa gửi hàng').title).toBe('Khách đặt đã 4 ngày');
  rerender(<OrdersTable orders={[flagged]} shops={[shop]} {...rest} explain onDismiss={onDismiss} onSelectOrder={onSelectOrder} />);
  expect(screen.getByTestId('flag-2781-late_to_ship').textContent).toContain('Khách đặt đã 4 ngày');
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ qua cảnh báo “Chưa gửi hàng” của đơn 2781' }));
  expect(onDismiss).toHaveBeenCalledWith(flagged, flagged.flags[0]);
  expect(onSelectOrder).not.toHaveBeenCalled();
});
