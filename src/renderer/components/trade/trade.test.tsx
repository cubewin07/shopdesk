// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Sale } from '../../../core/store-sales/types';
import type { StockPage, StockRow } from '../../../core/stock/stock-page';
import type { Party, Purchase } from '../../../core/trade/types';
import type { CashApi, TradeApi } from '../../../shared/trade';
import { CashPage, cashSpan } from '../money/CashPage';
import { CountsPage, readPasted } from '../stock/CountsPage';
import { ReturnsPage } from '../stock/ReturnsPage';
import { SaleDrawer } from '../store/SaleDrawer';
import { ToastProvider } from '../ui/Toast';
import { PurchasesView } from './PurchasesView';
import { WholesaleView } from './WholesaleView';

afterEach(cleanup);
const click = (el: HTMLElement) => fireEvent.click(el);
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

const row = (id: string, over: Partial<StockRow> = {}): StockRow => ({ id, sku: id.toUpperCase(), barcode: null, name: `Hàng ${id}`, unit: 'Cái', minStock: null, active: true, parts: [], onHand: 9, held: 2, sellable: 7, sold: 14, daysLeft: 14, low: false, prices: { le: 100_000, si: 80_000 }, listings: 0, ...over });
const stockPage: StockPage = { openedAt: '2026-12-31T14:00:00.000Z', rows: [row('chao'), row('noi')], priceLists: [{ id: 'le', name: 'Giá lẻ' }, { id: 'si', name: 'Giá sỉ' }], toChange: [], unread: [], blind: [], unlinked: [], unknown: [], linked: [], unnamed: 0, toCheck: [] };
const party = (kind: Party['kind'], over: Partial<Party> = {}): Party => ({ id: `${kind}1`, kind, code: 'X1', name: kind === 'supplier' ? 'Xưởng Nhôm' : 'Đại lý Hà', phone: '', address: '', note: '', priceListId: null, active: true, debt: 500_000, lastAt: null, ...over });
const bought: Purchase = { id: 'NH0001', supplierId: 'supplier1', status: 'received', lines: [{ goodsId: 'chao', quantity: 5, price: 60_000, returned: 1 }], discount: 0, extraCost: 0, note: '', createdAt: '2027-01-01T01:00:00.000Z', receivedAt: '2027-01-01T01:00:00.000Z', total: 300_000 };
const sale: Sale = { id: 'CH0001', customerId: 'customer1', customer: 'Đại lý Hà', items: [{ name: 'Hàng chao', sku: 'CHAO', quantity: 2, price: 80_000 }], discount: 0, vat: 12_800, paid: 0, payment: 'transfer', soldAt: '2027-01-01T01:00:00.000Z', total: 172_800, cancelled: false, undelivered: true };

function setUp(over: { trade?: Partial<TradeApi>; stock?: Partial<StockPage>; cash?: Partial<CashApi> } = {}) {
  const trade = {
    parties: vi.fn(async (kind: Party['kind']) => [party(kind, kind === 'customer' ? { priceListId: 'si' } : {})]),
    entries: vi.fn(async () => []), saveParty: vi.fn(async () => 'new'), pay: vi.fn(async () => {}), setDebt: vi.fn(async () => {}),
    purchases: vi.fn(async () => [bought]), savePurchase: vi.fn(async () => 'NH0002'), receive: vi.fn(async () => {}), giveBack: vi.fn(async () => {}), cancelPurchase: vi.fn(async () => {}),
    sales: vi.fn(async () => []), slip: vi.fn(async () => {}), counts: vi.fn(async () => []), startCount: vi.fn(async () => 'KK0001'), putCount: vi.fn(async () => {}), finishCount: vi.fn(async () => 1), dropCount: vi.fn(async () => {}),
    returns: vi.fn(async () => ({ waiting: [], received: [], figures: { away: 1, saidBack: 2, received: 3, lost: 4 } })), findReturn: vi.fn(async () => null), receiveReturn: vi.fn(async () => {}), ...over.trade,
  };
  const store = { sale: vi.fn(async () => sale), record: vi.fn(async () => sale), change: vi.fn(async (_id: string, s: object) => ({ ...sale, ...s })), cancel: vi.fn() };
  const cash = { page: vi.fn(async () => ({ balances: { cash: null, bank: 1_000_000 }, in: 0, out: 0, entries: [] })), add: vi.fn(async () => {}), move: vi.fn(async () => {}), count: vi.fn(async () => 0), undo: vi.fn(async () => {}), ...over.cash };
  window.shopdesk = { trade, store, cash, stock: { page: async () => ({ ...stockPage, ...over.stock }) }, onEvent: () => () => {} } as unknown as Window['shopdesk'];
  return { trade, store, cash };
}
const show = (ui: React.ReactNode) => render(ui, { wrapper: ToastProvider });

