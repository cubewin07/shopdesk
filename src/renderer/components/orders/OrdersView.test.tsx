// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { OrderStatus } from '../../../connectors/types';
import type { Shop } from '../../../core/domain';
import type { AppEvent } from '../../../core/events';
import type { ListedOrder, OrderFilter, OrdersPage } from '../../../core/orders/orders-store';
import type { OrderWorkApi } from '../../../shared/order-work';
import type { ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider } from '../ui/Toast';
import { keepFilters, NO_FILTERS } from './filters';
import { ORDERS_PAGE_LIMIT, OrdersView, type OrdersStart } from './OrdersView';

afterEach(() => {
  cleanup();
  keepFilters(NO_FILTERS);
});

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
const picks = vi.fn<OrderWorkApi['picks']>();
const prepared = vi.fn(async (refs: unknown[], _on: boolean) => refs.length);
const print = vi.fn(async () => {});
const orderWork = { picks, prepared, print, story: async () => null };

/** `answer` stands in for the store, whose own tests cover searching, counting and sorting. */
function mount(answer: Partial<OrdersPage> | ((f: OrderFilter) => Partial<OrdersPage>), props: { shops?: Shop[]; initialFilter?: OrdersStart; initialShopId?: string; onOpenShop?: (id: string) => void } = {}) {
  const page = vi.fn(async (f: OrderFilter): Promise<OrdersPage> => ({ orders: [], counts: {}, money: {}, unpriced: {}, prepared: {}, unusual: 0, ...(typeof answer === 'function' ? answer(f) : answer) }));
  const dismissUnusual = vi.fn(async () => true);
  window.shopdesk = {
    stock: { openedAt: vi.fn(async () => null) },
    orders: { page, dismissUnusual, reads: vi.fn(async () => []) },
    store: { goods: vi.fn(async () => []), sale: vi.fn(async () => null) },
    orderWork,
    onEvent: (cb: (e: AppEvent) => void) => {
      emit = cb;
      return () => {};
    },
  } as unknown as ShopDeskApi;
  render(
    <ToastProvider>
      <OrdersView shops={props.shops ?? [shopeeShop]} initialFilter={props.initialFilter} initialShopId={props.initialShopId} onOpenConversation={() => {}} onOpenShop={props.onOpenShop} />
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
  page.mockResolvedValue({ orders: [order(1)], counts: { shipping: 1 }, money: {}, unpriced: {}, prepared: {}, unusual: 4 });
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

test('chips of open orders say what they are worth, and how many orders that leaves out', async () => {
  mount({ orders: [order(1)], counts: { to_ship: 3, shipping: 2, completed: 5 }, money: { to_ship: 1_250_000, shipping: 90_000, completed: 9_000_000 }, unpriced: { to_ship: 1 } });
  await screen.findByTestId('order-1');
  expect(screen.getByTestId('status-money-to_ship').textContent).toBe('1,3 tr');
  expect(screen.getByTestId('status-chip-to_ship').title).toMatch(/^Tổng 1\.250\.000\s₫, chưa gồm 1 đơn chưa rõ tiền$/);
  expect(screen.getByTestId('status-chip-shipping').title).toMatch(/^Tổng 90\.000\s₫$/);
  expect(screen.queryByTestId('status-money-done')).toBeNull();
});

test('the filters are as they were left, until they are cleared; a link opens what it names', async () => {
  const shops = [shopeeShop, tiktokShop];
  mount({ orders: [order(1)], counts: { shipping: 1 } }, { shops });
  await screen.findByTestId('order-1');
  expect(screen.queryByTestId('orders-clear')).toBeNull();
  fireEvent.change(screen.getByRole('combobox', { name: 'Lọc theo shop' }), { target: { value: 's2' } });
  fireEvent.click(screen.getByTestId('status-chip-shipping'));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'chảo' } });
  cleanup();

  const linked = mount({ orders: [order(1)], counts: { shipping: 1 } }, { shops, initialFilter: 'return_refund' });
  await screen.findByTestId('order-1');
  expect(linked.page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest, statuses: ['return_refund'] });
  cleanup();

  const again = mount({ orders: [order(1)], counts: { shipping: 1 } }, { shops });
  await screen.findByTestId('order-1');
  expect(again.page.mock.calls[0]).toEqual([{ limit: ORDERS_PAGE_LIMIT, sort: newest, shopId: 's2', search: 'chảo', statuses: ['shipping'] }]);
  fireEvent.click(screen.getByTestId('orders-clear'));
  expect(again.page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest });
  cleanup();

  keepFilters({ ...NO_FILTERS, shopId: 'removed' });
  const gone = mount({ orders: [order(1)], counts: { shipping: 1 } }, { shops });
  await screen.findByTestId('order-1');
  expect(gone.page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest });
});

