// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { Problem } from '../../../core/tracking/judge';
import type { TrackedOrder, TrackPage } from '../../../core/tracking/tracking';
import type { OrderSheetData } from '../../../shared/track';
import { claimText } from './text';
import { TrackView } from './TrackView';

afterEach(cleanup);
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const shop = (id: string, displayName: string, platform: Shop['platform'] = 'shopee') => ({ id, displayName, platform, status: 'active' }) as Shop;
const shops = [shop('a', 'Bếp A'), shop('b', 'Bếp B'), shop('t', 'Shop T', 'tiktok')];

const order = (id: string, over: Partial<TrackedOrder> = {}): TrackedOrder => ({
  shopId: 'a', platformOrderId: id, placedAt: iso(-10 * 24 * HOUR), status: 'completed', what: '1 × Nồi (20cm)', stage: 'watching', tab: 'done', problems: [], settled: [], undecided: [], case: null,
  replyBy: null, sales: 200_000, paid: 160_000, receipt: null, returned: false, awaitsGoods: false, movedAt: iso(0), ...over,
});
const kept: Problem = { kind: 'kept_charge', amount: 12_000, name: 'AMS', label: 'Hoa hồng liên kết', part: 'affiliate' };
const page = (over: Partial<TrackPage> = {}): TrackPage => ({
  shops: [{ shopId: 'a', readAt: iso(-HOUR / 2), beganAt: iso(-HOUR) }, { shopId: 'b', readAt: iso(-HOUR / 2), beganAt: iso(-HOUR) }],
  unchecked: ['t'], counts: { todo: 0, returning: 0, awaiting: 0, done: 0 }, moneyUnread: 0, orders: { todo: [], returning: [], awaiting: [], done: [] }, lost: [], ...over,
});
const sheet = (over: Partial<OrderSheetData> = {}): OrderSheetData => ({ ...order('X1', { tab: 'todo', problems: [kept], returned: true, awaitsGoods: true, paid: -12_000 }), returns: [], charges: [], moneyAskedAt: iso(0), allowed: 0, photos: 0, ...over });

const track = { page: vi.fn(), order: vi.fn(), receive: vi.fn(async () => undefined), settle: vi.fn(async () => undefined), addPhotos: vi.fn(async () => 1), openPhotos: vi.fn(async () => undefined) };
const navigate = vi.fn(async () => undefined);
beforeEach(() => {
  vi.clearAllMocks();
  window.shopdesk = { track, browser: { navigate }, onEvent: () => () => undefined } as unknown as typeof window.shopdesk;
});
const show = (p: TrackPage) => {
  track.page.mockResolvedValue(p);
  const onOpenShop = vi.fn();
  render(<TrackView shops={shops} onOpenShop={onOpenShop} />);
  return onOpenShop;
};

test('what needs doing, by kind, with the time left or the money', async () => {
  show(page({ counts: { todo: 2, returning: 0, awaiting: 0, done: 0 }, orders: { todo: [order('D1', { tab: 'todo', problems: [{ kind: 'reply_due', amount: 200_000, by: iso(2.5 * HOUR) }, kept] }), order('M1', { tab: 'todo', problems: [kept] })], returning: [], awaiting: [], done: [] } }));
  const rows = await screen.findAllByTestId('track-order');
  expect(rows[0]!.textContent).toContain('còn 2 giờ 30 phút');
  expect(rows[0]!.textContent).toContain('và 1 việc khác');
  expect(rows[1]!.textContent).toContain('sàn vẫn giữ lại: Hoa hồng liên kết');
  expect(screen.getByRole('radio', { name: 'Cần làm 2' })).toBeTruthy();
});

test('an empty list never stands for a shop that was not read', async () => {
  show(page({ shops: [{ shopId: 'a', readAt: null, beganAt: null }, { shopId: 'b', readAt: iso(-5 * HOUR), beganAt: iso(-9 * HOUR) }] }));
  const said = (await screen.findByTestId('track-freshness')).textContent!;
  expect(said).toContain('Chưa đọc được đơn trả hàng của Bếp A');
  expect(said).toContain('Đơn trả hàng của Bếp B đọc lần cuối lúc');
  expect(said).toContain('Chưa theo dõi được Shop T');
});

