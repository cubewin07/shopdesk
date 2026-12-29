// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { StoredOrder } from '../../../core/orders/orders-store';
import type { ShopDeskApi } from '../../../shared/ipc';
import { ORDERS_PAGE_LIMIT, OrdersView } from './OrdersView';

afterEach(cleanup);

const shops = [{ id: 's1', displayName: 'Shop bếp', color: '#ee4d2d', platform: 'shopee' } as Shop];

const order = (i: number, over: Partial<StoredOrder> = {}): StoredOrder => ({
  shopId: 's1',
  platformOrderId: String(i),
  buyerId: `b${i}`,
  status: 'shipping',
  platformStatus: 'shipping',
  total: 100_000,
  currency: 'VND',
  items: [{ name: 'CHẢO CHỐNG DÍNH', quantity: 1, price: 100_000 }],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

function mountWithOrders(orderList: StoredOrder[], inboxItems: Partial<InboxItem>[] = []) {
  const list = vi.fn(async () => orderList);
  window.shopdesk = {
    orders: { list, forConversation: vi.fn(async () => []), reads: vi.fn(async () => []) },
    inbox: { list: vi.fn(async () => inboxItems) },
    onEvent: () => () => {},
  } as unknown as ShopDeskApi;
  const view = render(<OrdersView shops={shops} onOpenConversation={() => {}} />);
  return { list, ...view };
}

test('says so when the list is cut off at the limit', async () => {
  const { list } = mountWithOrders(Array.from({ length: ORDERS_PAGE_LIMIT }, (_, i) => order(i)));
  expect(await screen.findByText(`Đang hiện ${ORDERS_PAGE_LIMIT} đơn mới nhất. Dùng bộ lọc để xem đơn cũ hơn.`)).toBeTruthy();
  expect(list).toHaveBeenCalledWith(expect.objectContaining({ limit: ORDERS_PAGE_LIMIT }));
});

test('no notice when everything fits', async () => {
  mountWithOrders([order(0), order(1), order(2)]);
  await screen.findByTestId('order-2');
  expect(screen.queryByText(/đơn mới nhất/)).toBeNull();
});

test('a chosen status also finds orders older than the newest ones loaded', async () => {
  const newest = Array.from({ length: ORDERS_PAGE_LIMIT }, (_, i) => order(i));
  const old = order(9999, { status: 'to_ship', createdAt: '2026-10-20T00:00:00.000Z' });
  const list = vi.fn(async (f: { status?: string }) => (f.status === 'to_ship' ? [old] : newest));
  window.shopdesk = { orders: { list, reads: vi.fn(async () => []) }, inbox: { list: vi.fn(async () => []) }, onEvent: () => () => {} } as unknown as ShopDeskApi;
  render(<OrdersView shops={shops} initialStatus="to_ship" onOpenConversation={() => {}} />);
  expect(await screen.findByTestId('order-9999')).toBeTruthy();
  expect(screen.getByTestId('status-chip-to_ship').textContent).toContain('1');
  // Every order of this status is shown, so nothing is cut off.
  expect(screen.queryByText(/đơn mới nhất/)).toBeNull();
});

test('status chips show counts, replace status select, and filter orders', async () => {
  mountWithOrders([
    order(2781, { status: 'shipping' }),
    order(2782, { status: 'shipping' }),
    order(2790, { status: 'return_refund' }),
  ]);

  await screen.findByTestId('order-2781');
  expect(screen.queryByRole('combobox', { name: 'Lọc theo trạng thái' })).toBeNull();

  const allChip = screen.getByTestId('status-chip-all');
  const shippingChip = screen.getByTestId('status-chip-shipping');
  const returnChip = screen.getByTestId('status-chip-return_refund');

  expect(allChip.textContent).toContain('Tất cả');
  expect(allChip.textContent).toContain('3');
  expect(allChip.getAttribute('aria-pressed')).toBe('true');
  expect(shippingChip.textContent).toContain('Đang giao');
  expect(shippingChip.textContent).toContain('2');
  expect(returnChip.textContent).toContain('Trả hàng/Hoàn tiền');
  expect(returnChip.textContent).toContain('1');

  fireEvent.click(returnChip);
  expect(returnChip.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByTestId('order-2790')).toBeTruthy();
  expect(screen.queryByTestId('order-2781')).toBeNull();

  fireEvent.click(allChip);
  expect(screen.getByTestId('order-2781')).toBeTruthy();
  expect(screen.getByTestId('order-2790')).toBeTruthy();
});

test('search filters by order ID (with or without #) and buyer name ignoring diacritics', async () => {
  mountWithOrders(
    [
      order(2781, { buyerId: 'b_ha' }),
      order(2790, { buyerId: 'b_lan', status: 'return_refund' }),
    ],
    [
      { id: 'c1', shopId: 's1', buyerId: 'b_ha', buyerName: 'Khách Hà' },
      { id: 'c2', shopId: 's1', buyerId: 'b_lan', buyerName: 'Chị Lan' },
    ],
  );

  await screen.findByTestId('order-2781');
  const search = screen.getByTestId('orders-search');

  fireEvent.change(search, { target: { value: 'khach ha' } });
  expect(screen.getByTestId('order-2781')).toBeTruthy();
  expect(screen.queryByTestId('order-2790')).toBeNull();

  fireEvent.change(search, { target: { value: '#2790' } });
  expect(screen.getByTestId('order-2790')).toBeTruthy();
  expect(screen.queryByTestId('order-2781')).toBeNull();

  fireEvent.change(search, { target: { value: 'khongtontai' } });
  expect(screen.getByText('Không tìm thấy đơn hàng khớp bộ lọc')).toBeTruthy();
});

test('a period preset filters from local midnight, and Mọi ngày drops the filter', async () => {
  const { list } = mountWithOrders([order(2781)]);
  await screen.findByTestId('order-2781');
  expect(screen.queryByLabelText('Từ ngày')).toBeNull();

  const now = new Date();
  fireEvent.click(screen.getByRole('radio', { name: '7 ngày' }));
  expect(list).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).toISOString() });

  fireEvent.click(screen.getByRole('radio', { name: 'Mọi ngày' }));
  expect(list).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT });
});

