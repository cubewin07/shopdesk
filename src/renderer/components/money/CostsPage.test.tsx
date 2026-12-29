// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { CostsQuery, CostsReport } from '../../../core/finance/costs-report';
import { COST_KINDS, type CostInput } from '../../../core/finance/types';
import type { ShopDeskApi } from '../../../shared/ipc';
import { OverlayProvider } from '../ui/overlay';
import { ToastProvider } from '../ui/Toast';
import { CostsPage } from './CostsPage';

const shops = [
  { id: 's1', platform: 'shopee', displayName: 'Shop Hà' },
  { id: 's2', platform: 'tiktok', displayName: 'Shop Minh' },
] as Shop[];
const noFees: CostsReport['fees'] = { orders: 0, sales: 0, parts: [], estimated: 0, ordersEstimated: 0, ordersUnknown: 0, returned: 0, refunds: 0 };
let report: CostsReport;
const costs = vi.fn(async (_q: CostsQuery) => report);
const addCost = vi.fn(async (_c: CostInput) => {});
const changeCost = vi.fn(async (_id: string, _c: CostInput) => {});
const removeCost = vi.fn(async (_id: string) => {});
const onOpenSection = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  report = {
    from: '2026-11-30T17:00:00.000Z',
    to: '2026-12-29T05:00:00.000Z',
    sales: 10_000_000,
    kinds: COST_KINDS.map((kind) => ({ kind, amount: null, before: null, jumped: false })),
    sharedLeftOut: 0,
    platforms: [
      { platform: 'shopee', sales: 8_000_000, ads: 580_000, adsShare: 0.0725, salesPerAd: 13.79 },
      { platform: 'tiktok', sales: null, ads: null, adsShare: null, salesPerAd: null },
    ],
    fees: noFees,
    items: [],
  };
  report.kinds[0] = { kind: 'ads', amount: 580_000, before: 400_000, jumped: true };
  window.shopdesk = { finance: { costs, addCost, changeCost, removeCost } } as unknown as ShopDeskApi;
});
afterEach(cleanup);

const show = async () => {
  render(
    <OverlayProvider>
      <ToastProvider>
        <CostsPage shops={shops} onOpenSection={onOpenSection} />
      </ToastProvider>
    </OverlayProvider>,
  );
  await screen.findByTestId('costs-ads');
};
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));

test('answers how much of this month’s sales ads took, and points out what jumped', async () => {
  await show();
  expect(costs).toHaveBeenLastCalledWith({ period: { kind: 'month' } });
  const ads = screen.getByTestId('costs-ads').textContent;
  expect(ads).toContain('Quảng cáo chiếm 5,8% doanh thu');
  expect(ads).toContain('1 ₫ quảng cáo ra 17 ₫ bán hàng');
  expect(screen.getByTestId('cost-kind-ads').textContent).toContain('Tăng 45%');
  expect(screen.getByTestId('cost-kind-rent').textContent).toContain('Chưa nhập');
  expect(screen.getByTestId('ads-tiktok').textContent).toContain('Chưa đọc được');
});

test('what isn’t entered or read is said, never shown as 0%', async () => {
  report.kinds[0] = { kind: 'ads', amount: null, before: null, jumped: false };
  report.sales = null;
  await show();
  expect(screen.getByTestId('costs-ads').textContent).toBe('Chưa nhập chi phí quảng cáoChưa đọc được đơn hàng nên chưa so được với doanh thu.');
  expect(screen.queryByTestId('cost-total')).toBeNull();
});

test('filters by platform and by chosen days; days that make no period are not asked for', async () => {
  report.sharedLeftOut = 7_000_000;
  await show();
  fireEvent.click(screen.getByTestId('costs-platform-shopee'));
  await waitFor(() => expect(costs).toHaveBeenLastCalledWith({ period: { kind: 'month' }, platform: 'shopee' }));
  expect(screen.getByText('Chưa gồm 7.000.000 ₫ chi phí chung, vì không thuộc riêng sàn này.')).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: 'Chọn ngày' }));
  fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-10-01' } });
  fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-10-31' } });
  await waitFor(() => expect(costs).toHaveBeenLastCalledWith({ period: { kind: 'custom', from: '2026-10-01', to: '2026-10-31' }, platform: 'shopee' }));
  const asked = costs.mock.calls.length;
  fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-09-01' } });
  expect(screen.getByRole('alert').textContent).toContain('Ngày bắt đầu phải trước');
  expect(costs).toHaveBeenCalledTimes(asked);
});

test('ads must say where they ran; rent is monthly and shared until told otherwise', async () => {
  await show();
  fireEvent.click(screen.getByTestId('cost-add'));
  const dialog = within(screen.getByTestId('cost-dialog'));
  fireEvent.change(dialog.getByLabelText('Số tiền'), { target: { value: '200k' } });
  save();
  expect(dialog.getByRole('alert').textContent).toBe('Chọn quảng cáo này chạy cho sàn hoặc shop nào.');
  expect(addCost).not.toHaveBeenCalled();
  fireEvent.change(dialog.getByLabelText('Loại'), { target: { value: 'rent' } });
  fireEvent.change(dialog.getByLabelText('Số tiền'), { target: { value: '7tr' } });
  fireEvent.change(dialog.getByLabelText(/^Tháng/), { target: { value: '2026-12' } });
  save();
  await waitFor(() => expect(addCost).toHaveBeenCalledWith({ kind: 'rent', amount: 7_000_000, spread: 'month', onDay: '2026-12-01' }));
  await waitFor(() => expect(costs.mock.calls.length).toBeGreaterThan(1));
});

test('a cost is changed and deleted', async () => {
  report.items = [{ id: 'c1', kind: 'ads', amount: 200_000, spread: 'day', onDay: '2026-12-10', shopId: 's1', platform: null, note: 'Tìm kiếm', source: 'manual', share: 200_000 }];
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Sửa Quảng cáo 200.000 ₫, 10/12/2026' }));
  fireEvent.change(within(screen.getByTestId('cost-dialog')).getByLabelText('Số tiền'), { target: { value: '250.000' } });
  save();
  await waitFor(() => expect(changeCost).toHaveBeenCalledWith('c1', { kind: 'ads', amount: 250_000, spread: 'day', onDay: '2026-12-10', shopId: 's1', note: 'Tìm kiếm' }));
  await waitFor(() => expect(screen.queryByTestId('cost-dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Xóa Quảng cáo 200.000 ₫, 10/12/2026' }));
  fireEvent.click(screen.getByTestId('cost-delete'));
  await waitFor(() => expect(removeCost).toHaveBeenCalledWith('c1'));
});

test('the platforms’ deductions are read-only, with what they leave out in words', async () => {
  report.fees = { ...noFees, orders: 40, sales: 8_000_000, parts: [{ part: 'affiliate', amount: 360_000, share: 0.045, shareBefore: 0.01, jumped: true }], ordersEstimated: 3, estimated: 90_000, returned: 30_000 };
  await show();
  const fees = screen.getByTestId('costs-fees');
  expect(fees.textContent).toContain('Hoa hồng tiếp thị liên kếtTăng từ 1%360.000 ₫4,5%');
  expect(fees.textContent).toContain('3 đơn sàn chưa trả tiền: ước tính thêm ≈ 90.000 ₫');
  expect(fees.textContent).toContain('Sàn còn trừ 30.000 ₫ cho đơn hủy và đơn trả hàng');
  fireEvent.click(within(fees).getByRole('button', { name: 'Nhập file trả tiền' }));
  expect(onOpenSection).toHaveBeenCalledWith('imports');
});