test("what isn't known is said in Đã xong too, and shop and month are asked for", async () => {
  show(page({ orders: { todo: [], returning: [], awaiting: [], done: [order('U1', { undecided: ['piece_prices'] })] } }));
  fireEvent.click(await screen.findByRole('radio', { name: /^Đã xong/ }));
  expect((await screen.findByTestId('track-order')).textContent).toContain('Chưa đủ dữ liệu');
  fireEvent.change(await screen.findByTestId('track-shop'), { target: { value: 'b' } });
  await waitFor(() => expect(track.page).toHaveBeenLastCalledWith({ shopId: 'b' }));
  expect((screen.getByTestId('track-shop') as HTMLSelectElement).options).toHaveLength(3);
});

test('an order nobody asked about yet is not called unpaid', async () => {
  show(page({ moneyUnread: 1, orders: { todo: [], returning: [], done: [], awaiting: [order('N1', { tab: 'awaiting', stage: 'to_be_paid', paid: null, undecided: ['not_read'] })] } }));
  fireEvent.click(await screen.findByRole('radio', { name: /^Chờ tiền/ }));
  expect((await screen.findByTestId('track-order')).textContent).toContain('chưa đọc được tiền sàn trả');
  expect(screen.getByTestId('track').textContent).toContain('Trong đó 1 đơn ShopDesk chưa đọc');
});

test('one order: received, claimed, and its shop opened where returns are answered', async () => {
  const returns = [{ key: 'r', kind: 'return', code: 'TH1', stage: 'refunded', hint: '', reason: 'Hàng lỗi', refund: 200_000, compensation: null, goodsBackAt: iso(-HOUR), history: [] }] as unknown as OrderSheetData['returns'];
  track.order.mockResolvedValue(sheet({ returns }));
  const onOpenShop = show(page({ orders: { todo: [order('X1', { tab: 'todo', problems: [kept] })], returning: [], awaiting: [], done: [] } }));
  fireEvent.click((await screen.findByTestId('track-order')).querySelector('button')!);
  fireEvent.change(await screen.findByLabelText('Ghi chú (không bắt buộc)'), { target: { value: 'đủ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Về đủ, bán lại được' }));
  await waitFor(() => expect(track.receive).toHaveBeenCalledWith('a', 'X1', 'good', 'đủ'));
  await waitFor(() => expect((screen.getByRole('button', { name: 'Đã khiếu nại' }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Đã khiếu nại' }));
  await waitFor(() => expect(track.settle).toHaveBeenCalledWith('a', 'X1', 'claimed', ''));
  fireEvent.click(screen.getByRole('button', { name: 'Mở trang trả hàng của shop' }));
  expect(onOpenShop).toHaveBeenCalledWith('a');
  expect(navigate).toHaveBeenCalledWith('a', { kind: 'go', url: 'https://banhang.shopee.vn/portal/sale/returnrefundcancel' });
});

test('with only an answer to give, there is nothing to claim yet', async () => {
  const due: Problem = { kind: 'reply_due', amount: 200_000, by: iso(5 * HOUR) };
  track.order.mockResolvedValue(sheet({ problems: [due] }));
  show(page({ orders: { todo: [order('X1', { tab: 'todo', problems: [due] })], returning: [], awaiting: [], done: [] } }));
  fireEvent.click((await screen.findByTestId('track-order')).querySelector('button')!);
  expect(await screen.findByRole('button', { name: 'Chấp nhận mất' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Đã khiếu nại' })).toBeNull();
});

test('says so when saving fails, and never that the money arrived', async () => {
  track.order.mockResolvedValue(sheet());
  track.settle.mockRejectedValueOnce(new Error('x'));
  show(page({ orders: { todo: [order('X1', { tab: 'todo', problems: [kept] })], returning: [], awaiting: [], done: [] } }));
  fireEvent.click((await screen.findByTestId('track-order')).querySelector('button')!);
  fireEvent.click(await screen.findByRole('button', { name: 'Chấp nhận mất' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Chưa lưu được. Thử lại.');
  expect(screen.getByTestId('track-order-sheet').textContent).toContain('Chưa kiểm được');
  expect(document.body.textContent).not.toContain('Đã nhận tiền');
});

test('the text for a claim has the facts and asks, without accusing', () => {
  const text = claimText(sheet({ receipt: { outcome: 'good', note: '', at: '2026-12-20T03:00:00.000Z' }, returns: [{ code: 'TH1', reason: 'Hàng lỗi' }] as unknown as OrderSheetData['returns'] }));
  expect(text).toContain('Mã trả hàng: TH1.');
  expect(text).toContain('Hoa hồng liên kết: 12.000 ₫.');
  expect(text).toContain('Tổng Shopee đã trả và trừ cho đơn này: -12.000 ₫.');
  expect(text).toContain('hoàn lại nếu khoản đó không đúng');
});
