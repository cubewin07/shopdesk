// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { StockPage, StockRow } from '../../../core/stock/stock-page';
import type { StockApi } from '../../../shared/stock';
import { ToastProvider } from '../ui/Toast';
import { LinksPage } from './LinksPage';
import { StockView, type StockSection } from './StockView';

afterEach(cleanup);

const row = (id: string, over: Partial<StockRow> = {}): StockRow => ({ id, sku: id.toUpperCase(), barcode: null, name: `Hàng ${id}`, unit: 'Cái', minStock: null, active: true, parts: [], onHand: 9, held: 2, sellable: 7, sold: 14, daysLeft: 14, low: false, prices: {}, listings: 0, ...over });
const page = (over: Partial<StockPage> = {}): StockPage => ({ openedAt: '2026-12-31T14:00:00.000Z', rows: [row('chao'), row('noi', { low: true, sellable: 1, daysLeft: 2, barcode: '893500' }), row('bo', { parts: [{ goodsId: 'chao', quantity: 1 }] })], priceLists: [{ id: 'si', name: 'Giá sỉ' }], toChange: [], unread: [], blind: [], unlinked: [], unknown: [], linked: [], unnamed: 0, toCheck: [], ...over });
const shops = [{ id: 's1', platform: 'shopee', displayName: 'Bếp Xinh' }] as Shop[];

const click = (el: HTMLElement) => fireEvent.click(el);
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

function open(p: StockPage, startAt?: StockSection, api: Partial<StockApi> = {}) {
  const stock = { page: vi.fn(async () => p), history: vi.fn(async () => []), links: vi.fn(async () => []), save: vi.fn(async () => 'x'), count: vi.fn(async () => -2), link: vi.fn(async () => {}), unlink: vi.fn(), linkMany: vi.fn(async () => {}), unlinkMany: vi.fn(async () => {}), checked: vi.fn(async () => {}), decide: vi.fn(async () => {}), chooseTransfer: vi.fn(async () => null), runTransfer: vi.fn(async () => ({})), ...api } as unknown as StockApi;
  window.shopdesk = { stock, onEvent: () => () => {} } as unknown as Window['shopdesk'];
  const onOpenShop = vi.fn();
  render(<StockView shops={shops} startAt={startAt} onOpenShop={onOpenShop} />, { wrapper: ToastProvider });
  return { stock, onOpenShop };
}

test('a closed stock opens with a file, after its figures were shown', async () => {
  const summary = { from: 'Sapo', takenAt: '2026-12-31T14:00:00.000Z', goods: 3, combos: 1, stocked: 2, sellable: 10, onHand: 12, held: 2, links: 5, linksLeftOut: 0, costs: 2, suppliers: 1, customers: 0, payable: 500_000, receivable: 0, differs: [], again: false };
  const { stock } = open(page({ openedAt: null }), 'goods', { chooseTransfer: async () => ({ file: 'sapo.json', summary }) });
  click(await screen.findByTestId('transfer-choose'));
  const dialog = await screen.findByTestId('transfer-dialog');
  expect((dialog).textContent).toContain('10 cái của 2 mã');
  expect(stock.runTransfer).not.toHaveBeenCalled();
  click(within(dialog).getByTestId('transfer-run'));
  await waitFor(() => expect(stock.runTransfer).toHaveBeenCalledOnce());
});

test('goods are found by words or barcode and filtered to what runs low', async () => {
  open(page());
  expect(await screen.findAllByTestId('stock-goods-row')).toHaveLength(3);
  type(screen.getByTestId('stock-search'), '893500');
  expect(screen.getAllByTestId('stock-goods-row')).toHaveLength(1);
  type(screen.getByTestId('stock-search'), '');
  click(screen.getByRole('radio', { name: 'Sắp hết 1' }));
  expect(screen.getByTestId('stock-goods-row').textContent).toContain('Hàng noi');
});

test('a recount says the difference it wrote', async () => {
  const { stock } = open(page());
  click(await screen.findByRole('button', { name: /Hàng chao/ }));
  const drawer = screen.getByTestId('goods-drawer');
  type(within(drawer).getByLabelText('Trên kệ có'), '7');
  type(within(drawer).getByLabelText('Lý do'), 'vỡ');
  click(within(drawer).getByRole('button', { name: 'Lưu số đếm' }));
  expect((await within(drawer).findByRole('status')).textContent).toContain('Chênh lệch −2');
  expect(stock.count).toHaveBeenCalledWith('chao', 7, 'vỡ');
});

