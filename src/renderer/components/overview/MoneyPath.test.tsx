// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { OverviewReport } from '../../../core/stats/overview';
import { UNKNOWN_SOURCES, type FinanceFigures } from '../../../core/stats/sources';
import { MoneyPath } from './MoneyPath';
import { emptyReport, finance } from './test-helpers';

afterEach(cleanup);

const totals = { revenue: 100_000_000, orders: 412, averageOrder: 242_718, units: 538, cancelled: 21, returned: 12 };
function show(f: FinanceFigures | null, over: Partial<OverviewReport> = {}, everything = true) {
  const onOpenMoney = vi.fn();
  render(<MoneyPath report={emptyReport(undefined, { totals, finance: f, ...over })} everything={everything} onOpenMoney={onOpenMoney} />);
  return onOpenMoney;
}
const text = (id: string) => screen.getByTestId(id).textContent;
const segments = () => screen.getAllByTestId(/^money-bar-/).map((s) => s.getAttribute('data-testid')!.replace('money-bar-', ''));

test('profit: the sentence, the bar from cost to profit, and figures that make the whole', () => {
  show(finance({ received: 71_300_000 }), { previousFinance: finance({ net: 20_000_000 }) });
  expect(text('money-title')).toBe('Cứ 100.000 ₫ bán ra, bạn giữ lại 25.000 ₫');
  expect(segments()).toEqual(['goods', 'fees', 'ads', 'operating', 'net']);
  const bar = (part: string) => screen.getByTestId(`money-bar-${part}`).style;
  expect([bar('goods').marginLeft, bar('goods').width]).toEqual(['0%', '54%']);
  // Each step starts where the one before it ends, so what is kept is what is left.
  expect([bar('fees').marginLeft, bar('fees').width]).toEqual(['54%', '11%']);
  expect([bar('net').marginLeft, bar('net').width]).toEqual(['75%', '25%']);
  expect(text('money-goods')).toBe('Giá vốn54.000.000 ₫54% doanh thu');
  expect(text('money-fees')).toBe('Phí sàn11.000.000 ₫11%');
  expect(text('money-net')).toBe('Lãi ròng25.000.000 ₫Tăng 25%');
  expect(text('money-readout')).toBe('Sàn đã trả 71.300.000 ₫');
  expect(screen.queryByTestId('money-notes')).toBeNull();
});

test('money given back and fees kept on returned orders are a part of their own, only when there are any', () => {
  show(finance({ refunds: 1_200_000, returnedFees: 800_000, net: 23_000_000 }));
  expect(segments()).toEqual(['goods', 'fees', 'returns', 'ads', 'operating', 'net']);
  expect(text('money-returns')).toBe('Hoàn, trả hàng2.000.000 ₫2%');
  fireEvent.mouseEnter(screen.getByTestId('money-bar-returns'));
  expect(text('money-readout')).toBe('Hoàn, trả hàng: 2.000.000 ₫, 2% doanh thu (hoàn cho khách 1,2 tr, sàn trừ ở đơn hủy và đơn trả 800k)');
  cleanup();
  show(finance());
  expect(screen.queryByTestId('money-returns')).toBeNull();
});

test('loss: said in words, and the bar holds costs only', () => {
  show(finance({ goods: 80_000_000, ads: 20_000_000, net: -15_000_000 }));
  expect(text('money-title')).toBe('Cứ 100.000 ₫ bán ra, bạn lỗ 15.000 ₫');
  expect(screen.getByTestId('money-title').className).toContain('lacquer');
  expect(segments()).toEqual(['goods', 'fees', 'ads', 'operating']);
  expect(text('money-net')).toBe('Lỗ15.000.000 ₫15%');
});

test('estimated fees wear ≈ and say for how many orders', () => {
  show(finance({ feesEstimated: 4_000_000, ordersEstimated: 96 }));
  expect(text('money-fees')).toContain('≈ 11.000.000 ₫');
  expect(text('money-notes')).toBe('Phí của 96 đơn sàn chưa trả tiền là ước tính theo tỷ lệ 90 ngày qua.');
});

test('orders left out are counted, each with the way to fix it, and shares are of what is covered', () => {
  const open = show(finance({ sales: 110_000_000, ordersWithoutCost: 14, salesWithoutCost: 7_000_000, ordersWithoutFees: 5, salesWithoutFees: 3_000_000 }));
  expect(text('money-notes')).toContain('Chưa tính 14 đơn chưa có giá vốn (7 tr).');
  expect(text('money-notes')).toContain('Chưa tính 5 đơn chưa rõ phí sàn (3 tr).');
  // Chi phí and So các sàn speak of all sales, so these shares say they are of a part.
  expect(text('money-goods')).toBe('Giá vốn54.000.000 ₫54% doanh thu đã tính');
  fireEvent.mouseEnter(screen.getByTestId('money-bar-ads'));
  expect(text('money-readout')).toBe('Quảng cáo: 6.000.000 ₫, 6% doanh thu đã tính');
  fireEvent.click(screen.getByRole('button', { name: 'Điền giá vốn' }));
  fireEvent.click(screen.getByRole('button', { name: 'Nhập file từ sàn' }));
  expect(open.mock.calls).toEqual([['costPrices'], ['imports']]);
});

