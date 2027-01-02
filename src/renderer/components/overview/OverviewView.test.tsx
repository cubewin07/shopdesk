// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { AppEvent } from '../../../core/events';
import type { OverviewFigures, OverviewQuery, OverviewReport, OverviewShop } from '../../../core/stats/overview';
import type { ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider } from '../ui/Toast';
import { OverviewView } from './OverviewView';
import { emptyReport, finance, point } from './test-helpers';

afterEach(cleanup);

const shop = (id: string, displayName: string, over: Partial<Shop> = {}): Shop => ({
  id, displayName, platform: 'fake', partition: `persist:${id}`, proxy: null, mode: 'auto', dryRun: false, status: 'active', platformShopId: null, color: '#000',
  createdAt: '2026-12-05T00:00:00.000Z', source: 'native', sapoPageId: null, shopManagerId: null, ...over,
});
const row = (shopId: string, over: Partial<OverviewShop> = {}): OverviewShop => ({ shopId, source: 'orders', revenue: 0, previousRevenue: null, orders: 0, lost: 0, toShip: 0, visitors: null, needsReply: 0, completeFrom: null, readUntil: null, staleSince: null, activity: [], ...over });

function setup(report: Partial<OverviewReport>, shops: Shop[] = [shop('a', 'Bếp Xinh')]) {
  let emit: (e: AppEvent) => void = () => {};
  const get = vi.fn(async (q: OverviewQuery) => emptyReport(q, report));
  window.shopdesk = { overview: { get }, onEvent: (fn: typeof emit) => ((emit = fn), () => {}) } as unknown as ShopDeskApi;
  const on = { onOpenTab: vi.fn(), onOpenOrders: vi.fn(), onOpenShop: vi.fn(), onOpenMoney: vi.fn(), onOpenStock: vi.fn(), onOpenCare: vi.fn(), onOpenTracking: vi.fn(), onOpenConversation: vi.fn(), onOpenSettings: vi.fn() };
  const { rerender } = render(<OverviewView shops={shops} {...on} />, { wrapper: ToastProvider });
  return { ...on, get, rerender: (now: Shop[]) => rerender(<OverviewView shops={now} {...on} />), emit: (e: AppEvent) => act(() => emit(e)) };
}
const text = (id: string) => screen.getByTestId(id).textContent;
const totals = { revenue: 18_420_000, orders: 42, averageOrder: 438_571, units: 61, cancelled: 3, returned: 1 };

test('revenue first, against the same hours yesterday, then the figures behind it', async () => {
  setup({ shops: [row('a')], totals, previous: { ...totals, revenue: 16_000_000, orders: 40, averageOrder: 450_000 } });
  await screen.findByTestId('overview-revenue');
  expect(text('overview-revenue')).toBe('18.420.000 ₫');
  expect(text('overview-change')).toBe('Tăng 15% so với cùng giờ hôm qua (16.000.000 ₫).');
  expect(text('figure-orders')).toBe('Đơn hàng42Tăng 5%');
  expect(text('figure-units')).toBe('Sản phẩm bán ra61'); // no change: nothing to say
  expect(text('figure-average')).toBe('Trung bình một đơn438.571 ₫Giảm 3%');
  // of the 46 orders placed
  expect(text('figure-cancelled')).toBe('Đơn hủy36,5% số đơn đặt');
  expect(text('figure-returned')).toBe('Đơn trả hàng12,2% số đơn đặt');
});

test('a day with only cancelled orders still says so', async () => {
  setup({ shops: [row('a')], totals: { revenue: 0, orders: 0, averageOrder: null, units: 0, cancelled: 2, returned: 0 } });
  await screen.findByTestId('overview-revenue');
  expect(text('overview-revenue')).toBe('Chưa có đơn hôm nay');
  expect(text('figure-cancelled')).toBe('Đơn hủy2100% số đơn đặt');
  expect(text('figure-average')).toBe('Trung bình một đơn–');
});

test('without the earlier orders nothing is compared', async () => {
  setup({ shops: [row('a')], totals, previous: null });
  await screen.findByTestId('overview-revenue');
  expect(screen.queryByTestId('overview-change')).toBeNull();
});

