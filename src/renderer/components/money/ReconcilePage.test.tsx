// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { PayoutRow, ReconciledOrder, ReconcileQuery, ReconcileReport } from '../../../core/reconcile/reconcile';
import type { ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider, ToastSlot } from '../ui/Toast';
import { ReconcilePage } from './ReconcilePage';

const shops = [
  { id: 's1', platform: 'shopee', displayName: 'Gia Dụng Hà' },
  { id: 's2', platform: 'tiktok', displayName: 'Bếp Hà' },
] as Shop[];
const order = (over: Partial<ReconciledOrder>): ReconciledOrder => ({
  shopId: 's1', platformOrderId: 'A1', status: 'completed', placedAt: '2026-12-05T03:00:00.000Z', settledAt: '2026-12-12T03:00:00.000Z',
  result: 'match', missing: null, sales: 500_000, refund: null, fees: 60_000, unstated: [], expected: 440_000, paid: 440_000, difference: 0, part: null, dueAt: Date.parse('2026-12-19T03:00:00.000Z'), ...over,
});
const payout = (over: Partial<PayoutRow>): PayoutRow => ({ id: 'p1', shopId: 's1', ref: 'P1', paidAt: '2026-12-12T03:00:00.000Z', amount: 440_000, state: 'choose', bank: null, matchedBy: null, orders: 1, linesNet: 440_000, ...over });
const none: ReconcileReport = {
  rules: { tolerance: 1_000, overdueDays: 14 }, shopsWithoutFile: [], noFile: false, hasStatement: true,
  counts: { differs: 0, overdue: 0, unknown: 0, waiting: 0, match: 0 }, orders: { differs: [], overdue: [], unknown: [], waiting: [], match: [] },
  totals: { short: 0, over: 0, overdue: 0, overdueWithoutTotal: 0 }, earlierProblems: 0, fees: [], payouts: [], adjustments: [], moneyIn: { entries: [], count: 0, total: 0 }, history: [],
};
const short = order({ platformOrderId: 'SHORT', result: 'differs', paid: 380_000, difference: -60_000, part: 'deductions' });
const late = order({ platformOrderId: 'LATE', result: 'overdue', paid: null, expected: null, difference: null, settledAt: null });

let report: ReconcileReport;
const api = {
  get: vi.fn(async (_q: ReconcileQuery) => report),
  order: vi.fn(async () => [{ shopId: 's1', platformOrderId: 'SHORT', payoutRef: 'P1', settledAt: '2026-12-12T03:00:00.000Z', gross: 500_000, refund: null, fees: { commission: 60_000 }, net: 380_000 }]),
  payout: vi.fn(async () => []),
  bankChoices: vi.fn(async () => [{ id: 'b1', bookedAt: '2026-12-13T03:00:00.000Z', amount: 440_000, description: 'SHOPEE CK', fits: true }]),
  match: vi.fn(async (): Promise<{ ok: true } | { ok: false; error: 'entry_taken' }> => ({ ok: true })),
  undo: vi.fn(async () => {}),
  setRules: vi.fn(async (_rules: unknown) => {}),
};
const onOpenSection = vi.fn();
const show = () =>
  render(
    <ToastProvider>
      <ReconcilePage shops={shops} onOpenSection={onOpenSection} />
      <ToastSlot />
    </ToastProvider>,
  );