describe('gathering orders', () => {
  const toShip = [order(1, { status: 'to_ship' }), order(2, { status: 'to_ship', shopId: 's2' }), order(3, { status: 'to_ship', preparedAt: '2027-01-02T03:00:00.000Z' })];
  const open = async () => {
    const m = mount((f) => ({ orders: toShip.filter((o) => f.prepared === undefined || f.prepared === (o.preparedAt !== undefined)), counts: { to_ship: 3, shipping: 1 }, prepared: { to_ship: 1 } }), { shops: [shopeeShop, tiktokShop], initialFilter: 'to_ship' });
    await screen.findByTestId('order-1');
    return m;
  };
  const tick = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }));
  const refs = (...ids: [string, string][]) => ids.map(([shopId, platformOrderId]) => ({ shopId, platformOrderId }));
  beforeEach(() => void vi.clearAllMocks());

  test('only orders that still have to be gathered have tick boxes, and ticking opens none of them', async () => {
    await open();
    tick('Chọn đơn 1');
    expect(screen.getByRole('status').textContent).toBe('Đã chọn 1 đơn');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((screen.getByRole('checkbox', { name: 'Chọn mọi đơn đang hiện' }) as HTMLInputElement).indeterminate).toBe(true);
    expect(screen.getByTestId('order-3').textContent).toContain('Đã soạn');
    fireEvent.click(screen.getByTestId('status-chip-shipping'));
    await waitFor(() => expect(screen.queryByRole('checkbox')).toBeNull());
    fireEvent.click(screen.getByTestId('status-chip-to_ship'));
    expect(screen.queryByText(/^Đã chọn/)).toBeNull();
    await act(async () => {});
  });

  test('marking can be undone, and the filter asks the store', async () => {
    const { page } = await open();
    fireEvent.click(screen.getByRole('radio', { name: 'Chưa soạn 2' }));
    expect(page).toHaveBeenLastCalledWith({ limit: ORDERS_PAGE_LIMIT, sort: newest, statuses: ['to_ship'], prepared: false });
    await waitFor(() => expect(screen.queryByTestId('order-3')).toBeNull());
    tick('Chọn mọi đơn đang hiện');
    fireEvent.click(screen.getByRole('button', { name: 'Đánh dấu đã soạn' }));
    expect(prepared).toHaveBeenLastCalledWith(refs(['s1', '1'], ['s2', '2']), true);
    fireEvent.click(await screen.findByRole('button', { name: 'Hoàn tác' }));
    expect(prepared).toHaveBeenLastCalledWith(refs(['s1', '1'], ['s2', '2']), false);
    fireEvent.click(screen.getByRole('radio', { name: 'Đã soạn 1' }));
    await waitFor(() => expect(screen.queryByTestId('order-1')).toBeNull());
    tick('Chọn đơn 3');
    expect(screen.getByRole('button', { name: 'Bỏ dấu đã soạn' })).toBeTruthy();
    const calls = page.mock.calls.length;
    act(() => emit({ type: 'orders.prepared_changed' }));
    expect(page.mock.calls.length).toBe(calls + 1);
    await act(async () => {});
  });

  test('undoing leaves the orders that were prepared before as they were', async () => {
    await open();
    tick('Chọn mọi đơn đang hiện');
    fireEvent.click(screen.getByRole('button', { name: 'Đánh dấu đã soạn' }));
    expect(prepared).toHaveBeenLastCalledWith(refs(['s1', '1'], ['s2', '2']), true);
    expect(await screen.findByText('Đã đánh dấu 2 đơn là đã soạn')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }));
    expect(prepared).toHaveBeenLastCalledWith(refs(['s1', '1'], ['s2', '2']), false);
    await act(async () => {});
  });

  test('the list says what is short, not linked and left out, prints, and marks only what is on it', async () => {
    picks.mockResolvedValue({
      lines: [
        { goodsId: 'g', name: 'Chảo 26', variant: '', sku: 'CH26', quantity: 4, onHand: 1, orders: [{ shopId: 's1', platformOrderId: '1', quantity: 4 }] },
        { goodsId: null, name: 'Quà', variant: 'đỏ', sku: null, quantity: 1, onHand: null, orders: [{ shopId: 's1', platformOrderId: '1', quantity: 1 }] },
      ],
      orders: refs(['s1', '1']),
      left: refs(['s2', '2']),
      unnamed: [{ shopId: 's1', platformOrderId: '1', quantity: 2 }],
    });
    await open();
    tick('Chọn đơn 1');
    tick('Chọn đơn 2');
    fireEvent.click(screen.getByTestId('orders-pick'));
    const dialog = await screen.findByTestId('pick-dialog');
    const lines = (await within(dialog).findAllByTestId('pick-line')).map((l) => l.textContent);
    expect(picks).toHaveBeenCalledWith(refs(['s1', '1'], ['s2', '2']));
    expect(lines[0]).toContain('Trên kệ chỉ còn 1');
    expect(lines[1]).toContain('đỏ · Chưa liên kết với kho');
    expect(dialog.textContent).toContain('5 món cho 1 đơn');
    expect(dialog.textContent).toContain('không còn: #2');
    expect(dialog.textContent).toContain('#1 (2 món)');
    fireEvent.click(within(dialog).getByTestId('pick-print'));
    await waitFor(() => expect(print).toHaveBeenCalledWith(refs(['s1', '1'], ['s2', '2'])));
    const mark = within(dialog).getByRole('button', { name: 'Đánh dấu đã soạn' }) as HTMLButtonElement;
    await waitFor(() => expect(mark.disabled).toBe(false));
    fireEvent.click(mark);
    await waitFor(() => expect(screen.queryByTestId('pick-dialog')).toBeNull());
    expect(prepared).toHaveBeenLastCalledWith(refs(['s1', '1']), true);
  });
});
