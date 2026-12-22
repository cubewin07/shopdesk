// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { AppEvent } from '../../../core/events';
import type { OverviewPeriod, OverviewReport, OverviewShop } from '../../../core/stats/overview';
import type { ShopDeskApi } from '../../../shared/ipc';
import { OverviewView } from './OverviewView';
import { emptyReport } from './test-helpers';

afterEach(cleanup);

const shop = (id: string, displayName: string, over: Partial<Shop> = {}): Shop => ({
  id, displayName, platform: 'fake', partition: `persist:${id}`, proxy: null, mode: 'auto', dryRun: false, status: 'active', platformShopId: null, color: '#000',
  createdAt: '2026-12-05T00:00:00.000Z', source: 'native', sapoPageId: null, shopManagerId: null, ...over,
});
const row = (shopId: string, over: Partial<OverviewShop> = {}): OverviewShop => ({ shopId, source: 'orders', revenue: 0, orders: 0, lost: 0, toShip: 0, visitors: null, needsReply: 0, completeFrom: null, activity: [], ...over });

function setup(report: Partial<OverviewReport>, shops: Shop[] = [shop('a', 'Bếp Xinh')]) {
  let emit: (e: AppEvent) => void = () => {};
  const get = vi.fn(async (p: OverviewPeriod) => emptyReport(p, report));
  window.shopdesk = { overview: { get }, onEvent: (fn: typeof emit) => ((emit = fn), () => {}) } as unknown as ShopDeskApi;
  const on = { onOpenTab: vi.fn(), onOpenOrders: vi.fn(), onOpenShop: vi.fn() };
  render(<OverviewView shops={shops} {...on} />);
  return { ...on, get, emit: (e: AppEvent) => act(() => emit(e)) };
}
const text = (id: string) => screen.getByTestId(id).textContent;
const totals = { revenue: 18_420_000, orders: 42, averageOrder: 438_571, units: 61, cancelled: 3, returned: 1 };

test('revenue against the same hours yesterday', async () => {
  setup({ shops: [row('a')], totals, previous: { ...totals, revenue: 16_000_000 } });
  await screen.findByTestId('overview-revenue');
  expect(text('overview-revenue')).toBe('18.420.000 ₫');
  expect(text('overview-change')).toBe('Tăng 15% so với cùng giờ hôm qua');
});

test('without the earlier orders it says so instead of comparing', async () => {
  setup({ shops: [row('a')], totals, previous: null });
  expect(await screen.findByText('Chưa đủ đơn cũ để so sánh')).toBeTruthy();
});

test('says which shops the revenue leaves out, and never shows them as 0', async () => {
  setup(
    { totals, shops: [row('k', { source: 'counts', revenue: null, orders: 4, lost: null, toShip: 3, visitors: 57 }), row('l', { source: 'none', revenue: null, orders: null, lost: null, toShip: null }), row('a', { revenue: 18_420_000 })] },
    [shop('k', 'Kimcook', { platform: 'shopee' }), shop('l', 'Bếp Laz', { platform: 'lazada' }), shop('a', 'Bếp Xinh')],
  );
  await screen.findByTestId('overview-coverage');
  expect(text('overview-coverage')).toContain('Gồm 1 trong 3 shop. Chưa có doanh thu của Kimcook và Bếp Laz.');
  expect(text('overview-shop-Kimcook')).toContain('Chưa đọc được doanh thu, 57 khách ghé');
  const laz = screen.getByTestId('overview-shop-Bếp Laz');
  expect(laz.textContent).toContain('Chỉ xem web');
  expect(laz.textContent).not.toMatch(/\b0\b/);
  // best sales first, shops without revenue last
  expect(within(screen.getByTestId('overview-shops')).getAllByRole('rowheader').map((h) => h.querySelector('.font-semibold')!.textContent)).toEqual(['Bếp Xinh', 'Kimcook', 'Bếp Laz']);
});