beforeEach(() => {
  report = none;
  api.get.mockImplementation(async () => report);
  api.setRules.mockImplementation(async () => {});
  window.shopdesk = { reconcile: api, onEvent: () => () => {} } as unknown as ShopDeskApi;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test('without a payout file it says what it needs, links to Nhập file, and shows no figures', async () => {
  report = { ...none, noFile: true, hasStatement: false, shopsWithoutFile: ['s1', 's2'] };
  show();
  expect((await screen.findByTestId('reconcile-needs-file')).textContent).toContain('ShopDesk cần file tiền sàn trả');
  expect(screen.queryByTestId('reconcile-headline')).toBeNull();
  expect(screen.queryByTestId('reconcile-period')).toBeNull();
  fireEvent.click(screen.getByTestId('reconcile-to-imports'));
  expect(onOpenSection).toHaveBeenCalledWith('imports');
});

test('what is wrong comes first, largest first, and opens to its settlements', async () => {
  report = { ...none, counts: { ...none.counts, differs: 1, overdue: 1 }, orders: { ...none.orders, differs: [short], overdue: [late] }, totals: { short: 60_000, over: 0, overdue: 500_000, overdueWithoutTotal: 0 } };
  show();
  expect((await screen.findByTestId('reconcile-headline')).textContent).toBe('Có 2 đơn cần xem lại với sàn');
  const rows = within(screen.getByTestId('reconcile-orders')).getAllByRole('listitem');
  expect(rows[0]!.textContent).toContain('LATE');
  expect(rows[0]!.textContent).toContain('Chưa trả 500.000');
  expect(rows[1]!.textContent).toContain('Lệch. Sàn trừ nhiều hơn');
  expect(rows[1]!.textContent).toContain('Thiếu 60.000');
  fireEvent.click(within(rows[1]!).getByRole('button'));
  const sheet = await screen.findByTestId('reconcile-order-sheet');
  await within(sheet).findByText(/lần trả P1/);
  expect(sheet.textContent).toContain('Đáng lẽ nhận');
  expect(sheet.textContent).toContain('440.000');
});

test('where the data cannot decide it never reads as a match, and says what is missing', async () => {
  report = { ...none, counts: { ...none.counts, unknown: 2 }, orders: { ...none.orders, unknown: [order({ platformOrderId: 'U1', result: 'unknown', missing: 'fees', unstated: ['tax', 'affiliate'], difference: -20_000 }), order({ platformOrderId: 'U2', result: 'unknown', missing: 'order', status: null })] } };
  show();
  expect((await screen.findByTestId('reconcile-headline')).textContent).toContain('2 đơn chưa đủ dữ liệu');
  fireEvent.click(screen.getByRole('radio', { name: /Chưa đủ dữ liệu 2/ }));
  expect(screen.getByTestId('reconcile-order-U1').textContent).toContain('File không ghi: thuế sàn giữ lại, hoa hồng tiếp thị liên kết');
  expect(screen.getByTestId('reconcile-order-U2').textContent).toContain('ShopDesk chưa có đơn này');
});

test('period and platform go with the question', async () => {
  show();
  await screen.findByTestId('reconcile-headline');
  fireEvent.click(screen.getByRole('radio', { name: 'Tháng trước' }));
  fireEvent.change(screen.getByTestId('reconcile-scope'), { target: { value: 'shop:s2' } });
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith({ period: { kind: 'last_month' }, shopId: 's2' }));
});

test('a payout is matched by hand, and undone', async () => {
  report = { ...none, payouts: [payout({})] };
  show();
  fireEvent.click(within(await screen.findByTestId('payout-P1')).getByRole('button'));
  fireEvent.click(await screen.findByRole('button', { name: /Ghép với SHOPEE CK, 440\.000/ }));
  await waitFor(() => expect(api.match).toHaveBeenCalledWith('p1', 'b1'));
  report = { ...none, payouts: [payout({ state: 'matched', matchedBy: 'manual', bank: { id: 'b1', bookedAt: '2026-12-13T03:00:00.000Z', amount: 440_000, description: 'SHOPEE CK' } })] };
  // The page asks again after the match.
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  cleanup();
  show();
  fireEvent.click(within(await screen.findByTestId('payout-P1')).getByRole('button'));
  fireEvent.click(await screen.findByTestId('payout-undo'));
  await waitFor(() => expect(api.undo).toHaveBeenCalledWith('p1'));
});

test('a match that is refused says why', async () => {
  report = { ...none, payouts: [payout({})] };
  api.match.mockResolvedValueOnce({ ok: false, error: 'entry_taken' });
  show();
  fireEvent.click(within(await screen.findByTestId('payout-P1')).getByRole('button'));
  fireEvent.click(await screen.findByRole('button', { name: /Ghép với/ }));
  expect(await screen.findByText('Khoản tiền này đã ghép với lần trả khác.')).toBeTruthy();
});

test('the rules are changed where they are used, and nonsense is refused', async () => {
  show();
  const days = await screen.findByTestId('rule-overdueDays');
  fireEvent.change(days, { target: { value: '0' } });
  fireEvent.blur(days);
  expect((await screen.findByRole('alert')).textContent).toContain('từ 1 đến 90');
  expect(api.setRules).not.toHaveBeenCalled();
  fireEvent.change(days, { target: { value: '21' } });
  fireEvent.keyDown(days, { key: 'Enter' });
  await waitFor(() => expect(api.setRules).toHaveBeenCalledWith({ tolerance: 1_000, overdueDays: 21 }));
  const tolerance = screen.getByTestId('rule-tolerance') as HTMLInputElement;
  expect(tolerance.value).toBe('1.000');
  for (const bad of ['', '-5', '1,5', '2.000.000']) {
    fireEvent.change(tolerance, { target: { value: bad } });
    fireEvent.blur(tolerance);
    expect((await screen.findByRole('alert')).textContent).toContain('1.000.000');
  }
  expect(api.setRules).toHaveBeenCalledTimes(1);
  fireEvent.change(tolerance, { target: { value: '5.000' } });
  fireEvent.blur(tolerance);
  await waitFor(() => expect(api.setRules).toHaveBeenLastCalledWith({ tolerance: 5_000, overdueDays: 21 }));
});

test('problems from before the period are not hidden', async () => {
  report = { ...none, earlierProblems: 3 };
  show();
  expect(await screen.findByText(/còn 3 đơn lệch hoặc quá hạn/)).toBeTruthy();
  fireEvent.click(screen.getByTestId('reconcile-earlier'));
  await waitFor(() => expect(api.get.mock.lastCall![0].period.kind).toBe('custom'));
});

test('without a bank statement, what reached the bank is not known, and not 0 ₫', async () => {
  const history = [{ platform: 'shopee' as const, month: '2026-12', settled: 440_000, transferred: 440_000, payouts: 1, arrived: 0 }];
  report = { ...none, hasStatement: false, history };
  show();
  expect((await screen.findByTestId('reconcile-history')).querySelector('tbody td:last-child')!.textContent).toBe('–');
  cleanup();
  report = { ...none, history };
  show();
  expect((await screen.findByTestId('reconcile-history')).querySelector('tbody td:last-child')!.textContent).toBe('0 ₫');
});

test('a date is typed key by key without moving the other one, and only whole periods are asked for', async () => {
  show();
  fireEvent.click(await screen.findByRole('radio', { name: 'Chọn ngày' }));
  const day = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
  fireEvent.change(day('Từ ngày'), { target: { value: '2026-12-10' } });
  fireEvent.change(day('Đến ngày'), { target: { value: '2026-12-29' } });
  await waitFor(() => expect(api.get.mock.lastCall![0].period).toEqual({ kind: 'custom', from: '2026-12-10', to: '2026-12-29' }));
  // "15" passes through the first; a typed year passes through the year 2.
  for (const half of ['2026-12-01', '0002-12-15', '']) {
    fireEvent.change(day('Đến ngày'), { target: { value: half } });
    expect(day('Từ ngày').value).toBe('2026-12-10');
    expect(screen.getByRole('alert').textContent).toContain('Ngày bắt đầu phải trước ngày kết thúc');
  }
  expect(api.get.mock.lastCall![0].period).toEqual({ kind: 'custom', from: '2026-12-10', to: '2026-12-29' });
  fireEvent.change(day('Đến ngày'), { target: { value: '2026-12-15' } });
  expect(screen.queryByRole('alert')).toBeNull();
  await waitFor(() => expect(api.get.mock.lastCall![0].period).toEqual({ kind: 'custom', from: '2026-12-10', to: '2026-12-15' }));
});

test('both rules can be changed one right after the other, before the page has loaded again', async () => {
  const saved = { ...none.rules };
  api.setRules.mockImplementation(async (rules) => void Object.assign(saved, rules));
  api.get.mockImplementation(async () => ({ ...none, rules: { ...saved } }));
  show();
  const tolerance = (await screen.findByTestId('rule-tolerance')) as HTMLInputElement;
  const days = screen.getByTestId('rule-overdueDays') as HTMLInputElement;
  let answer = () => {};
  api.get.mockImplementationOnce(() => new Promise((done) => (answer = () => done({ ...none, rules: { tolerance: 5_000, overdueDays: 14 } }))));
  fireEvent.change(tolerance, { target: { value: '5.000' } });
  fireEvent.blur(tolerance);
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  fireEvent.change(days, { target: { value: '10' } });
  // The answer to the first change must not wipe what is being typed.
  await act(async () => answer());
  expect([tolerance.value, days.value]).toEqual(['5.000', '10']);
  fireEvent.keyDown(days, { key: 'Enter' });
  await waitFor(() => expect(api.setRules).toHaveBeenLastCalledWith({ tolerance: 5_000, overdueDays: 10 }));
});

test('a second rule saved before the first has come back keeps the first', async () => {
  show();
  const tolerance = await screen.findByTestId('rule-tolerance');
  const days = screen.getByTestId('rule-overdueDays');
  api.get.mockImplementation(() => new Promise(() => {}));
  fireEvent.change(tolerance, { target: { value: '5.000' } });
  fireEvent.blur(tolerance);
  fireEvent.change(days, { target: { value: '10' } });
  fireEvent.keyDown(days, { key: 'Enter' });
  await waitFor(() => expect(api.setRules.mock.calls).toEqual([[{ tolerance: 5_000, overdueDays: 14 }], [{ tolerance: 5_000, overdueDays: 10 }]]));
});
