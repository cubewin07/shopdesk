// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { CostItem, CostItems } from '../../../core/finance/cost-items';
import type { SetCostPrice, ShopDeskApi } from '../../../shared/ipc';
import { OverlayProvider } from '../ui/overlay';
import { CostPricesPage } from './CostPricesPage';

const PAN = 'Chảo vân đá';
const item = (name: string, over: Partial<CostItem> = {}): CostItem => ({ key: `${name}${over.variant ?? ''}`, product: name, name, variant: '', sku: null, shopIds: ['s1'], sold: 1, stock: null, heldOrders: 1, heldSales: 200_000, costs: [], several: false, prices: [], fromStock: null, ...over });
let items: CostItem[];
let setCostPrice: ReturnType<typeof vi.fn<(p: SetCostPrice) => Promise<void>>>;
const finance = { correctCostPrice: vi.fn(async () => {}), removeCostPrice: vi.fn(async () => {}) };
const report = (): CostItems => ({ items: items.toSorted((a, b) => b.heldSales - a.heldSales), heldOrders: items.filter((i) => i.heldOrders).length, heldSales: 900_000, unnamedOrders: 0 });

beforeEach(() => {
  items = [item(PAN, { variant: '24cm', heldSales: 700_000 }), item(PAN, { variant: '28cm', heldSales: 600_000 }), item('Nồi inox', { heldSales: 500_000 }), item('Quánh', { heldOrders: 0, heldSales: 0, costs: [50_000], prices: [{ id: 'p1', shopId: null, sku: null, name: 'Quánh', variant: '', cost: 50_000, appliesFrom: '2000-01-01' }] })];
  setCostPrice = vi.fn(async (p: SetCostPrice) => {
    for (const t of p.items) items = items.map((i) => (i.name === t.name && i.variant === (t.variant ?? '') ? { ...i, costs: [p.cost], heldOrders: 0, heldSales: 0 } : i));
  });
  window.shopdesk = { finance: { ...finance, costItems: vi.fn(async () => report()), setCostPrice } } as unknown as ShopDeskApi;
});
afterEach(cleanup);

const show = async () => {
  render(
    <OverlayProvider>
      <CostPricesPage shops={[{ id: 's1', displayName: 'Shop Hà' } as Shop]} onOpenSection={() => {}} />
    </OverlayProvider>,
  );
  await screen.findByTestId('cost-prices-missing');
};
const field = (name: string) => screen.getByLabelText(`Giá vốn một cái của ${name}`) as HTMLInputElement;
const type = (input: HTMLInputElement, text: string) => {
  act(() => input.focus());
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
};

test('prices are typed down the list: Enter saves and goes on, and no row moves', async () => {
  await show();
  expect(screen.getByTestId('cost-prices-summary').textContent).toContain('3 đơn (900k ₫) của 90 ngày qua chưa tính được lãi');
  // "Giữ lại" is what Tổng quan calls profit; this money is the opposite.
  expect(screen.getAllByTestId('missing-price')[0]!.textContent).toContain('700k ₫ doanh thutrong 1 đơn');
  type(field(`${PAN} (24cm)`), '80k');
  expect(document.activeElement).toBe(field(`${PAN} (28cm)`));
  await screen.findByText('Đã lưu 80.000 ₫');
  type(field(`${PAN} (28cm)`), '95.000');
  expect(document.activeElement).toBe(field('Nồi inox'));
  await screen.findByText('Đã lưu 95.000 ₫');
  expect(screen.getAllByTestId('missing-price').map((r) => within(r).getByRole('textbox').getAttribute('data-item'))).toEqual([`${PAN}24cm`, `${PAN}28cm`, 'Nồi inox']);
  // Leaving the field after Enter doesn't send it again.
  expect(setCostPrice.mock.calls.map(([p]) => p)).toEqual([
    { items: [{ name: PAN, variant: '24cm' }], cost: 80_000, appliesFrom: '2000-01-01' },
    { items: [{ name: PAN, variant: '28cm' }], cost: 95_000, appliesFrom: '2000-01-01' },
  ]);
});

test('one price for every variant without one, and Enter goes past them', async () => {
  await show();
  fireEvent.click(within(screen.getAllByTestId('missing-price')[0]!).getByRole('checkbox', { name: 'Dùng cho cả 2 loại chưa có giá' }));
  type(field(`${PAN} (24cm)`), '90k');
  expect(document.activeElement).toBe(field('Nồi inox'));
  await waitFor(() => expect(screen.getAllByText('Đã lưu 90.000 ₫')).toHaveLength(2));
  expect(setCostPrice).toHaveBeenCalledTimes(1);
});

