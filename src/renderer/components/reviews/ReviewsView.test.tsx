// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { BadProduct } from '../../../core/reviews/bad-ratings';
import type { ReviewFilter, StoredReview } from '../../../core/reviews/reviews-store';
import { DEFAULT_SERVICE_SETTINGS } from '../../../core/stats/service-settings';
import type { ShopDeskApi } from '../../../shared/ipc';
import { shopLabel } from '../shop-display';
import { ratingFigures } from './figures';
import { ToastProvider } from '../ui/Toast';
import { ReviewsView, type CareSection } from './ReviewsView';

afterEach(cleanup);

const shops = [
  { id: 'a', displayName: 'Bếp A', platform: 'shopee' },
  { id: 't', displayName: 'Kho T', platform: 'tiktok' },
  { id: 'l', displayName: 'Laz L', platform: 'lazada' },
] as Shop[];
const review = (over: Partial<StoredReview>): StoredReview => ({ shopId: 'a', platformOrderId: 'O1', platformProductId: 'p', productName: 'Chảo thử', rating: 5, comment: 'Đẹp', replied: true, createdAt: new Date().toISOString(), ...over });

const DAY = 86_400_000;
/** Vietnam's midnight, `days` from today. */
const midnight = (days: number) => new Date(Math.floor((Date.now() + 7 * 3_600_000) / DAY) * DAY - 7 * 3_600_000 + days * DAY).toISOString();
const NINETY = { from: midnight(-89), to: midnight(1) };

function mount({ bad = [] as BadProduct[], startAt = undefined as CareSection | undefined, completeFrom = midnight(-100) } = {}) {
  const at = new Date().toISOString();
  const list = vi.fn(async (_f: ReviewFilter) => [review({}), review({ shopId: 't', platformOrderId: 'O2', rating: 2, comment: '', replied: false })]);
  window.shopdesk = {
    reviews: {
      list,
      summary: vi.fn(async (_during?: { from: string; to: string }) => ({
        counts: [
          { shopId: 'a', rating: 5, total: 8, unanswered: 1 },
          { shopId: 't', rating: 2, total: 2, unanswered: 2 },
        ],
        reads: [{ shopId: 'a', syncedAt: at, completeFrom }, { shopId: 't', syncedAt: at, completeFrom: midnight(-100) }],
      })),
    },
    service: {
      complaints: vi.fn(async () => [
        { shopId: 'a', complaint: 'delivery', count: 1 },
        { shopId: 't', complaint: 'delivery', count: 2 },
        { shopId: 't', complaint: 'other', count: 9 },
      ]),
      badlyRated: vi.fn(async () => bad),
      settings: vi.fn(async () => DEFAULT_SERVICE_SETTINGS),
      replies: vi.fn(async () => ({ bucket: 'day', total: null, shops: [], columns: [], hours: [] })),
      waiting: vi.fn(async () => []),
    },
    onEvent: () => () => {},
  } as unknown as ShopDeskApi;
  const onOpenShop = vi.fn();
  render(<ReviewsView shops={shops} startAt={startAt} onOpenShop={onOpenShop} />, { wrapper: ToastProvider });
  return { list, onOpenShop };
}

test('the average, the stars, each shop, and the reviews themselves', async () => {
  const { onOpenShop } = mount();
  expect((await screen.findByTestId('reviews-average')).textContent).toBe('4,4');
  expect(screen.getByTestId('reviews-total').textContent).toBe('10 đánh giá trong 90 ngày');
  expect(screen.getByTestId('reviews-star-5').textContent).toContain('8');
  expect(screen.getByTestId('reviews-shop-Kho T').textContent).toContain('2 chưa trả lời');
  expect(screen.getByTestId('reviews-shop-Laz L').textContent).toContain('–');
  expect(screen.getByTestId('reviews-freshness').textContent).toContain('Chưa đọc được đánh giá của: Laz L');
  const low = await screen.findByTestId('review-O2');
  expect(low.textContent).toContain('Khách chỉ chấm sao');
  expect(low.textContent).toContain('Chưa trả lời');
  expect(low.querySelector('[role=img]')!.getAttribute('aria-label')).toBe('2 trên 5 sao');
  fireEvent.click(low.querySelector('button')!);
  expect(onOpenShop).toHaveBeenCalledWith('t');
});

test('filters by shop, stars and answered; one press shows the bad ones nobody answered', async () => {
  const { list } = mount();
  await screen.findByTestId('review-O1');
  const last = () => list.mock.calls.at(-1)![0];
  fireEvent.click(screen.getByTestId('reviews-star-5'));
  await waitFor(() => expect(last()).toEqual({ ...NINETY, limit: 500, ratings: [5] }));
  fireEvent.click(screen.getByTestId('reviews-low'));
  await waitFor(() => expect(last()).toEqual({ ...NINETY, limit: 500, ratings: [3, 2, 1], replied: false }));
  fireEvent.click(screen.getByTestId('reviews-low'));
  await waitFor(() => expect(last()).toEqual({ ...NINETY, limit: 500 }));
  fireEvent.change(screen.getByTestId('reviews-scope'), { target: { value: 'shop:a' } });
  await waitFor(() => expect(last()).toEqual({ ...NINETY, limit: 500, shopIds: ['a'] }));
  expect(screen.getByTestId('reviews-average').textContent).toBe('5,0');
  expect(screen.queryByTestId('reviews-low')).toBeNull();
});

