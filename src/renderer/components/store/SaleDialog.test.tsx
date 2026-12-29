// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Sale, SaleInput, StoreGoods } from '../../../core/store-sales/types';
import type { ShopDeskApi } from '../../../shared/ipc';
import { SaleDialog } from './SaleDialog';

afterEach(cleanup);

const pan: StoreGoods = { name: 'Chảo vân đá', variant: '28cm', sku: 'CVD-28', price: 199_000, stock: 5 };
const lid: StoreGoods = { name: 'Nắp kính', variant: '', sku: null, price: null, stock: null };
let onSave: ReturnType<typeof vi.fn<(s: SaleInput) => Promise<void>>>;
const onClose = vi.fn();

beforeEach(() => {
  onSave = vi.fn(async () => {});
  onClose.mockClear();
  const goods = async (q: string) => [pan, lid].filter((g) => `${g.name} ${g.sku ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  window.shopdesk = { store: { goods } } as unknown as ShopDeskApi;
});

const field = () => screen.getByRole('combobox', { name: 'Sản phẩm' });
/** What a scanner does: the whole code at once, then Enter. */
const enter = (text: string) => {
  fireEvent.change(field(), { target: { value: text } });
  fireEvent.keyDown(field(), { key: 'Enter' });
};
const lines = () => screen.queryAllByTestId('sale-line').map((l) => within(l).getByRole('rowheader').textContent);
const input = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Lưu đơn' }));
const total = () => screen.getByTestId('sale-total').textContent;

test('a scanned code adds the product with its price, and twice is two of them', async () => {
  render(<SaleDialog onSave={onSave} onClose={onClose} />);
  enter('CVD-28');
  await waitFor(() => expect(lines()).toEqual(['Chảo vân đá (28cm)']));
  enter('CVD-28');
  await waitFor(() => expect(input('Số lượng Chảo vân đá (28cm)').value).toBe('2'));
  expect(total()).toContain('398.000');
  save();
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const sale = onSave.mock.calls[0]![0];
  expect(sale).toMatchObject({ items: [{ name: 'Chảo vân đá', variant: '28cm', sku: 'CVD-28', quantity: 2, price: 199_000 }], discount: 0, payment: 'cash' });
  expect(sale).not.toHaveProperty('customer');
  expect(Math.abs(Date.parse(sale.soldAt) - Date.now())).toBeLessThan(5_000);
});

test('arrows choose among the suggestions, and an unknown product can be added by its name', async () => {
  render(<SaleDialog onSave={onSave} onClose={onClose} />);
  fireEvent.click(field());
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2));
  fireEvent.keyDown(field(), { key: 'ArrowDown' });
  fireEvent.keyDown(field(), { key: 'Enter' });
  expect(lines()).toEqual(['Nắp kính']);
  // Its price isn't known, so that is what to type next.
  await waitFor(() => expect(document.activeElement).toBe(input('Giá một cái Nắp kính')));
  fireEvent.change(field(), { target: { value: 'Muôi gỗ' } });
  fireEvent.click(await screen.findByRole('option', { name: /Thêm “Muôi gỗ”/ }));
  expect(lines()).toEqual(['Nắp kính', 'Muôi gỗ']);
});

test('says what is wrong and saves nothing until it is right', async () => {
  render(<SaleDialog onSave={onSave} onClose={onClose} />);
  save();
  expect(screen.getByRole('alert').textContent).toBe('Thêm ít nhất một món.');
  enter('Nắp');
  await waitFor(() => expect(lines()).toEqual(['Nắp kính']));
  save();
  expect(input('Giá một cái Nắp kính').getAttribute('aria-invalid')).toBe('true');
  fireEvent.change(input('Giá một cái Nắp kính'), { target: { value: '45k' } });
  fireEvent.change(input('Số lượng Nắp kính'), { target: { value: '0' } });
  fireEvent.change(input('Giảm giá'), { target: { value: '50k' } });
  save();
  expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual(['Số lượng phải từ 1 trở lên.', 'Giảm nhiều hơn tiền hàng.']);
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(input('Số lượng Nắp kính'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Chuyển khoản' }));
  fireEvent.keyDown(input('Số lượng Nắp kính'), { key: 'Enter', metaKey: true });
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(onSave.mock.calls[0]![0]).toMatchObject({ items: [{ name: 'Nắp kính', quantity: 2, price: 45_000 }], discount: 50_000, payment: 'transfer' });
});

test('a sale in the future is refused', async () => {
  render(<SaleDialog onSave={onSave} onClose={onClose} />);
  enter('CVD-28');
  await waitFor(() => expect(lines()).toHaveLength(1));
  fireEvent.click(screen.getByRole('button', { name: 'Đổi ngày giờ' }));
  fireEvent.change(screen.getByLabelText('Bán lúc'), { target: { value: '2999-01-01T10:00' } });
  save();
  expect(screen.getByRole('alert').textContent).toBe('Chọn ngày giờ đã qua.');
  expect(onSave).not.toHaveBeenCalled();
});

test('a correction starts from the sale, and an untouched time stays exactly what it was', async () => {
  const sale: Sale = { id: 'CH0007', items: [{ name: 'Nắp kính', quantity: 1, price: 45_000 }], discount: 5_000, payment: 'card', customer: 'Chị Hoa', soldAt: '2026-12-20T03:04:05.678Z', total: 40_000, cancelled: false };
  render(<SaleDialog sale={sale} onSave={onSave} onClose={onClose} />);
  expect(screen.getByRole('dialog').textContent).toContain('Sửa đơn CH0007');
  fireEvent.change(input('Số lượng Nắp kính'), { target: { value: '3' } });
  save();
  await waitFor(() => expect(onSave).toHaveBeenCalledWith({ items: [{ name: 'Nắp kính', quantity: 3, price: 45_000 }], discount: 5_000, payment: 'card', customer: 'Chị Hoa', soldAt: sale.soldAt }));
});

test('what could not be saved stays on the screen to try again', async () => {
  onSave.mockRejectedValueOnce(new Error('disk'));
  render(<SaleDialog onSave={onSave} onClose={onClose} />);
  enter('CVD-28');
  await waitFor(() => expect(lines()).toHaveLength(1));
  save();
  expect((await screen.findByRole('alert')).textContent).toBe('Chưa lưu được. Thử lại giúp nhé.');
  expect(onClose).not.toHaveBeenCalled();
  save();
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});