test('says which shops the revenue leaves out, and never shows them as 0', async () => {
  setup(
    { totals, shops: [row('k', { source: 'counts', revenue: null, orders: 4, lost: null, toShip: 3, visitors: 57 }), row('l', { source: 'none', revenue: null, orders: null, lost: null, toShip: null }), row('a', { revenue: 18_420_000 })] },
    [shop('k', 'Kimcook', { platform: 'shopee' }), shop('l', 'Bếp Laz', { platform: 'lazada' }), shop('a', 'Bếp Xinh')],
  );
  await screen.findByTestId('overview-coverage');
  expect(text('overview-coverage')).toContain('Chưa đọc được doanh thu của Kimcook và Bếp Laz.');
  expect(text('overview-shop-Kimcook')).toContain('57 khách ghé');
  expect(text('overview-shop-Kimcook')).toContain('Chưa đọc được');
  const laz = screen.getByTestId('overview-shop-Bếp Laz');
  expect(laz.textContent).toContain('Chỉ xem web');
  expect(laz.textContent).not.toMatch(/\d/);
  // read in the same order as So các sàn below it: the shop, its sales, then the rest
  expect(within(screen.getByTestId('overview-shops')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Shop', 'Doanh thu', 'Đơn', 'Chờ lấy hàng', 'Khách chờ']);
  // best sales first, shops without revenue last
  expect(within(screen.getByTestId('overview-shops')).getAllByRole('rowheader').map((h) => h.querySelector('.truncate')?.textContent)).toEqual(['Bếp Xinh', 'Kimcook', 'Bếp Laz']);
});

test("with only one shop's counts the headline names that shop", async () => {
  setup({ shops: [row('k', { source: 'counts', revenue: null, visitors: 4 }), row('l', { source: 'none', revenue: null, orders: null, toShip: null })] }, [
    shop('k', 'Kimcook', { platform: 'shopee' }),
    shop('l', 'Bếp Laz', { platform: 'lazada' }),
  ]);
  await screen.findByTestId('overview-revenue');
  expect(text('overview-revenue')).toBe('Kimcook chưa có đơn hôm nay');
  expect(screen.getByText(/4 khách ghé hôm nay/)).toBeTruthy();
  expect(text('overview-coverage')).toContain('Chưa đọc được doanh thu của shop nào');
  expect(screen.queryByTestId('sales-chart')).toBeNull();
});

test('with nothing readable the headline is not 0 ₫', async () => {
  setup({ shops: [row('a', { source: 'none', revenue: null, orders: null })] });
  await screen.findByTestId('overview-revenue');
  expect(text('overview-revenue')).toBe('Chưa có số liệu');
});

test('only what is waiting is listed, and each opens the page where it is done', async () => {
  const s = setup({ todo: { ...emptyReport().todo, needsReply: 5, waitingOwner: 2, toConfirm: 4, toShip: 18, toShipOnPlatform: 3 } });
  fireEvent.click(await screen.findByTestId('todo-needsReply'));
  fireEvent.click(screen.getByTestId('todo-waitingOwner'));
  fireEvent.click(screen.getByTestId('todo-toConfirm'));
  fireEvent.click(screen.getByTestId('todo-toShip'));
  expect(screen.queryByTestId('todo-cancelRequested')).toBeNull();
  expect(s.onOpenTab.mock.calls).toEqual([['inbox'], ['approvals']]);
  expect(s.onOpenOrders.mock.calls).toEqual([['to_confirm'], ['to_ship']]);
  expect(text('todo-toShip')).toContain('3 đơn xem trên trang shop');
});

test('what is urgent is a row each, the rest a compact list, and neither is there empty', async () => {
  setup({ todo: { ...emptyReport().todo, waitingOwner: 2, needsReply: 5, toShip: 18 } });
  const ids = (list: HTMLElement) => within(list).getAllByTestId(/^todo-/).map((b) => b.getAttribute('data-testid'));
  expect(ids(await screen.findByTestId('urgent-list'))).toEqual(['todo-waitingOwner']);
  expect(ids(screen.getByTestId('rest-list'))).toEqual(['todo-needsReply', 'todo-toShip']);
  cleanup();
  setup({ todo: { ...emptyReport().todo, toShip: 18 } });
  expect(ids(await screen.findByTestId('rest-list'))).toEqual(['todo-toShip']);
  expect(screen.queryByTestId('urgent-list')).toBeNull();
});

test('only the period has a solid choice; the other switches are quiet', async () => {
  const figures = { totals, previous: null, completeFrom: null, readUntil: null, finance: null, replies: null, ratings: null };
  const at = (d: number) => new Date(Date.parse('2026-12-21T17:00:00.000Z') + d * 86_400_000).toISOString();
  setup(
    {
      shops: [row('a', { revenue: 1 }), row('b', { revenue: 1 })],
      totals,
      series: { unit: 'day', buckets: ['day', 'week'], points: [0, 1].map((d) => point(at(d), at(d + 1), 1000, 1)) },
      compare: { platforms: [{ platform: 'shopee', shopIds: ['a'], unread: [], ...figures }, { platform: 'lazada', shopIds: ['b'], unread: [], ...figures }], shops: [{ shopId: 'a', ...figures }, { shopId: 'b', ...figures }] },
    },
    [shop('a', 'Bếp Xinh', { platform: 'shopee' }), shop('b', 'Kho Nồi', { platform: 'lazada' })],
  );
  await screen.findByTestId('overview-revenue');
  const groups = screen.getAllByRole('radiogroup');
  expect(groups.map((g) => g.getAttribute('data-testid'))).toEqual(['overview-period', 'board-bucket', 'compare-by', 'product-rank']);
  const solid = groups.filter((g) => within(g).getByRole('radio', { checked: true }).classList.contains('bg-cobalt'));
  expect(solid.map((g) => g.getAttribute('data-testid'))).toEqual(['overview-period']);
});

test('orders to ship that ShopDesk can only count open the shop they are in, not an empty list', async () => {
  const counts = (id: string, toShip: number) => row(id, { source: 'counts', revenue: null, toShip });
  const s = setup({ shops: [counts('k', 1), counts('m', 2)], todo: { ...emptyReport().todo, toShip: 3, toShipOnPlatform: 3, toShipAt: 'm' } }, [shop('k', 'Kimcook', { platform: 'shopee' }), shop('m', 'Bếp Xinh', { platform: 'shopee' })]);
  fireEvent.click(await screen.findByTestId('todo-toShip'));
  expect(s.onOpenShop.mock.calls).toEqual([['m']]);
  expect(s.onOpenOrders).not.toHaveBeenCalled();
});

test('orders under way are said quietly, and open only what Đơn hàng can list', async () => {
  const s = setup({ todo: { ...emptyReport().todo, shipping: 40, shippingOnPlatform: 2, unpaid: 3, unpaidOnPlatform: 3 } });
  expect((await screen.findByTestId('underway-shipping')).textContent).toBe('40 đơn đang giao (2 đơn xem trên trang shop)');
  expect(text('underway-unpaid')).toBe('3 đơn chờ thanh toán (xem trên trang shop)');
  expect(within(screen.getByTestId('underway-unpaid')).queryByRole('button')).toBeNull();
  fireEvent.click(within(screen.getByTestId('underway-shipping')).getByRole('button'));
  expect(s.onOpenOrders.mock.calls).toEqual([['shipping']]);
});

test('nothing waiting is said in words', async () => {
  setup({});
  expect((await screen.findByTestId('todo-none')).textContent).toBe('Không còn việc gì chờ bạn.');
});

test('changing the period loads it; a burst of events refreshes once', async () => {
  const s = setup({});
  await screen.findByTestId('todo-none');
  fireEvent.click(screen.getByRole('radio', { name: '30 ngày' }));
  await waitFor(() => expect(s.get).toHaveBeenLastCalledWith({ period: { kind: '30d' } }));
  const before = s.get.mock.calls.length;
  for (let i = 0; i < 20; i++) s.emit({ type: 'orders.synced', shopId: 'a' });
  await act(async () => new Promise((r) => setTimeout(r, 500)));
  expect(s.get.mock.calls.length).toBe(before + 1);
});

test('sales over time and orders per shop, each read with the arrow keys', async () => {
  const at = (h: number) => new Date(Date.parse('2026-12-21T17:00:00.000Z') + h * 3_600_000).toISOString();
  const activity = [{ orders: 0, messages: 0 }, { orders: 8, messages: 4 }, { orders: null, messages: null }];
  setup({
    generatedAt: at(1.5),
    shops: [row('a', { revenue: 250_000, orders: 8, activity })],
    totals: { ...totals, revenue: 250_000 },
    series: { unit: 'hour', buckets: ['hour'], points: [0, 1, 2].map((h) => point(at(h), at(h + 1), h === 2 ? null : h * 250_000, h === 2 ? null : h * 8, 100_000)) },
  });
  const chart = await screen.findByTestId('sales-chart');
  expect(text('sales-readout')).toBe('Bán tốt nhất từ 1h đến 2h: 250.000 ₫');
  // Only the best column carries its figure, and the hour before is drawn on the same scale.
  expect(screen.getAllByTestId('column-peak').map((p) => p.textContent)).toEqual(['250k']);
  const before = screen.getByTestId('column-before');
  const plot = Number(before.closest('svg')!.getAttribute('viewBox')!.split(' ')[3]);
  const beforeHeight = plot - Number(/^M0\.1 ([\d.]+)h/.exec(before.getAttribute('d')!)![1]);
  expect(parseFloat(screen.getByTestId('column').style.height) / beforeHeight).toBeCloseTo(2.5);
  fireEvent.keyDown(chart, { key: 'ArrowRight' });
  fireEvent.keyDown(chart, { key: 'ArrowRight' });
  expect(text('sales-readout')).toBe('1h đến 2h: 250.000 ₫, 8 đơn. Hôm qua: 100.000 ₫');
  // The same beside the column, which is in the first half, so on its right.
  expect(text('sales-tip')).toBe('1h đến 2hHôm nay250.000 ₫Hôm qua100.000 ₫Đơn8');

  // Messages have no columns of their own: they are said with the orders.
  const board = screen.getByTestId('day-board');
  expect(screen.getAllByTestId('bar-orders')).toHaveLength(1);
  expect(screen.getByRole('img', { name: 'Bếp Xinh: 8 đơn, 4 tin khách nhắn' })).toBeTruthy();
  fireEvent.keyDown(board, { key: 'ArrowRight' });
  fireEvent.keyDown(board, { key: 'ArrowRight' });
  expect(text('board-readout')).toBe('Bếp Xinh, 1h đến 2h: 8 đơn, 4 tin khách nhắn');
  expect(text('board-tip')).toBe('1h đến 2h8 đơn4 tin khách nhắn');
  fireEvent.keyDown(board, { key: 'ArrowRight' });
  expect(text('board-readout')).toBe('Bếp Xinh, 2h đến 3h: chưa tới');
});

test('once the period is scrolled out of sight a bar says what is being read, and leads back to it', async () => {
  let scrolled: (away: boolean) => void = () => {};
  const back = vi.fn();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(on: (e: { isIntersecting: boolean }[]) => void) {
      scrolled = (away) => act(() => on([{ isIntersecting: !away }]));
    }
    observe() {}
    disconnect() {}
  });
  Element.prototype.scrollIntoView = back;
  setup({ shops: [row('a'), row('b')], totals, previous: { ...totals, revenue: 16_000_000 } }, [shop('a', 'Bếp Xinh', { platform: 'shopee' }), shop('b', 'Kimcook', { platform: 'lazada' })]);
  await screen.findByTestId('overview-revenue');
  expect(screen.queryByTestId('where-bar')).toBeNull();
  scrolled(true);
  expect(text('where-bar')).toContain('Hôm nay, Tất cả sàn18.420.000 ₫Tăng 15%');
  fireEvent.click(screen.getByTestId('scope-lazada'));
  expect(text('where-bar')).toContain('Hôm nay, Lazada');
  fireEvent.click(within(screen.getByTestId('where-bar')).getByRole('button'));
  expect(back).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Hôm nay' }));
  scrolled(false);
  expect(screen.queryByTestId('where-bar')).toBeNull();
  vi.unstubAllGlobals();
});