test('Chọn ngày shows a date range that filters both ends', async () => {
  const { list } = mountWithOrders([order(2781)]);
  await screen.findByTestId('order-2781');
  fireEvent.click(screen.getByRole('radio', { name: 'Chọn ngày' }));
  fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-12-05' } });
  expect(list).toHaveBeenLastCalledWith({
    limit: ORDERS_PAGE_LIMIT,
    from: new Date(2026, 11, 1).toISOString(),
    to: new Date(2026, 11, 5, 23, 59, 59, 999).toISOString(),
  });
});

test('clicking an order row opens the detail drawer and Mở trên sàn triggers onOpenShop', async () => {
  const onOpenShop = vi.fn();
  const list = vi.fn(async () => [order(2781, { buyerId: 'b_ha', trackingNo: 'GHN999' })]);
  window.shopdesk = {
    orders: { list, forConversation: vi.fn(async () => []), reads: vi.fn(async () => []) },
    inbox: { list: vi.fn(async () => [{ id: 'c1', shopId: 's1', buyerId: 'b_ha', buyerName: 'Khách Hà' }]) },
    onEvent: () => () => {},
  } as unknown as ShopDeskApi;

  render(<OrdersView shops={shops} onOpenConversation={() => {}} onOpenShop={onOpenShop} />);
  const row = await screen.findByTestId('order-2781');
  fireEvent.click(row);

  const drawer = screen.getByTestId('order-drawer');
  expect(drawer.textContent).toContain('Đơn #2781');
  expect(drawer.textContent).toContain('GHN999');

  fireEvent.click(screen.getByTestId('order-open-shop'));
  expect(onOpenShop).toHaveBeenCalledWith('s1');
});
