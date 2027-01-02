// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { OrderStatus } from '../../../connectors/types';
import type { Shop } from '../../../core/domain';
import type { AppEvent } from '../../../core/events';
import type { ListedOrder, OrderFilter, OrdersPage } from '../../../core/orders/orders-store';
import type { ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider } from '../ui/Toast';
import { ORDERS_PAGE_LIMIT, OrdersView, type OrdersStart } from './OrdersView';

afterEach(cleanup);

const shopeeShop = { id: 's1', displayName: 'Shop bếp', color: '#ee4d2d', platform: 'shopee' } as Shop;
const tiktokShop = { id: 's2', displayName: 'Shop bếp', color: '#111111', platform: 'tiktok' } as Shop;
const newest = { by: 'date', dir: 'desc' };

const order = (i: number, over: Partial<ListedOrder> = {}): ListedOrder => ({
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
  conversationId: null,
  flags: [],
  ...over,
});

let emit: (e: AppEvent) => void;

/** `answer` stands in for the store, whose own tests cover searching, counting and sorting. */
function mount(answer: Partial<OrdersPage> | ((f: OrderFilter) => Partial<OrdersPage>), props: { shops?: Shop[]; initialFilter?: OrdersStart; initialShopId?: string; initialOrder?: { shopId: string; orderId: string }; onOpenShop?: (id: string) => void } = {}) {
  const page = vi.fn(async (f: OrderFilter): Promise<OrdersPage> => ({ orders: [], counts: {}, unusual: 0, ...(typeof answer === 'function' ? answer(f) : answer) }));
  const dismissUnusual = vi.fn(async () => true);
  window.shopdesk = {
    stock: { openedAt: vi.fn(async () => null) },
    orders: { page, dismissUnusual, reads: vi.fn(async () => []) },
    store: { goods: vi.fn(async () => []), sale: vi.fn(async () => null) },
    onEvent: (cb: (e: AppEvent) => void) => {
      emit = cb;
      return () => {};
    },
  } as unknown as ShopDeskApi;
  render(
    <ToastProvider>
      <OrdersView shops={props.shops ?? [shopeeShop]} initialFilter={props.initialFilter} initialShopId={props.initialShopId} initialOrder={props.initialOrder} onOpenConversation={() => {}} onOpenShop={props.onOpenShop} />
    </ToastProvider>,
  );
  return { page, dismissUnusual };
}

const chips = () => within(screen.getByRole('group', { name: 'Lọc theo trạng thái' })).getAllByRole('button').map((b) => b.textContent);

test('the six groups always show with their counts, the rest only when there are some', async () => {
  const counts: Partial<Record<OrderStatus, number>> = { to_confirm: 2, shipping: 1234, unpaid: 3 };
  mount({ orders: [order(1)], counts });
  await screen.findByTestId('order-1');
  expect(chips()).toEqual(['Tất cả1.239', 'Chờ xác nhận2', expect.stringMatching(/^Chờ .*0$/), 'Đang giao1.234', 'Giao thành công0', 'Đã hủy0', 'Trả hàng/Hoàn tiền0', expect.stringMatching(/3$/)]);
});

test('a chip asks the store for that group, and pressing it again for every order', async () => {
  const { page } = mount({ orders: [order(1)], counts: { shipping: 1, return_refund: 1 } });
  await screen.findByTestId('order-1');
  fireEvent.click(screen.getByTestId('status-chip-return_refund'));
  expect(screen.getByTestId('status-chip-return_refund').getAttribute('aria-pressed')).toBe('true');
  expect(page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest, statuses: ['return_refund'] });
  fireEvent.click(screen.getByTestId('status-chip-return_refund'));
  expect(page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest });
  await act(async () => {});
});

test('says how many are shown when the list is cut off, and nothing when everything fits', async () => {
  mount({ orders: [order(1), order(2)], counts: { shipping: 2400 } });
  expect(await screen.findByText('Đang hiện 2 trong 2.400 đơn. Tìm hoặc lọc để thấy các đơn khác.')).toBeTruthy();
  cleanup();
  mount({ orders: [order(1), order(2)], counts: { shipping: 2 } });
  await screen.findByTestId('order-2');
  expect(screen.queryByText(/Đang hiện/)).toBeNull();
});

test('typing searches the store once, after a short wait', async () => {
  const { page } = mount((f) => (f.search ? { counts: {} } : { orders: [order(1)], counts: { shipping: 1 } }));
  await screen.findByTestId('order-1');
  const search = screen.getByRole('searchbox');
  for (const value of ['c', 'ch', 'chảo ']) fireEvent.change(search, { target: { value } });
  expect(await screen.findByText('Không tìm thấy đơn hàng khớp bộ lọc')).toBeTruthy();
  expect(page.mock.calls.map(([f]) => f.search)).toEqual([undefined, 'chảo']);
});

test('the platform filter narrows the shops beside it and lets go of a shop on another platform', async () => {
  const { page } = mount({ orders: [order(1)], counts: { shipping: 1 } }, { shops: [shopeeShop, tiktokShop] });
  await screen.findByTestId('order-1');
  const platform = screen.getByRole('combobox', { name: 'Lọc theo sàn' });
  const shop = screen.getByRole('combobox', { name: 'Lọc theo shop' }) as HTMLSelectElement;
  fireEvent.change(shop, { target: { value: 's1' } });
  expect(page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest, shopId: 's1' });
  fireEvent.change(platform, { target: { value: 'tiktok' } });
  expect(page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest, platform: 'tiktok' });
  expect(shop.value).toBe('');
  expect(within(shop).getAllByRole('option')).toHaveLength(2);
  await act(async () => {});
});