test('ads nobody entered are not 0: profit is shown with a word beside it, and not compared with a period that had them', () => {
  const open = show(finance({ ads: null, net: 31_000_000, gaps: ['ads'] }), { previousFinance: finance({ net: 20_000_000 }) });
  expect(text('money-ads')).toBe('Quảng cáoChưa nhập');
  expect(segments()).not.toContain('ads');
  expect(text('money-net')).toBe('Lãi ròng31.000.000 ₫31%');
  expect(text('money-notes')).toContain('Chưa trừ chi phí quảng cáo, vì chưa nhập.');
  fireEvent.click(screen.getByRole('button', { name: 'Nhập chi phí' }));
  expect(open.mock.calls).toEqual([['costs']]);
});

test('ads entered as 0 are none, not missing', () => {
  show(finance({ ads: 0, net: 31_000_000 }));
  expect(text('money-ads')).toBe('Quảng cáo0 ₫0%');
  expect(screen.queryByTestId('money-notes')).toBeNull();
});

test('under a filter, shared costs are left out and it says how much', () => {
  show(finance({ sharedLeftOut: 7_000_000 }), {}, false);
  expect(text('money-notes')).toBe('Chưa trừ 7.000.000 ₫ chi phí dùng chung với sàn hoặc shop khác.');
});

test('with everything shown, costs of shops whose orders are not read are named too', () => {
  show(finance({ sharedLeftOut: 7_000_000 }));
  expect(text('money-notes')).toBe('Chưa trừ 7.000.000 ₫ chi phí của shop mà ShopDesk chưa đọc được đơn.');
});

test('just short of what profit needs is not rounded up to it', () => {
  show(finance({ net: null, coveredSales: 79_600_000, gaps: ['goods'] }));
  expect(text('money-unknown')).toContain('Mới đủ số liệu cho 79% doanh thu');
});

test('no profit while orders are read only part of the way: it says until when', () => {
  const open = show(finance({ net: null }), { readUntil: '2026-12-18T03:00:00.000Z' });
  expect(text('money-unknown')).toContain('Chưa tính được lãi, vì ShopDesk mới đọc đơn đến 18/12.');
  fireEvent.click(screen.getByRole('button', { name: 'Nhập file từ sàn' }));
  expect(open.mock.calls).toEqual([['imports']]);
});

test('the bar is read by pointing and with the arrow keys', () => {
  show(finance({ feeParts: { commission: 6_000_000, tax: 1_500_000, paymentFee: 2_500_000, otherFee: 100_000 } }));
  const path = screen.getByTestId('money-path');
  fireEvent.mouseEnter(screen.getByTestId('money-bar-fees'));
  expect(text('money-readout')).toBe('Phí sàn: 11.000.000 ₫, 11% doanh thu (hoa hồng 6 tr, thanh toán 2,5 tr)');
  fireEvent.keyDown(path, { key: 'Escape' });
  expect(text('money-readout')).toBe('');
  fireEvent.keyDown(path, { key: 'ArrowRight' });
  expect(text('money-readout')).toBe('Giá vốn: 54.000.000 ₫, 54% doanh thu');
  for (let i = 0; i < 9; i++) fireEvent.keyDown(path, { key: 'ArrowRight' });
  expect(text('money-readout')).toBe('Lãi ròng: 25.000.000 ₫, 25% doanh thu');
});

test('not enough known: a sentence and links, never an empty bar', () => {
  const unknown = UNKNOWN_SOURCES.finance.figures({ from: 0, to: 1, shopIds: [], everything: true });
  const open = show(unknown);
  expect(screen.queryByTestId('money-bar')).toBeNull();
  expect(text('money-unknown')).toContain('Chưa tính được lãi, vì nhiều đơn chưa có giá vốn và chưa rõ phí sàn.');
  expect(text('money-unknown')).not.toMatch(/\d/);
  fireEvent.click(screen.getByRole('button', { name: 'Điền giá vốn' }));
  expect(open.mock.calls).toEqual([['costPrices']]);
  cleanup();

  show(finance({ net: null, gross: null, coveredSales: 45_000_000, gaps: ['goods'], received: 9_000_000 }));
  expect(text('money-unknown')).toContain('vì nhiều đơn chưa có giá vốn. Mới đủ số liệu cho 45% doanh thu.');
  expect(text('money-unknown')).toContain('Sàn đã trả 9.000.000 ₫');
  expect(within(screen.getByTestId('money-unknown')).getAllByRole('button')).toHaveLength(1);
});

test("what is missing is the orders themselves", () => {
  show(finance({ net: null }), { completeFrom: '2026-10-30T00:00:00.000Z' });
  expect(text('money-unknown')).toContain('ShopDesk mới có đủ đơn từ 30/10.');
  cleanup();
  show(null);
  expect(text('money-unknown')).toContain('ShopDesk chưa đọc được đơn hàng nào.');
});

test('nothing sold: no share of nothing', () => {
  const none = { ...totals, revenue: 0, orders: 0, averageOrder: null, units: 0 };
  show(finance({ sales: 0, coveredSales: 0, goods: 0, fees: 0, ads: 200_000, operating: 1_000_000, net: -1_200_000 }), { totals: none });
  expect(text('money-unknown')).toContain('Chưa bán được đơn nào, chi phí đã hết 1.200.000 ₫.');
  cleanup();
  show(finance({ sales: 0, coveredSales: 0, ads: null, operating: null, net: null }), { totals: none });
  expect(text('money-unknown')).toContain('Chưa bán được đơn nào nên chưa có lãi để tính.');
});