test('with the keyboard alone: Tab to the box, tick it, and leaving it saves for every variant', async () => {
  await show();
  const input = field(`${PAN} (24cm)`);
  const box = within(screen.getAllByTestId('missing-price')[0]!).getByRole('checkbox');
  const typed = () => {
    act(() => input.focus());
    fireEvent.change(input, { target: { value: '90k' } });
    act(() => box.focus());
  };
  typed();
  expect(setCostPrice).not.toHaveBeenCalled();
  fireEvent.click(box);
  act(() => field(`${PAN} (28cm)`).focus());
  await waitFor(() => expect(screen.getAllByText('Đã lưu 90.000 ₫')).toHaveLength(2));
  expect(setCostPrice.mock.calls.map(([p]) => p.items)).toEqual([[{ name: PAN, variant: '24cm' }, { name: PAN, variant: '28cm' }]]);
});

test('Enter on the box saves and goes on as in the field; an unticked box saves the one', async () => {
  await show();
  const input = field(`${PAN} (24cm)`);
  act(() => input.focus());
  fireEvent.change(input, { target: { value: '90k' } });
  const box = within(screen.getAllByTestId('missing-price')[0]!).getByRole('checkbox');
  act(() => box.focus());
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(document.activeElement).toBe(field(`${PAN} (28cm)`));
  await screen.findByText('Đã lưu 90.000 ₫');
  expect(setCostPrice.mock.calls.map(([p]) => p.items)).toEqual([[{ name: PAN, variant: '24cm' }]]);
});

test('clicking the words beside the box keeps the cursor in the field, as clicking the box does', async () => {
  await show();
  const label = screen.getAllByText('Dùng cho cả 2 loại chưa có giá')[0]!;
  // A press that isn't prevented would leave the field and save for one.
  expect(fireEvent.mouseDown(label)).toBe(false);
  expect(fireEvent.mouseDown(within(label).getByRole('checkbox'))).toBe(false);
});

test('what can’t be read is said, keeps the cursor and saves nothing', async () => {
  await show();
  type(field('Nồi inox'), '95');
  expect(screen.getByRole('alert').textContent).toBe('95 ₫ thì quá nhỏ. Nếu là 95 nghìn, gõ 95k.');
  expect(document.activeElement).toBe(field('Nồi inox'));
  expect(field('Nồi inox').getAttribute('aria-invalid')).toBe('true');
  expect(setCostPrice).not.toHaveBeenCalled();
});

test('a price that could not be saved is said, and can be sent again', async () => {
  await show();
  setCostPrice.mockRejectedValueOnce(new Error('disk'));
  type(field('Nồi inox'), '140k');
  expect((await screen.findByRole('alert')).textContent).toBe('Chưa lưu được. Thử lại giúp nhé.');
  type(field('Nồi inox'), '140k');
  await screen.findByText('Đã lưu 140.000 ₫');
});

test('a product with a price: a new one from a day, a mistake put right, one removed', async () => {
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Đổi giá vốn của Quánh' }));
  const drawer = within(screen.getByTestId('cost-price-drawer'));
  fireEvent.change(drawer.getByLabelText('Giá vốn một cái'), { target: { value: '55k' } });
  fireEvent.change(drawer.getByLabelText('Áp dụng từ ngày'), { target: { value: '2026-12-15' } });
  fireEvent.click(drawer.getByRole('button', { name: 'Lưu giá' }));
  await waitFor(() => expect(setCostPrice).toHaveBeenCalledWith({ items: [{ name: 'Quánh', instead: ['p1'] }], cost: 55_000, appliesFrom: '2026-12-15' }));
  fireEvent.click(drawer.getByRole('button', { name: 'Sửa giá 50.000 ₫' }));
  fireEvent.change(drawer.getByLabelText('Giá đúng'), { target: { value: '52k' } });
  fireEvent.click(drawer.getAllByRole('button', { name: 'Lưu giá' })[1]!);
  await waitFor(() => expect(finance.correctCostPrice).toHaveBeenCalledWith('p1', 52_000));
  fireEvent.click(await drawer.findByRole('button', { name: 'Xóa giá 50.000 ₫' }));
  fireEvent.click(screen.getByTestId('cost-price-delete'));
  await waitFor(() => expect(finance.removeCostPrice).toHaveBeenCalledWith('p1'));
});

test('search finds a product without its accents', async () => {
  await show();
  fireEvent.change(screen.getByTestId('cost-prices-search'), { target: { value: 'noi' } });
  expect(screen.getAllByTestId('missing-price')).toHaveLength(1);
  fireEvent.change(screen.getByTestId('cost-prices-search'), { target: { value: 'bếp' } });
  expect(screen.getByText('Không có sản phẩm nào khớp với “bếp”.')).toBeTruthy();
});

test('a price that comes from the stock says so, instead of "Chưa có giá nào"', async () => {
  items = [item(PAN, { heldOrders: 0, heldSales: 0, costs: [150_000], fromStock: 'Chảo 3 lớp 26' }), item('Nồi inox')];
  await show();
  fireEvent.click(screen.getByRole('button', { name: `Đổi giá vốn của ${PAN}` }));
  const drawer = screen.getByTestId('cost-price-drawer');
  expect(drawer.textContent).toContain('Đang dùng 150.000 ₫, giá vốn của “Chảo 3 lớp 26” trong kho');
  expect(drawer.textContent).not.toContain('Chưa có giá nào');
});