test('a figure is chosen in the band, and the chart draws it', async () => {
  const at = (d: number) => new Date(Date.parse('2026-12-20T17:00:00.000Z') + d * 86_400_000).toISOString();
  setup({
    period: { kind: '7d' },
    generatedAt: at(2),
    shops: [row('a', { revenue: 500_000, orders: 5 })],
    totals: { revenue: 500_000, orders: 5, averageOrder: 100_000, units: 9, cancelled: 3, returned: 0 },
    series: { unit: 'day', buckets: ['day'], points: [point(at(0), at(1), 300_000, 2, 200_000, { cancelled: 3, units: 4 }), point(at(1), at(2), 200_000, 3, 100_000, { units: 5 })] },
  });
  const chart = await screen.findByTestId('sales-chart');
  const pressed = () => screen.getAllByRole('button', { pressed: true }).map((b) => b.getAttribute('data-testid')).filter((id) => id?.startsWith('figure-'));
  expect(pressed()).toEqual(['figure-revenue']);
  expect(within(chart).getByRole('heading').textContent).toBe('Doanh thu theo ngày');
  fireEvent.click(screen.getByTestId('figure-orders'));
  expect(pressed()).toEqual(['figure-orders']);
  expect(within(chart).getByRole('heading').textContent).toBe('Đơn hàng theo ngày');
  expect(text('sales-readout')).toBe('Cao nhất ngày 22/12: 3 đơn');
  expect(text('column-peak')).toBe('3');
  fireEvent.keyDown(chart, { key: 'ArrowRight' });
  expect(text('sales-readout')).toBe('21/12: 2 đơn. 7 ngày trước: 1 đơn');
  fireEvent.keyDown(chart, { key: 'Escape' });
  fireEvent.click(screen.getByTestId('figure-units'));
  expect(text('sales-readout')).toBe('Cao nhất ngày 22/12: 5 cái');
  fireEvent.click(screen.getByTestId('figure-average'));
  expect(text('sales-readout')).toBe('Cao nhất ngày 21/12: 150.000 ₫');
  // Nothing came back: an empty chart, and no best day made up.
  fireEvent.click(screen.getByTestId('figure-returned'));
  expect(text('sales-readout')).toBe('');
  expect(screen.queryByTestId('column')).toBeNull();
});