test('with no readable shop the headline is not 0 ₫', async () => {
  setup({ shops: [row('a', { source: 'none', revenue: null })] });
  await screen.findByTestId('overview-revenue');
  expect(text('overview-revenue')).toBe('Chưa có số liệu');
});

test('each waiting item opens the page where it is done', async () => {
  const s = setup({ todo: { needsReply: 5, waitingOwner: 2, toShip: 18, toShipOnPlatform: 3, cancelRequested: 1 } });
  fireEvent.click(await screen.findByTestId('todo-needsReply'));
  fireEvent.click(screen.getByTestId('todo-waitingOwner'));
  fireEvent.click(screen.getByTestId('todo-toShip'));
  fireEvent.click(screen.getByTestId('todo-cancelRequested'));
  expect(s.onOpenTab.mock.calls).toEqual([['inbox'], ['approvals']]);
  expect(s.onOpenOrders.mock.calls).toEqual([['to_ship'], ['cancel_requested']]);
  expect(text('todo-toShip')).toContain('3 đơn xem trên trang shop');
});

test('changing the period loads it; a burst of events refreshes once', async () => {
  const s = setup({});
  await screen.findByTestId('todo-toShip');
  fireEvent.click(screen.getByRole('radio', { name: '30 ngày' }));
  await waitFor(() => expect(s.get).toHaveBeenLastCalledWith('30d'));
  const before = s.get.mock.calls.length;
  for (let i = 0; i < 20; i++) s.emit({ type: 'orders.synced', shopId: 'a' });
  await act(async () => new Promise((r) => setTimeout(r, 500)));
  expect(s.get.mock.calls.length).toBe(before + 1);
});

test('the chart is read with the arrow keys, and has a table for screen readers', async () => {
  const at = (h: number) => new Date(Date.parse('2026-12-21T17:00:00.000Z') + h * 3_600_000).toISOString();
  setup({ shops: [row('a')], series: { unit: 'hour', points: [0, 1, 2].map((h) => ({ at: at(h), revenue: h === 2 ? null : h * 250_000, orders: h === 2 ? null : h, previousRevenue: 100_000 })) } });
  const chart = await screen.findByTestId('revenue-chart');
  fireEvent.keyDown(chart, { key: 'ArrowRight' });
  fireEvent.keyDown(chart, { key: 'ArrowRight' });
  expect(text('chart-tooltip')).toBe('1h–2h250.000 ₫ (1 đơn)Hôm qua: 100.000 ₫');
  expect(within(screen.getByRole('table', { name: 'Doanh thu theo giờ' })).getAllByRole('row')).toHaveLength(3); // header and two hours; the third is still to come
});

test('low stock names the product, the variant and what is left', async () => {
  setup({ stock: { low: [{ shopId: 'a', product: 'CHẢO VÂN ĐÁ', variant: '28cm', stock: 0 }, { shopId: 'a', product: 'NỒI INOX', variant: '', stock: 4 }], lowTotal: 9, variants: 40, outOfStock: 12 } });
  const rows = await screen.findAllByTestId('low-stock');
  expect(rows.map((r) => r.textContent)).toEqual(['TNCHẢO VÂN ĐÁ (28cm)Bếp XinhHết hàng', 'TNNỒI INOXBếp XinhCòn 4']);
  expect(screen.getByText('Còn 7 phân loại khác cũng sắp hết. Toàn bộ kho có 12 phân loại hết hàng.')).toBeTruthy();
});

test('when the figures cannot be read it says so, instead of an empty page', async () => {
  window.shopdesk = { overview: { get: vi.fn(async () => Promise.reject(new Error('no handler'))) }, onEvent: () => () => {} } as unknown as ShopDeskApi;
  render(<OverviewView shops={[shop('a', 'Bếp Xinh')]} onOpenTab={vi.fn()} onOpenOrders={vi.fn()} onOpenShop={vi.fn()} />);
  expect((await screen.findByRole('alert')).textContent).toContain('Không đọc được số liệu mới');
});