test('another period asks for its own reviews, and says from when older ones are missing', async () => {
  const { list } = mount({ completeFrom: midnight(-10) });
  const last = () => list.mock.calls.at(-1)![0];
  expect((await screen.findByTestId('reviews-freshness')).textContent).toContain('Bếp A: chỉ có đánh giá từ');
  fireEvent.change(screen.getByTestId('care-period'), { target: { value: '7d' } });
  await waitFor(() => expect(last()).toEqual({ from: midnight(-6), to: midnight(1), limit: 500 }));
  expect(screen.getByTestId('reviews-total').textContent).toBe('10 đánh giá trong 7 ngày');
  expect(screen.getByTestId('reviews-freshness').textContent).not.toContain('chỉ có đánh giá từ');

  fireEvent.change(screen.getByTestId('care-period'), { target: { value: 'custom' } });
  fireEvent.change(screen.getByTestId('care-from'), { target: { value: '2026-02-01' } });
  fireEvent.change(screen.getByTestId('care-to'), { target: { value: '2026-02-03' } });
  await waitFor(() => expect(last()).toEqual({ from: '2026-01-31T17:00:00.000Z', to: '2026-02-03T17:00:00.000Z', limit: 500 }));
  // Dates in the wrong order change nothing and say so.
  fireEvent.change(screen.getByTestId('care-from'), { target: { value: '2026-02-09' } });
  expect(screen.getByRole('alert').textContent).toContain('Ngày đầu phải trước ngày cuối');
  expect(last().from).toBe('2026-01-31T17:00:00.000Z');
});

test('what buyers complain about, over the shops shown; a count opens its reviews', async () => {
  const { list } = mount();
  const last = () => list.mock.calls.at(-1)![0];
  const rows = () => [...screen.getByTestId('complaints').querySelectorAll('button')].map((b) => b.textContent);
  await screen.findByTestId('complaints');
  // "Không nói rõ" comes last, however many there are.
  expect(rows()).toEqual(['Giao hàng3', 'Không nói rõ9']);
  fireEvent.click(screen.getByTestId('complaint-delivery'));
  await waitFor(() => expect(last()).toEqual({ ...NINETY, limit: 500, complaint: 'delivery' }));
  expect(screen.getByRole('heading', { name: 'Đánh giá thấp: Giao hàng' })).toBeTruthy();
  fireEvent.click(screen.getByTestId('reviews-all'));
  await waitFor(() => expect(last()).toEqual({ ...NINETY, limit: 500 }));
  fireEvent.change(screen.getByTestId('reviews-scope'), { target: { value: 'shop:a' } });
  await waitFor(() => expect(rows()).toEqual(['Giao hàng1']));
});

test('a badly rated product is named with its counts, and opens its low reviews over the days it was judged by', async () => {
  const { list } = mount({ bad: [{ key: 'chao 26', name: 'Chảo 26', shopIds: ['a'], low: 3, total: 9, average: 3.2, lastLowAt: midnight(-1) }] });
  const row = await screen.findByTestId('bad-product-Chảo 26');
  await waitFor(() => expect(row.textContent).toContain('3 trên 9 đánh giá chỉ được 1–3 sao trong 30 ngày'));
  fireEvent.click(row);
  await waitFor(() => expect(list.mock.calls.at(-1)![0]).toEqual({ from: midnight(-29), to: midnight(1), limit: 500, ratings: [3, 2, 1], product: 'chao 26' }));
});

test('no badly rated product, no part about it', async () => {
  mount();
  await screen.findByTestId('complaints');
  expect(screen.queryByTestId('bad-products')).toBeNull();
});

test('the page has two parts, and can open at the second', async () => {
  mount({ startAt: 'replies' });
  expect((await screen.findByTestId('replies-unread')).textContent).toContain('chưa đọc được tin nhắn');
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Trả lời khách');
  fireEvent.click(screen.getByRole('radio', { name: 'Khách chấm sao' }));
  expect(await screen.findByTestId('reviews-average')).toBeTruthy();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Đánh giá');
});

test('two shops with one name are told apart by their platform', () => {
  const twins = [{ displayName: 'Bếp', platform: 'tiktok' }, { displayName: 'Bếp', platform: 'lazada' }, { displayName: 'Kho', platform: 'lazada' }] as Shop[];
  expect(twins.map((s) => shopLabel(s, twins))).toEqual(['Bếp (TikTok Shop)', 'Bếp (Lazada)', 'Kho']);
});

test('no ratings is no average, not zero', () => {
  expect(ratingFigures([])).toMatchObject({ total: 0, average: null, lowUnanswered: 0 });
});

test('choosing own dates again after one was emptied starts from this month', async () => {
  const { list } = mount();
  const choose = (value: string) => fireEvent.change(screen.getByTestId('care-period'), { target: { value } });
  await screen.findByTestId('reviews-total');
  choose('custom');
  fireEvent.change(screen.getByTestId('care-from'), { target: { value: '' } });
  choose('7d');
  await waitFor(() => expect(list.mock.calls.at(-1)![0]).toMatchObject({ from: midnight(-6) }));
  choose('custom');
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  expect((screen.getByTestId('care-from') as HTMLInputElement).value).toBe(`${today.slice(0, 8)}01`);
  expect(screen.queryByRole('alert')).toBeNull();
});