test('five products, and the rest on request', async () => {
  const units = Array.from({ length: 7 }, (_, i) => ({ name: `NỒI ${i}`, units: 9 - i, revenue: null, returned: 0, shopIds: ['a'] }));
  setup({ shops: [row('a')], topProducts: { ...emptyReport().topProducts, units } });
  fireEvent.click(await screen.findByRole('button', { name: 'Xem đủ 7 sản phẩm' }));
  expect(screen.getAllByTestId('top-product')).toHaveLength(7);
  fireEvent.click(screen.getByRole('button', { name: 'Thu gọn' }));
  expect(screen.getAllByTestId('top-product')).toHaveLength(5);
});

test("each shop's own change stands under its revenue, when it is known", async () => {
  setup({ shops: [row('a', { revenue: 120_000, previousRevenue: 100_000 }), row('b', { revenue: 50_000 })] }, [shop('a', 'Bếp Xinh'), shop('b', 'Kho Nồi')]);
  expect((await screen.findByTestId('overview-shop-Bếp Xinh')).textContent).toContain('120.000 ₫Tăng 20%');
  expect(text('overview-shop-Kho Nồi')).not.toMatch(/Tăng|Giảm/);
});

test('products can be ranked by units, revenue or returns', async () => {
  const p = (name: string, units: number, revenue: number | null, returned = 0) => ({ name, units, revenue, returned, shopIds: ['a'] });
  const [pan, pot] = [p('CHẢO', 12, null, 1), p('NỒI', 4, 1_250_000)];
  setup({ shops: [row('a')], topProducts: { ...emptyReport().topProducts, units: [pan, pot], revenue: [pot, pan], returned: [pan], revenueUnknown: 1 } });
  const rows = () => screen.getAllByTestId('top-product').map((r) => r.textContent);
  await screen.findByTestId('product-rank');
  expect(rows()).toEqual(['CHẢO12 cái–', 'NỒI4 cái1,3 tr ₫']);
  fireEvent.click(screen.getByRole('radio', { name: 'Doanh thu' }));
  expect(rows()).toEqual(['NỒI1,3 tr ₫4 cái', 'CHẢO–12 cái']);
  expect(screen.getByText(/1 sản phẩm chưa rõ doanh thu/)).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: 'Bị trả' }));
  expect(rows()).toEqual(['CHẢO1 cáibán 12 cái']);
});

const figures = (over: Partial<OverviewFigures> = {}): OverviewFigures => ({ totals, previous: null, completeFrom: null, readUntil: null, finance: null, replies: null, ratings: null, ...over });
const sold = (revenue: number) => ({ ...totals, revenue });