test('goods are added with their price lists', async () => {
  const { stock } = open(page());
  click(await screen.findByRole('button', { name: 'Thêm mã hàng' }));
  const dialog = screen.getByTestId('goods-dialog');
  type(within(dialog).getByLabelText('Tên hàng'), 'Vá');
  click(within(dialog).getByRole('button', { name: 'Lưu' }));
  within(dialog).getByText('Gõ SKU.');
  type(within(dialog).getByLabelText(/^SKU/), 'VA');
  type(within(dialog).getByLabelText('Giá sỉ'), '45k');
  click(within(dialog).getByRole('button', { name: 'Lưu' }));
  await waitFor(() => expect(stock.save).toHaveBeenCalledWith({ name: 'Vá', sku: 'VA', barcode: null, unit: 'Cái', minStock: null, active: true, parts: [], prices: { si: 45_000 } }));
});

test('listings linked to nothing are said, not passed over as fine, and are linked from there', async () => {
  const { stock } = open(page({ unread: ['s1'], blind: ['s1'], unlinked: [{ shopId: 's1', name: 'Vá', variant: 'Đen', sku: null, price: null, listed: 5, sold: 0, soldInAll: 6 }, { shopId: 's1', name: 'Nồi C', variant: '', sku: 'noi', price: null, listed: 2, sold: 0, soldInAll: 0 }] }), 'listings');
  const warning = await screen.findByTestId('listings-unlinked');
  expect(warning.textContent).toContain('2 sản phẩm đang bán');
  expect(warning.textContent).toContain('Bếp Xinh: chưa sản phẩm nào');
  expect(screen.queryByText('Không có sản phẩm nào cần sửa.')).toBeNull();
  click(within(warning).getByRole('button'));
  expect(screen.getAllByTestId('unlinked-listing')).toHaveLength(2);
  type(screen.getByLabelText('Tìm sản phẩm chưa liên kết'), 'noi c');
  click(screen.getByRole('button', { name: 'Liên kết Nồi C với Hàng noi' }));
  await waitFor(() => expect(stock.link).toHaveBeenCalledWith({ shopId: 's1', name: 'Nồi C', variant: '' }, 'noi'));
});

test('listings to change say what to write, and unread shops are ticked off by hand', async () => {
  const l = { shopId: 's1', platformProductId: '1', goodsId: 'chao', variant: '24cm', readAt: '2027-01-01T01:00:00.000Z', sellable: 0, why: 'oversell' as const };
  const { stock, onOpenShop } = open(page({ toChange: [{ ...l, name: 'Chảo A', listed: 5 }, { ...l, platformProductId: null, name: 'Chảo B', listed: null }], unread: ['s1'] }), 'listings');
  const rows = await screen.findAllByTestId('listing-to-change');
  expect((rows[0]).textContent).toContain('Chảo A, 24cm');
  expect(within(rows[0]!).queryByRole('button', { name: /Đã sửa/ })).toBeNull();
  click(within(rows[1]!).getByRole('button', { name: /Đã sửa/ }));
  expect(stock.checked).toHaveBeenCalledWith({ shopId: 's1', name: 'Chảo B', variant: '24cm' }, false);
  click(within(rows[0]!).getByRole('button', { name: /Mở shop/ }));
  expect(onOpenShop).toHaveBeenCalledWith('s1');
});

test('goods that several shops show wrong are one job, with the number to write said once', async () => {
  const l = { shopId: 's1', platformProductId: '1', goodsId: 'chao', name: 'Chảo A', variant: '', listed: 5, readAt: new Date().toISOString(), sellable: 2, why: 'oversell' as const };
  open(page({ toChange: [l, { ...l, goodsId: 'noi', name: 'Nồi A', sellable: 1 }, { ...l, platformProductId: '2', name: 'Chảo B', readAt: '2026-01-05T01:00:00.000Z' }] }), 'listings');
  const [pans, pots] = await screen.findAllByTestId('goods-to-change');
  expect(within(pans!).getAllByTestId('listing-to-change')).toHaveLength(2);
  expect(within(pans!).getAllByText('Hàng chao')).toHaveLength(1);
  // Only the shop that was read long ago says when.
  expect(within(pans!).getAllByText(/đọc ngày/)).toHaveLength(1);
  expect(within(pots!).queryByText(/đọc ngày/)).toBeNull();
});

test('a listing gets up to three goods to choose from; without its size it gets none', async () => {
  const pot = (size: number, over: Partial<StockRow> = {}) => row(`n${size}`, { name: `Nồi ${size} 3đ 304 q.đũa nk`, prices: { si: 350_000 }, ...over });
  const u = { shopId: 's1', name: 'Nồi inox 304 nắp kính 3 đáy (16cm / 18cm)', sku: null, price: 349_000, quantity: 4, orders: 3, lastOrderAt: '' };
  const { stock } = open(page({ rows: [pot(16, { sellable: 6 }), pot(18), row('x16', { name: 'Xửng 16 430' })], unknown: [{ ...u, variant: '16cm' }, { ...u, variant: '' }], unnamed: 5 }), 'links');
  const [sized, unsized] = await screen.findAllByTestId('unknown-listing');
  const first = within(sized!).getByRole('button', { name: /^Liên kết/ });
  expect(sized!.textContent).toContain('N16, còn 6');
  expect(sized!.textContent).not.toContain('N18');
  expect(within(unsized!).queryByRole('button', { name: /^Liên kết/ })).toBeNull();
  expect(unsized!.textContent).toContain('không ghi cỡ');
  expect(screen.getByTestId('unnamed-pieces').textContent).toContain('5 món');
  click(first);
  await waitFor(() => expect(stock.link).toHaveBeenCalledWith({ shopId: 's1', name: u.name, variant: '16cm' }, 'n16'));
});