test('purchases wait for the stock to be opened', async () => {
  setUp({ stock: { openedAt: null } });
  const onOpenStock = vi.fn();
  show(<PurchasesView onOpenStock={onOpenStock} />);
  click(within(await screen.findByTestId('needs-stock')).getByRole('button'));
  expect(onOpenStock).toHaveBeenCalledOnce();
});

test('a purchase starts from the last price and is saved as a draft', async () => {
  const { trade } = setUp();
  show(<PurchasesView onOpenStock={() => {}} />);
  click(await screen.findByTestId('purchase-add'));
  const d = within(screen.getByTestId('purchase-dialog'));
  click(d.getByRole('button', { name: 'Lưu phiếu' }));
  expect((await d.findAllByRole('alert')).map((a) => a.textContent)).toEqual(['Chọn nhà cung cấp.', 'Thêm ít nhất một mã hàng.']);
  type(d.getByRole('combobox', { name: 'Nhà cung cấp' }), 'supplier1');
  const finder = d.getByRole('combobox', { name: 'Thêm hàng' });
  for (let i = 0; i < 2; i++) {
    type(finder, 'CHAO');
    fireEvent.keyDown(finder, { key: 'Enter' });
  }
  expect((d.getByRole('textbox', { name: 'Giá Hàng chao' }) as HTMLInputElement).value).toBe('60.000');
  type(d.getByLabelText('Giảm giá'), '20k');
  expect(d.getByTestId('purchase-total').textContent).toContain('100.000');
  click(d.getByRole('button', { name: 'Lưu phiếu' }));
  await waitFor(() => expect(trade.savePurchase).toHaveBeenCalledWith({ supplierId: 'supplier1', lines: [{ goodsId: 'chao', quantity: 2, price: 60_000 }], discount: 20_000, extraCost: 0, note: '' }, undefined));
});

test('a draft is received with a part payment; goods bought can go back, not more than are left', async () => {
  const { trade } = setUp({ trade: { purchases: async () => [{ ...bought, id: 'NH0002', status: 'draft' }, bought] } });
  show(<PurchasesView onOpenStock={() => {}} />);
  click(await screen.findByRole('button', { name: 'NH0002' }));
  click(screen.getByRole('button', { name: 'Nhập kho' }));
  const r = within(screen.getByTestId('receive-dialog'));
  type(r.getByLabelText('Trả ngay'), '100k');
  click(r.getByRole('radio', { name: 'Tiền mặt' }));
  click(r.getByRole('button', { name: 'Nhập kho' }));
  await waitFor(() => expect(trade.receive).toHaveBeenCalledWith('NH0002', { account: 'cash', amount: 100_000 }));
  cleanup();

  show(<PurchasesView onOpenStock={() => {}} />);
  click(await screen.findByRole('button', { name: 'NH0001' }));
  click(screen.getByRole('button', { name: 'Trả hàng' }));
  const b = within(screen.getByTestId('give-back-dialog'));
  const n = b.getByLabelText('Số trả lại của Hàng chao');
  type(n, '5');
  click(b.getByRole('button', { name: 'Trả hàng' }));
  expect((await b.findByRole('alert')).textContent).toContain('không quá số đã nhập');
  type(n, '4');
  click(b.getByRole('button', { name: 'Trả hàng' }));
  await waitFor(() => expect(trade.giveBack).toHaveBeenCalledWith('NH0001', [{ goodsId: 'chao', quantity: 4 }]));
});