test('platforms side by side, best sales first, and nothing unknown shown as 0', async () => {
  const shops = [shop('a', 'Kimcook', { platform: 'shopee' }), shop('b', 'Bếp Xinh', { platform: 'shopee' }), shop('c', 'Kimcook TikTok', { platform: 'tiktok' }), shop('d', 'Bếp Laz', { platform: 'lazada' })];
  const replies = { asked: 9, answered: 9, medianMs: 41 * 60_000, averageMs: 1, claude: { answered: 0, medianMs: null }, people: { answered: 9, medianMs: 1 } };
  const ratings = { count: 3, average: 4.8, stars: [0, 0, 0, 1, 2] as [number, number, number, number, number], completeFrom: null };
  setup(
    {
      shops: [row('a'), row('b'), row('c')],
      totals: sold(150_000_000),
      compare: {
        platforms: [
          { platform: 'shopee', shopIds: ['a', 'b'], unread: ['b'], ...figures({ totals: sold(100_000_000), previous: sold(80_000_000), finance: finance({ ads: 5_000_000, feesEstimated: 1, sharedLeftOut: 7_000_000 }), ratings }) },
          { platform: 'tiktok', shopIds: ['c'], unread: [], ...figures({ totals: sold(50_000_000), finance: finance({ sales: 50_000_000, coveredSales: 50_000_000, fees: 0, ads: null, net: -5_000_000, sharedLeftOut: 7_000_000 }), replies }) },
          { platform: 'lazada', shopIds: ['d'], unread: ['d'], ...figures({ totals: null }) },
        ],
        shops: shops.map((s) => ({ shopId: s.id, ...figures({ totals: s.id === 'd' ? null : sold(s.id === 'c' ? 50_000_000 : 1) }) })),
      },
    },
    shops,
  );
  // 4 of the 46 orders placed were cancelled or returned
  expect((await screen.findByTestId('platform-shopee')).textContent).toBe('ShopeeChưa gồm Bếp Xinh100.000.000 ₫Tăng 25%428,7%≈ 11%5%1 ₫ ra 20 ₫25 tr25%Chưa đọc được4,8 ★');
  expect(text('platform-tiktok')).toBe('TikTok Shop50.000.000 ₫428,7%Không cóChưa nhậplỗ 5 tr10%41 phút–');
  expect(screen.getByText('41 phút').className).toContain('lacquer');
  expect(text('platform-lazada')).not.toMatch(/\d/);
  expect(text('compare')).toContain('Lãi từng sàn chưa trừ 7.000.000 ₫ chi phí chung');
  const order = () => within(screen.getByTestId('compare')).getAllByRole('row').slice(1).map((r) => r.getAttribute('data-testid'));
  expect(order()).toEqual(['platform-shopee', 'platform-tiktok', 'platform-lazada']);
  fireEvent.click(screen.getByRole('radio', { name: 'Theo shop' }));
  expect(order()[0]).toBe('compare-shop-Kimcook TikTok');
});

test('when the rows leave out different shared costs, no single amount is named', async () => {
  const shops = [shop('a', 'Kimcook', { platform: 'shopee' }), shop('c', 'Kimcook TikTok', { platform: 'tiktok' })];
  const left = (sharedLeftOut: number) => figures({ finance: finance({ sharedLeftOut }) });
  setup({ shops: [row('a'), row('c')], totals, compare: { platforms: [], shops: [{ shopId: 'a', ...left(9_000_000) }, { shopId: 'c', ...left(7_000_000) }] } }, shops);
  expect((await screen.findByTestId('compare')).textContent).toMatch(/Lãi từng shop chưa trừ chi phí dùng chung với shop khác\.$/);
});

test('one row to compare would only repeat the page; shops of one platform are compared by shop', async () => {
  const shops = [shop('a', 'Kimcook', { platform: 'shopee' }), shop('b', 'Bếp Xinh', { platform: 'shopee' })];
  const platforms = [{ platform: 'shopee' as const, shopIds: ['a', 'b'], unread: [], ...figures() }];
  setup({ shops: [row('a')], totals, compare: { platforms, shops: [{ shopId: 'a', ...figures() }] } }, shops);
  await screen.findByTestId('overview-revenue');
  expect(screen.queryByTestId('compare')).toBeNull();
  cleanup();
  setup({ shops: [row('a'), row('b')], totals, compare: { platforms, shops: [{ shopId: 'a', ...figures() }, { shopId: 'b', ...figures() }] } }, shops);
  expect((await screen.findByTestId('compare')).textContent).toMatch(/^So các shop/);
  expect(screen.queryByTestId('compare-by')).toBeNull();
});

test('one platform or one shop: the page asks for it, and a removed shop falls back to everything', async () => {
  const shops = [shop('a', 'Kimcook', { platform: 'shopee' }), shop('c', 'Kimcook TikTok', { platform: 'tiktok' }), shop('f', 'Shop thử')];
  const s = setup({ shops: [row('a'), row('c')], totals }, shops);
  await screen.findByTestId('overview-revenue');
  expect(screen.queryByTestId('scope-fake')).toBeNull(); // made-up sales never sit among real ones
  fireEvent.click(screen.getByTestId('scope-shopee'));
  await waitFor(() => expect(s.get).toHaveBeenLastCalledWith({ period: { kind: 'today' }, platform: 'shopee' }));
  expect(screen.getByTestId('scope-shopee').getAttribute('aria-pressed')).toBe('true');
  fireEvent.change(screen.getByTestId('scope-shop'), { target: { value: 'shop:c' } });
  await waitFor(() => expect(s.get).toHaveBeenLastCalledWith({ period: { kind: 'today' }, shopId: 'c' }));
  expect(screen.getByTestId('scope-tiktok').getAttribute('aria-pressed')).toBe('true');
  // A file holds what the page shows: it asks the same question.
  const save = vi.fn(async () => null);
  window.shopdesk.exports = { save, reveal: vi.fn() };
  fireEvent.click(screen.getByTestId('export-report-pdf'));
  await waitFor(() => expect(save).toHaveBeenCalledWith({ what: 'report', format: 'pdf', query: { period: { kind: 'today' }, shopId: 'c' } }));
  s.rerender(shops.filter((x) => x.id !== 'c'));
  await waitFor(() => expect(s.get).toHaveBeenLastCalledWith({ period: { kind: 'today' } }));
});

test('with one shop there is nothing to choose', async () => {
  setup({});
  await screen.findByTestId('todo-none');
  expect(screen.queryByTestId('scope-shop')).toBeNull();
});