test('a column header sorts every order, not just the ones loaded', async () => {
  const { page } = mount({ orders: [order(1)], counts: { shipping: 1 } });
  await screen.findByTestId('order-1');
  fireEvent.click(screen.getByTestId('sort-total'));
  expect(page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: { by: 'total', dir: 'desc' } });
  await act(async () => {});
});

test('a period preset filters from local midnight, and Chọn ngày filters both ends', async () => {
  const { page } = mount({ orders: [order(1)], counts: { shipping: 1 } });
  await screen.findByTestId('order-1');
  const now = new Date();
  fireEvent.click(screen.getByRole('radio', { name: '7 ngày' }));
  expect(page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest, from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).toISOString() });
  fireEvent.click(screen.getByRole('radio', { name: 'Mọi ngày' }));
  expect(page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest });
  fireEvent.click(screen.getByRole('radio', { name: 'Chọn ngày' }));
  fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-12-05' } });
  expect(page).toHaveBeenLastCalledWith({
    limit: ORDERS_PAGE_LIMIT,
    sort: newest,
    from: new Date(2026, 11, 1).toISOString(),
    to: new Date(2026, 11, 5, 23, 59, 59, 999).toISOString(),
  });
  await act(async () => {});
});

test('opened on the unusual orders: each says why, can be dismissed, and brought back from the toast', async () => {
  const flagged = order(7, { flags: [{ reason: 'low_price', detail: 'Chảo bán 90.000đ' }] });
  const { page, dismissUnusual } = mount({ orders: [flagged], counts: { shipping: 40 }, unusual: 1 }, { initialFilter: 'unusual' });
  expect((await screen.findByTestId('flag-7-low_price')).textContent).toContain('Chảo bán 90.000đ');
  expect(page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest, unusual: true });
  expect(screen.getByTestId('status-chip-unusual').getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByText(/Đang hiện/)).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /^Bỏ qua cảnh báo/ }));
  expect(dismissUnusual).toHaveBeenLastCalledWith('s1', '7', 'low_price', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Hoàn tác' }));
  expect(dismissUnusual).toHaveBeenLastCalledWith('s1', '7', 'low_price', false);
});

test('new warnings refresh the page', async () => {
  const { page } = mount({ orders: [order(1)], counts: { shipping: 1 } });
  await screen.findByTestId('order-1');
  expect(screen.queryByTestId('status-chip-unusual')).toBeNull();
  page.mockResolvedValue({ orders: [order(1)], counts: { shipping: 1 }, unusual: 4 });
  act(() => emit({ type: 'orders.unusual_changed' }));
  await waitFor(() => expect(screen.getByTestId('status-chip-unusual').textContent).toBe('Đơn bất thường4'));
});

test('an order opens in the drawer with its warnings; Mở trên sàn opens the shop', async () => {
  const onOpenShop = vi.fn();
  mount({ orders: [order(2781, { buyerId: '', trackingNo: 'GHN999', flags: [{ reason: 'late_to_ship', detail: 'Khách đặt đã 4 ngày' }] })], counts: { shipping: 1 }, unusual: 1 }, { onOpenShop });
  fireEvent.click(await screen.findByTestId('order-2781'));
  const drawer = screen.getByTestId('order-drawer');
  expect(drawer.textContent).toContain('Đơn #2781');
  expect(drawer.textContent).toContain('GHN999');
  expect(drawer.textContent).toContain('Chưa rõ người mua');
  expect(within(drawer).getByTestId('order-flags').textContent).toContain('Khách đặt đã 4 ngày');
  fireEvent.click(screen.getByTestId('order-open-shop'));
  expect(onOpenShop).toHaveBeenCalledWith('s1');
});

const store = { id: 'st', displayName: 'Tại cửa hàng', color: '#0b6a74', platform: 'store' } as Shop;

test('opened from the store it lists the store, whose orders open as sales that can be corrected', async () => {
  const { page } = mount({ orders: [order(1, { shopId: 'st', platformOrderId: 'CH0001', buyerId: '', status: 'completed' })] }, { shops: [shopeeShop, store], initialShopId: 'st' });
  const row = await screen.findByTestId('order-CH0001');
  expect(page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest, shopId: 'st' });
  expect(row.textContent).toContain('Khách lẻ');
  fireEvent.click(row);
  expect(await screen.findByTestId('sale-drawer')).toBeTruthy();
  expect(window.shopdesk.store.sale).toHaveBeenCalledWith('CH0001');
});

test('a sale over the counter can be written down from here, with ⌘N too', async () => {
  mount({ orders: [] });
  fireEvent.click(screen.getByTestId('store-sale-open'));
  expect(await screen.findByTestId('sale-dialog')).toBeTruthy();
  fireEvent.click(within(screen.getByTestId('sale-dialog')).getByRole('button', { name: 'Đóng' }));
  await waitFor(() => expect(screen.queryByTestId('sale-dialog')).toBeNull());
  fireEvent.keyDown(document.body, { key: 'n', metaKey: true });
  expect(await screen.findByTestId('sale-dialog')).toBeTruthy();
});

test('opened from a notification it has that order open', async () => {
  const { page } = mount({ orders: [order(7)] }, { initialOrder: { shopId: 's1', orderId: '7' } });
  expect(await screen.findByRole('dialog')).toBeTruthy();
  expect(page).toHaveBeenCalledWith(expect.objectContaining({ shopId: 's1', search: '7' }));
});