test('a supplier is paid what is owed unless another amount is typed', async () => {
  const { trade } = setUp();
  show(<PurchasesView onOpenStock={() => {}} />);
  click(await screen.findByRole('radio', { name: 'Nhà cung cấp' }));
  click(await screen.findByRole('button', { name: /Xưởng Nhôm/ }));
  click(screen.getByRole('button', { name: 'Trả tiền' }));
  const d = within(screen.getByTestId('pay-dialog'));
  click(d.getByRole('button', { name: 'Trả tiền' }));
  await waitFor(() => expect(trade.pay).toHaveBeenCalledWith('supplier1', { account: 'bank', amount: 500_000 }, ''));
});

test('a wholesale sale takes the customer’s price list, VAT and what is paid now', async () => {
  const { store } = setUp();
  show(<WholesaleView onOpenStock={() => {}} />);
  click(await screen.findByTestId('wholesale-add'));
  const d = within(await screen.findByTestId('wholesale-dialog'));
  type(d.getByRole('combobox', { name: 'Khách hàng' }), 'customer1');
  const finder = d.getByRole('combobox', { name: 'Thêm hàng' });
  type(finder, 'CHAO');
  fireEvent.keyDown(finder, { key: 'Enter' });
  type(d.getByRole('textbox', { name: 'Số lượng Hàng chao' }), '10');
  expect(d.getByText('Hàng chao: chỉ còn 7 có thể bán.')).toBeTruthy();
  type(d.getByRole('combobox', { name: 'Thuế VAT' }), '8');
  type(d.getByLabelText('Khách trả ngay'), '900k');
  click(d.getByRole('button', { name: 'Lưu' }));
  expect((await d.findByText('Nhiều hơn tổng đơn.'))).toBeTruthy();
  type(d.getByLabelText('Khách trả ngay'), '100k');
  expect(d.getByTestId('wholesale-total').textContent).toContain('ghi nợ 764.000');
  click(d.getByRole('button', { name: 'Lưu' }));
  await waitFor(() => expect(store.record).toHaveBeenCalledWith(expect.objectContaining({ items: [{ name: 'Hàng chao', sku: 'CHAO', quantity: 10, price: 80_000 }], vat: 64_000, paid: 100_000, customerId: 'customer1', payment: 'transfer', undelivered: false })));
});

test('a wholesale sale opened from Đơn hàng keeps its customer, tax and debt when it is corrected or delivered', async () => {
  const { store, trade } = setUp();
  show(<SaleDrawer id="CH0001" onClose={() => {}} />);
  click(await screen.findByRole('button', { name: 'In phiếu giao' }));
  expect(trade.slip).toHaveBeenCalledWith('CH0001');
  click(screen.getByRole('button', { name: 'Sửa đơn' }));
  const d = within(await screen.findByTestId('wholesale-dialog'));
  type(d.getByLabelText('Ghi chú'), 'giao sáng');
  click(d.getByRole('button', { name: 'Lưu' }));
  await waitFor(() => expect(store.change).toHaveBeenCalledWith('CH0001', expect.objectContaining({ customerId: 'customer1', vat: 12_800, paid: 0, undelivered: true, note: 'giao sáng', soldAt: sale.soldAt })));
  click(await screen.findByRole('button', { name: 'Đã giao hàng' }));
  await waitFor(() => expect(store.change).toHaveBeenLastCalledWith('CH0001', expect.objectContaining({ customerId: 'customer1', vat: 12_800, undelivered: false })));
});

test('the cash book opens an account, and money out is written as such', async () => {
  const { cash } = setUp();
  show(<CashPage shops={[]} onOpenSection={() => {}} />);
  click(await screen.findByRole('button', { name: 'Nhập số đang có' }));
  const open = within(screen.getByTestId('cash-dialog'));
  type(open.getByLabelText('Đang có'), '2tr');
  click(open.getByRole('button', { name: 'Lưu' }));
  await waitFor(() => expect(cash.count).toHaveBeenCalledWith('cash', 2_000_000, ''));
  await waitFor(() => expect(screen.queryByTestId('cash-dialog')).toBeNull());
  click(screen.getByRole('button', { name: 'Chi khác' }));
  const out = within(screen.getByTestId('cash-dialog'));
  type(out.getByLabelText('Số tiền'), '50k');
  click(out.getByRole('button', { name: 'Lưu' }));
  expect((await out.findByRole('alert')).textContent).toBe('Ghi khoản này là gì.');
  type(out.getByLabelText(/^Để làm gì/), 'băng keo');
  click(out.getByRole('button', { name: 'Lưu' }));
  await waitFor(() => expect(cash.add).toHaveBeenCalledWith({ account: 'cash', amount: -50_000, note: 'băng keo' }));
});