test('listings that show the very stock of their goods are linked together, once the owner says so, and can be undone', async () => {
  const pan = (id: string, name: string, sellable: number) => row(id, { name, sellable });
  const l = { shopId: 's1', name: 'Chảo inox 304 có nắp kính 20cm / 24cm', sku: null, price: null, sold: 0, soldInAll: 0 };
  const p = page({ openedAt: new Date().toISOString(), rows: [pan('a', 'Chảo 20 304 nk', 12), pan('b', 'Chảo 24 304 nk', 7)], unlinked: [{ ...l, variant: '20cm', listed: 12 }, { ...l, variant: '24cm', listed: 7 }, { ...l, name: 'Chảo inox 304 nắp kính', variant: '24cm', listed: 3 }] });
  const { stock } = open(p, 'links');
  click(await screen.findByTestId('match-find'));
  const dialog = screen.getByTestId('match-dialog');
  expect(within(dialog).getAllByTestId('match-row')).toHaveLength(2);
  expect(stock.linkMany).not.toHaveBeenCalled();
  click(within(dialog).getAllByRole('checkbox')[0]!);
  click(within(dialog).getByRole('button', { name: 'Liên kết 1 sản phẩm' }));
  await waitFor(() => expect(stock.linkMany).toHaveBeenCalledWith([{ shopId: 's1', name: l.name, variant: '20cm', goodsId: 'a' }]));
  click(await screen.findByTestId('match-undo'));
  expect(stock.unlinkMany).toHaveBeenCalledWith([{ shopId: 's1', name: l.name, variant: '20cm' }]);
});

test('days after the start an equal number proves nothing, so the offer is gone', async () => {
  open(page({ openedAt: '2026-01-01T00:00:00.000Z', unlinked: [{ shopId: 's1', name: 'Vá', variant: '', sku: null, price: null, listed: 5, sold: 0, soldInAll: 0 }] }), 'links');
  await screen.findByTestId('unlinked-listing');
  expect(screen.queryByTestId('match-find')).toBeNull();
});

test('an unknown listing is linked to goods found by name; an unclear order is settled', async () => {
  const { stock } = open(page({ unknown: [{ shopId: 's1', name: 'Chảo lạ', variant: '', sku: null, price: null, quantity: 4, orders: 3, lastOrderAt: '' }], toCheck: [{ shopId: 's1', platformOrderId: 'A1', createdAt: '2027-01-01T01:00:00.000Z', items: [{ goodsId: 'chao', quantity: 1 }] }] }), 'links');
  const listing = await screen.findByTestId('unknown-listing');
  expect(within(listing).queryByRole('combobox')).toBeNull();
  click(within(listing).getByRole('button', { name: /mã .*cho Chảo lạ$/i }));
  const finder = within(listing).getByRole('combobox', { name: 'Mã hàng của Chảo lạ' });
  type(finder, 'noi');
  fireEvent.keyDown(finder, { key: 'Enter' });
  expect(stock.link).toHaveBeenCalledWith({ shopId: 's1', name: 'Chảo lạ', variant: '' }, 'noi');
  click(screen.getByRole('button', { name: 'Đã gửi đi' }));
  expect(stock.decide).toHaveBeenCalledWith('s1', 'A1', 'left');
});

test('Liên kết says how far each shop is, and nothing once every shop is done', async () => {
  const two = [...shops, { id: 's2', platform: 'tiktok', displayName: 'Bếp Hai' }] as Shop[];
  const linked = [{ shopId: 's1', onSale: 8, linked: 2, soldUnlinked: 3 }, { shopId: 's2', onSale: null, linked: 5, soldUnlinked: 0 }];
  const show = (p: StockPage) => render(<LinksPage page={p} shops={two} />, { wrapper: ToastProvider });
  show(page({ linked }));
  const rows = screen.getAllByTestId('linked-share').map((r) => r.textContent);
  expect(rows[0]).toContain('2 trên 8 (25%)');
  expect(rows[0]).toContain('3 sản phẩm đã bán mà chưa liên kết');
  expect(rows[1]).toContain('Chưa đọc được sản phẩm của shop, đã liên kết 5');
  cleanup();
  show(page({ linked: [{ shopId: 's1', onSale: 8, linked: 8, soldUnlinked: 0 }] }));
  expect(screen.queryByTestId('linked-share')).toBeNull();
});
