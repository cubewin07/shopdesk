// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Sale, StockInput, StoreGoods } from '../../../core/store-sales/types';
import type { ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider } from '../ui/Toast';
import { SaleDrawer } from './SaleDrawer';
import { StockDrawer } from './StockDrawer';

afterEach(cleanup);
const sale: Sale = { id: 'CH0007', items: [{ name: 'Nắp kính', quantity: 2, price: 45_000 }], discount: 5_000, payment: 'transfer', soldAt: '2026-12-20T03:04:05.678Z', total: 85_000, cancelled: false };

test('a sale shows how it was paid, and can be cancelled once', async () => {
  const cancel = vi.fn(async () => ({ ...sale, cancelled: true }));
  window.shopdesk = { store: { sale: async () => sale, cancel } } as unknown as ShopDeskApi;
  render(<ToastProvider><SaleDrawer id="CH0007" onClose={() => {}} /></ToastProvider>);
  const drawer = await screen.findByTestId('sale-drawer');
  await waitFor(() => expect(drawer.textContent).toContain('85.000'));
  expect(drawer.textContent).toContain('Chuyển khoản');
  expect(drawer.textContent).toContain('Khách lẻ');
  fireEvent.click(within(drawer).getByRole('button', { name: 'Hủy đơn' }));
  expect(cancel).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByTestId('sale-cancel-confirm'));
  await waitFor(() => expect(drawer.textContent).toContain('Đơn này đã hủy'));
  expect(cancel).toHaveBeenCalledExactlyOnceWith('CH0007');
  expect(within(drawer).queryByRole('button', { name: 'Sửa đơn' })).toBeNull();
});

test('a sale that is not there says so', async () => {
  window.shopdesk = { store: { sale: async () => null } } as unknown as ShopDeskApi;
  render(<ToastProvider><SaleDrawer id="CH0009" onClose={() => {}} /></ToastProvider>);
  expect((await screen.findByRole('alert')).textContent).toBe('Không đọc được đơn này.');
});

test('counting: a new product, a corrected count, and one no longer counted', async () => {
  const goods: StoreGoods[] = [{ name: 'Nắp kính', variant: '', sku: null, price: 45_000, stock: -1 }];
  let stock = goods;
  const count = vi.fn(async (c: StockInput) => {
    stock = [...stock.filter((g) => g.name !== c.name), ...(c.stock === null ? [] : [{ name: c.name, variant: c.variant ?? '', sku: null, price: null, stock: c.stock }])];
  });
  window.shopdesk = { store: { goods: async () => [], stock: async () => stock, count } } as unknown as ShopDeskApi;
  render(<StockDrawer onClose={() => {}} />);
  const left = await screen.findByRole('textbox', { name: 'Số đang có của Nắp kính' });
  expect(screen.getByRole('alert').textContent).toBe('Đã bán nhiều hơn số đếm. Đếm lại giúp nhé.');
  fireEvent.change(left, { target: { value: 'ba' } });
  fireEvent.blur(left);
  expect(screen.getByRole('alert').textContent).toBe('Gõ số từ 0 trở lên.');
  expect(count).not.toHaveBeenCalled();
  fireEvent.change(left, { target: { value: '3' } });
  fireEvent.keyDown(left, { key: 'Enter' });
  await waitFor(() => expect(count).toHaveBeenLastCalledWith({ name: 'Nắp kính', stock: 3 }));
  expect((await screen.findByRole('status')).textContent).toBe('Đã lưu');

  const find = screen.getByRole('combobox', { name: 'Thêm món để đếm' });
  fireEvent.change(find, { target: { value: 'Muôi gỗ' } });
  fireEvent.keyDown(find, { key: 'Enter' });
  const fresh = await screen.findByRole('textbox', { name: 'Số đang có của Muôi gỗ' });
  fireEvent.change(fresh, { target: { value: '0' } });
  fireEvent.blur(fresh);
  await waitFor(() => expect(count).toHaveBeenLastCalledWith({ name: 'Muôi gỗ', stock: 0 }));
  fireEvent.click(screen.getByRole('button', { name: 'Thôi đếm Nắp kính' }));
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Số đang có của Nắp kính' })).toBeNull());
  expect(count).toHaveBeenLastCalledWith({ name: 'Nắp kính', stock: null });
});

test('what is typed the moment a row appears stays', async () => {
  const goods: StoreGoods[] = [{ name: 'Nắp kính', variant: '', sku: null, price: 45_000, stock: 5 }];
  const count = vi.fn<(c: StockInput) => Promise<void>>(async () => {});
  window.shopdesk = { store: { goods: async () => [], stock: async () => goods, count } } as unknown as ShopDeskApi;
  // Called as soon as the row is in the page, before React runs its effects.
  const typed = new Promise<HTMLInputElement>((resolve) => {
    const watch = new MutationObserver(() => {
      const left = document.getElementById('stock-Nắp kính|') as HTMLInputElement | null;
      if (!left) return;
      watch.disconnect();
      fireEvent.change(left, { target: { value: '7' } });
      resolve(left);
    });
    watch.observe(document.body, { childList: true, subtree: true });
  });
  render(<StockDrawer onClose={() => {}} />);
  const left = await typed;
  expect(left.value).toBe('7');
  fireEvent.blur(left);
  await waitFor(() => expect(count).toHaveBeenLastCalledWith({ name: 'Nắp kính', stock: 7 }));
});