test('the periods under Khác, and chosen dates', async () => {
  const s = setup({ shops: [row('a')], totals });
  await screen.findByTestId('overview-revenue');
  const other = screen.getByTestId('overview-period-other') as HTMLSelectElement;
  fireEvent.change(other, { target: { value: 'quarter' } });
  await waitFor(() => expect(s.get).toHaveBeenLastCalledWith({ period: { kind: 'quarter' } }));
  // none of the usual five is chosen, and they can still be reached with Tab
  const usual = within(screen.getByTestId('overview-period')).getAllByRole('radio');
  expect(usual.some((r) => r.getAttribute('aria-checked') === 'true')).toBe(false);
  expect(usual[0]!.tabIndex).toBe(0);

  fireEvent.change(other, { target: { value: 'pick' } });
  const dialog = await screen.findByTestId('period-dialog');
  fireEvent.change(within(dialog).getByLabelText('Từ ngày'), { target: { value: '2026-11-19' } });
  fireEvent.change(within(dialog).getByLabelText('Đến ngày'), { target: { value: '2026-11-10' } });
  expect(within(dialog).getByRole('status').textContent).toBe('Ngày đầu phải trước ngày cuối.');
  expect((within(dialog).getByRole('button', { name: 'Xem' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(within(dialog).getByLabelText('Từ ngày'), { target: { value: '2026-11-01' } });
  expect(within(dialog).getByRole('status').textContent).toMatch(/^Xem 1 đến 10\/11.*\(10 ngày\)\.$/);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Xem' }));
  await waitFor(() => expect(s.get).toHaveBeenLastCalledWith({ period: { kind: 'custom', from: '2026-11-01', to: '2026-11-10' } }));
  expect(other.selectedOptions[0]!.textContent).toMatch(/^1 đến 10\/11/);
});

test('a longer period is compared by its days, and drawn by week or month', async () => {
  const at = '2026-12-01T00:00:00+07:00';
  const s = setup({
    shops: [row('a', { revenue: 1 })],
    totals,
    previous: { ...totals, revenue: 20_000_000 },
    previousFrom: '2026-10-31T17:00:00.000Z',
    previousTo: '2026-11-29T08:00:00.000Z',
    series: { unit: 'week', buckets: ['day', 'week'], points: [point(at, '2026-12-07T00:00:00+07:00', 18_420_000, 42, 1)] },
  });
  fireEvent.click(await screen.findByRole('radio', { name: 'Tháng này' }));
  await waitFor(() => expect(text('overview-change')).toBe('Giảm 8% so với 1 đến 29/11 (20.000.000 ₫).'));
  expect(text('sales-readout')).toBe('Bán tốt nhất tuần 1 đến 6/12: 18.420.000 ₫');
  fireEvent.click(within(screen.getByTestId('board-bucket')).getByRole('radio', { name: 'Ngày' }));
  await waitFor(() => expect(s.get).toHaveBeenLastCalledWith({ period: { kind: 'month' }, bucket: 'day' }));
  // another period starts with its usual columns
  fireEvent.click(screen.getByRole('radio', { name: 'Hôm qua' }));
  await waitFor(() => expect(s.get).toHaveBeenLastCalledWith({ period: { kind: 'yesterday' } }));
});

test('columns before the orders are known say so, instead of looking like a time without sales', async () => {
  const day = (d: number) => new Date(Date.parse('2026-12-17T17:00:00.000Z') + d * 86_400_000).toISOString();
  const sold = [null, 0, 250_000, null];
  setup({
    generatedAt: day(2.5),
    shops: [row('a', { revenue: 250_000, activity: sold.map((v) => ({ orders: v && 1, messages: null })) })],
    totals,
    series: { unit: 'day', buckets: ['day'], points: sold.map((revenue, d) => point(day(d), day(d + 1), revenue, revenue && 1)) },
  });
  const board = await screen.findByTestId('sales-chart');
  expect(screen.getAllByTestId('lane-unknown').map((l) => l.style.width)).toEqual(['25%', '25%']);
  fireEvent.keyDown(board, { key: 'ArrowRight' });
  expect(text('sales-readout')).toBe('18/12: chưa đọc được đơn');
  fireEvent.keyDown(board, { key: 'ArrowRight' });
  expect(text('sales-readout')).toBe('19/12: 0 ₫, 0 đơn');
  for (let i = 0; i < 2; i++) fireEvent.keyDown(board, { key: 'ArrowRight' });
  expect(text('sales-readout')).toBe('21/12: chưa tới');
});

test('sales of only part of the period say so', async () => {
  setup({ totals, shops: [row('a', { completeFrom: '2026-10-30T00:00:00.000Z' })] });
  await screen.findByTestId('overview-coverage');
  expect(text('overview-coverage')).toBe('ShopDesk mới có đơn của Bếp Xinh từ 30/10, nên doanh thu ở đây chưa đủ.');
  cleanup();
  const since = { completeFrom: '2026-10-30T00:00:00.000Z' };
  setup({ totals, shops: [row('a', since), row('b', since)] }, [shop('a', 'Bếp Xinh'), shop('b', 'Kho Nồi')]);
  await screen.findByTestId('overview-coverage');
  expect(text('overview-coverage')).toBe('ShopDesk mới có đơn từ 30/10, nên doanh thu ở đây chưa đủ.');
});

test('orders that stopped being read say until when, instead of looking like a fall', async () => {
  const until = (day: string) => ({ readUntil: `2026-12-${day}T03:00:00.000Z` });
  const two = [shop('a', 'Bếp Xinh'), shop('b', 'Kho Nồi')];
  setup({ totals, shops: [row('a', until('18')), row('b')] }, two);
  await screen.findByTestId('overview-coverage');
  expect(text('overview-coverage')).toBe('Đơn của Bếp Xinh mới đọc đến 18/12, nên doanh thu ở đây chưa đủ.');
  cleanup();
  setup({ totals, shops: [row('a', until('18')), row('b', until('20'))] }, two);
  await screen.findByTestId('overview-coverage');
  expect(text('overview-coverage')).toBe('Đơn của Bếp Xinh và Kho Nồi đã ngừng cập nhật, nên doanh thu ở đây chưa đủ.');
});

test('warnings are in the to-do list only when there are any', async () => {
  const s = setup({ todo: { ...emptyReport().todo, waitingTooLong: 2, unusualOrders: 3, badlyRatedProducts: 1 } });
  for (const id of ['waitingTooLong', 'unusualOrders', 'badlyRatedProducts']) fireEvent.click(await screen.findByTestId(`todo-${id}`));
  expect(s.onOpenCare.mock.calls).toEqual([['replies'], ['ratings']]);
  expect(s.onOpenOrders.mock.calls).toEqual([['unusual']]);
  expect(text('todo-unusualOrders')).toBe('3đơn bất thường');
});

test('open problems of the alert list each lead to where they are solved', async () => {
  const s = setup({ todo: { ...emptyReport().todo, alerts: { login: 2, loginAt: 'a', unread: 1, unreadAt: 'b', failed: 1, failedAt: 'c1', claude: 'settings-mcp', goodsLow: 4 } } });
  for (const id of ['claudeStopped', 'shopsLogin', 'shopsUnread', 'failedReplies', 'goodsLow']) fireEvent.click(await screen.findByTestId(`todo-${id}`));
  expect(s.onOpenSettings.mock.calls).toEqual([['settings-mcp']]);
  expect(s.onOpenShop.mock.calls).toEqual([['a'], ['b']]);
  expect(s.onOpenConversation.mock.calls).toEqual([['c1']]);
  expect(s.onOpenStock.mock.calls).toEqual([['goods']]);
  expect(text('todo-failedReplies')).toBe('1tin chưa gửi được');
});

test('falling products show both periods and the change; without both, it says why', async () => {
  const top = { ...emptyReport().topProducts, falling: [{ name: 'NỒI INOX', units: 46, before: 71 }] };
  setup({ shops: [row('a')], totals, topProducts: top });
  fireEvent.click(await screen.findByRole('radio', { name: 'Đang giảm' }));
  expect(text('top-product')).toBe('NỒI INOX46 cái, trước đó 71Giảm 35%');
  cleanup();
  setup({ shops: [row('a')], totals });
  fireEvent.click(await screen.findByRole('radio', { name: 'Đang giảm' }));
  expect(screen.getByText('Chưa so được, vì ShopDesk chưa có đủ đơn của cả hai khoảng.')).toBeTruthy();
});

const soldPots = [{ name: 'NỒI', units: 4, revenue: 2_000_000, returned: 0, shopIds: ['a'] }];
test('products by profit, and what is left out for want of a cost price', async () => {
  const profit = [{ key: 'noi', name: 'NỒI', units: 4, profit: 1_200_000 }, { key: 'vung', name: 'VUNG', units: 9, profit: -50_000 }];
  const s = setup({ shops: [row('a')], totals, finance: finance({ gaps: ['goods'] }), topProducts: { ...emptyReport().topProducts, units: soldPots, profit, profitUnknown: 3 } });
  fireEvent.click(await screen.findByRole('radio', { name: 'Lãi' }));
  expect(screen.getAllByTestId('top-product').map((r) => r.textContent)).toEqual(['NỒI1,2 tr ₫4 cái', 'VUNG-50k ₫9 cái']);
  expect(text('profit-note')).toBe('Chưa tính được lãi của 3 sản phẩm, vì còn thiếu giá vốn.Điền giá vốn');
  fireEvent.click(within(screen.getByTestId('profit-note')).getByRole('button', { name: 'Điền giá vốn' }));
  expect(s.onOpenMoney).toHaveBeenLastCalledWith('costPrices');
});

test('without the fees, profit by product says it is the fees, and leads to the file that has them', async () => {
  const s = setup({ shops: [row('a')], totals, finance: finance({ net: null, gaps: ['fees'] }), topProducts: { ...emptyReport().topProducts, units: soldPots, profitUnknown: 1 } });
  fireEvent.click(await screen.findByRole('radio', { name: 'Lãi' }));
  expect(screen.getByText('Chưa tính được lãi của sản phẩm nào, vì chưa rõ sàn trừ bao nhiêu phí.')).toBeTruthy();
  expect(text('profit-note')).toBe('Nhập file từ sàn');
  fireEvent.click(within(screen.getByTestId('profit-note')).getByRole('button'));
  expect(s.onOpenMoney).toHaveBeenLastCalledWith('imports');
});

test('with nothing sold, profit by product asks for nothing', async () => {
  setup({ shops: [row('a')], finance: finance({ gaps: [] }) });
  fireEvent.click(await screen.findByRole('radio', { name: 'Lãi' }));
  expect(screen.getByText('Chưa bán được sản phẩm nào trong khoảng này.')).toBeTruthy();
  expect(screen.queryByTestId('profit-note')).toBeNull();
});

test('a profit worked out from only some of what was sold says from how many', async () => {
  const profit = [{ key: 'chao', name: 'CHẢO', units: 60, profit: 1_200_000, unitsLeftOut: 40 }, { key: 'vung', name: 'VUNG', units: 9, profit: 50_000, unitsLeftOut: 0 }];
  setup({ shops: [row('a')], totals, finance: finance({ gaps: ['goods', 'fees'] }), topProducts: { ...emptyReport().topProducts, units: soldPots, profit } });
  fireEvent.click(await screen.findByRole('radio', { name: 'Lãi' }));
  expect(screen.getAllByTestId('top-product').map((r) => r.textContent)).toEqual(['CHẢO1,2 tr ₫60/100 cái', 'VUNG50k ₫9 cái']);
  expect(text('profit-note')).toBe('Có sản phẩm mới tính được lãi trên một phần số đã bán, vì thiếu giá vốn hoặc chưa rõ phí sàn.Điền giá vốnNhập file từ sàn');
});

test('service: shops and days that are not in the figures are named, and the details are one click away', async () => {
  const replies = { asked: 10, answered: 9, medianMs: 60_000, averageMs: 60_000, claude: { answered: 0, medianMs: null }, people: { answered: 9, medianMs: null }, completeFrom: '2026-12-10T00:00:00.000Z', unread: ['b'] };
  const s = setup({ service: { replies, ratings: { count: 2, average: 5, stars: [0, 0, 0, 0, 2], completeFrom: null, unread: ['a', 'b'] } } }, [shop('a', 'Kimcook'), shop('b', 'Kho Nồi')]);
  expect((await screen.findByTestId('service-replied')).textContent).toBe('Trả lời khách90%của 10 lượt hỏiCó tin nhắn từ 10/12. Chưa gồm Kho Nồi.');
  expect(text('service-rating')).toContain('từ 2 đánh giá. Chưa gồm Kimcook, Kho Nồi.');
  fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết chăm sóc khách' }));
  expect(s.onOpenCare.mock.calls).toEqual([['replies']]);
});

test('service: who answered, how long buyers waited, and the stars', async () => {
  setup({
    service: {
      replies: { asked: 318, answered: 305, medianMs: 6 * 60_000, averageMs: 19 * 60_000, claude: { answered: 200, medianMs: 2 * 60_000 }, people: { answered: 105, medianMs: 24 * 60_000 } },
      ratings: { count: 87, average: 4.7, stars: [2, 3, 1, 8, 73], completeFrom: '2026-12-12T00:00:00.000Z' },
    },
  });
  await screen.findByTestId('service');
  expect(text('service-replied')).toBe('Trả lời khách96%của 318 lượt hỏi');
  expect(text('service-wait')).toBe('Khách chờ, thường là6 phúttrung bình 19 phútClaude 2 phút, người 24 phút');
  expect(text('service-rating')).toContain('4,7 ★từ 87 đánh giá. Có đánh giá từ 12/12.');
  expect(screen.getByRole('listitem', { name: '5 sao: 73 đánh giá' })).toBeTruthy();
  cleanup();
  setup({});
  expect((await screen.findByTestId('service')).textContent).toBe('Chăm sóc kháchXem chi tiếtChưa đọc được tin nhắn và đánh giá của shop nào.');
});

test('low stock names the product, the variant and what is left', async () => {
  setup({ stock: { low: [{ shopId: 'a', product: 'CHẢO VÂN ĐÁ', variant: '28cm', stock: 0 }, { shopId: 'a', product: 'NỒI INOX', variant: '', stock: 4 }], lowTotal: 9, variants: 40, outOfStock: 12 } });
  const rows = await screen.findAllByTestId('low-stock');
  expect(rows.map((r) => r.textContent)).toEqual(['TNCHẢO VÂN ĐÁ, 28cmBếp XinhHết', 'TNNỒI INOXBếp XinhCòn 4']);
  expect(screen.getByText('Còn 7 phân loại khác cũng sắp hết. Cả kho có 12 phân loại hết hàng.')).toBeTruthy();
});

test('when the figures cannot be read it says so, instead of an empty page', async () => {
  window.shopdesk = { overview: { get: vi.fn(async () => Promise.reject(new Error('no handler'))) }, onEvent: () => () => {} } as unknown as ShopDeskApi;
  render(<OverviewView shops={[shop('a', 'Bếp Xinh')]} onOpenTab={vi.fn()} onOpenOrders={vi.fn()} onOpenShop={vi.fn()} onOpenMoney={vi.fn()} onOpenStock={vi.fn()} onOpenCare={vi.fn()} onOpenTracking={vi.fn()} onOpenConversation={vi.fn()} onOpenSettings={vi.fn()} />, { wrapper: ToastProvider });
  expect((await screen.findByRole('alert')).textContent).toContain('Không đọc được số liệu mới');
});

test('a shop whose orders stopped updating says so under its name', async () => {
  setup({ shops: [row('a', { staleSince: '2026-12-01T03:00:00.000Z', completeFrom: '2026-11-30T00:00:00.000Z' })] });
  expect((await screen.findByText(/Đơn ngừng cập nhật từ/)).className).toMatch(/lacquer|turmeric/);
});

test('the store: from when its sales count is said once, and what it cannot have is a dash, not "not read"', async () => {
  const from = '2026-12-19T17:00:00.000Z';
  const shops = [shop('a', 'Kimcook', { platform: 'shopee' }), shop('st', 'Tại cửa hàng', { platform: 'store' })];
  setup(
    {
      totals,
      previous: totals,
      storeSince: from,
      shops: [row('a', { revenue: 18_000_000 }), row('st', { revenue: 420_000, completeFrom: from })],
      compare: {
        platforms: [
          { platform: 'shopee', shopIds: ['a'], unread: [], ...figures({ totals: sold(18_000_000) }) },
          { platform: 'store', shopIds: ['st'], unread: [], ...figures({ totals: sold(420_000) }) },
        ],
        shops: [{ shopId: 'a', ...figures({ totals: sold(18_000_000) }) }, { shopId: 'st', ...figures({ totals: sold(420_000) }) }],
      },
    },
    shops,
  );
  await screen.findByTestId('overview-coverage');
  expect(text('overview-coverage')).toBe('Bán tại cửa hàng tính từ 20/12, nên kỳ trước chưa có đủ phần này.');
  expect(text('platform-store')).toMatch(/^Tại cửa hàng/);
  expect(text('platform-shopee')).toContain('Chưa đọc được');
  expect(text('platform-store')).not.toContain('Chưa đọc được');
});