test('cash periods begin at midnight in Vietnam', () => {
  expect(cashSpan('this_month', '2026-12-30')).toEqual(['2026-11-30T17:00:00.000Z', '2026-12-31T17:00:00.000Z']);
  expect(cashSpan('last_month', '2027-01-02')).toEqual(['2026-11-30T17:00:00.000Z', '2026-12-31T17:00:00.000Z']);
  expect(cashSpan('year', '2027-01-02')).toEqual(['2026-12-31T17:00:00.000Z', '2027-12-31T17:00:00.000Z']);
});

test('each scan counts one more, and a pasted sheet says what it couldn’t read', async () => {
  const { trade } = setUp({ trade: { counts: async () => [{ id: 'KK0001', note: '', createdAt: '', doneAt: null, lines: [{ goodsId: 'chao', counted: 4, expected: 9 }] }] } });
  show(<CountsPage page={stockPage} />);
  const finder = await screen.findByRole('combobox', { name: 'Thêm hàng đã đếm' });
  type(finder, 'CHAO');
  fireEvent.keyDown(finder, { key: 'Enter' });
  await waitFor(() => expect(trade.putCount).toHaveBeenCalledWith('KK0001', 'chao', 5));
  expect(screen.getByTestId('count-row').textContent).toContain('−5');
  expect(readPasted('chao\t12\nNOI; 3\nLA 4\nchao', stockPage.rows)).toEqual({ found: [{ goodsId: 'chao', counted: 12 }, { goodsId: 'noi', counted: 3 }], missed: ['LA 4', 'chao'] });
});

test('a parcel comes back whole with one press, or piece by piece', async () => {
  const { trade } = setUp({ trade: { returns: async () => ({ waiting: [{ shopId: 's1', platformOrderId: 'A1', status: 'cancelled', updatedAt: '', counted: false, backAt: '2026-12-28T03:00:00.000Z', lines: [{ goodsId: 'chao', quantity: 3 }] }], received: [], figures: { away: 1, saidBack: 2, received: 3, lost: 4 } }) } });
  show(<ReturnsPage page={stockPage} shops={[]} />);
  const allGood = (await screen.findByRole('button', { name: 'Về đủ, bán lại được' }));
  expect(screen.getByTestId('return-waiting').textContent).toContain('Sàn báo hàng về ngày 28/12');
  expect(screen.getByTestId('return-figures').textContent).toBe('Chưa về tới shop1Sàn báo đã về, shop chưa nhận2Đã nhận trong 30 ngày3Hỏng hoặc thiếu trong 30 ngày4');
  click(allGood);
  await waitFor(() => expect(trade.receiveReturn).toHaveBeenCalledWith('s1', 'A1', [{ goodsId: 'chao', sellable: 3, damaged: 0, missing: 0 }], ''));
  click(screen.getByRole('button', { name: 'Hỏng hoặc thiếu' }));
  const d = within(screen.getByTestId('return-dialog'));
  const save = d.getByRole('button', { name: 'Nhận hàng' }) as HTMLButtonElement;
  type(d.getByLabelText('Hỏng: Hàng chao'), '4');
  expect(save.disabled).toBe(true);
  type(d.getByLabelText('Hỏng: Hàng chao'), '1');
  type(d.getByLabelText('Thiếu: Hàng chao'), '1');
  click(save);
  await waitFor(() => expect(trade.receiveReturn).toHaveBeenLastCalledWith('s1', 'A1', [{ goodsId: 'chao', sellable: 1, damaged: 1, missing: 1 }], ''));
});
