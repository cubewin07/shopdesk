// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { ReviewFilter, StoredReview } from '../../../core/reviews/reviews-store';
import type { ShopDeskApi } from '../../../shared/ipc';
import { shopLabel } from '../shop-display';
import { ratingFigures } from './figures';
import { ReviewsView } from './ReviewsView';

afterEach(cleanup);

const shops = [
  { id: 'a', displayName: 'Bếp A', platform: 'shopee' },
  { id: 't', displayName: 'Kho T', platform: 'tiktok' },
  { id: 'l', displayName: 'Laz L', platform: 'lazada' },
] as Shop[];
const review = (over: Partial<StoredReview>): StoredReview => ({ shopId: 'a', platformOrderId: 'O1', platformProductId: 'p', productName: 'Chảo thử', rating: 5, comment: 'Đẹp', replied: true, createdAt: new Date().toISOString(), ...over });

function mount() {
  const at = new Date().toISOString();
  const list = vi.fn(async (_f: ReviewFilter) => [review({}), review({ shopId: 't', platformOrderId: 'O2', rating: 2, comment: '', replied: false })]);
  window.shopdesk = {
    reviews: {
      list,
      summary: vi.fn(async () => ({
        counts: [
          { shopId: 'a', rating: 5, total: 8, unanswered: 1 },
          { shopId: 't', rating: 2, total: 2, unanswered: 2 },
        ],
        reads: [{ shopId: 'a', syncedAt: at, completeFrom: at }, { shopId: 't', syncedAt: at, completeFrom: at }],
      })),
    },
    onEvent: () => () => {},
  } as unknown as ShopDeskApi;
  const onOpenShop = vi.fn();
  render(<ReviewsView shops={shops} onOpenShop={onOpenShop} />);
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
  await waitFor(() => expect(last()).toEqual({ limit: 500, ratings: [5] }));
  fireEvent.click(screen.getByTestId('reviews-low'));
  await waitFor(() => expect(last()).toEqual({ limit: 500, ratings: [3, 2, 1], replied: false }));
  fireEvent.click(screen.getByTestId('reviews-low'));
  await waitFor(() => expect(last()).toEqual({ limit: 500 }));
  fireEvent.change(screen.getByTestId('reviews-scope'), { target: { value: 'shop:a' } });
  await waitFor(() => expect(last()).toEqual({ limit: 500, shopIds: ['a'] }));
  expect(screen.getByTestId('reviews-average').textContent).toBe('5,0');
  expect(screen.queryByTestId('reviews-low')).toBeNull();
});

test('two shops with one name are told apart by their platform', () => {
  const twins = [{ displayName: 'Bếp', platform: 'tiktok' }, { displayName: 'Bếp', platform: 'lazada' }, { displayName: 'Kho', platform: 'lazada' }] as Shop[];
  expect(twins.map((s) => shopLabel(s, twins))).toEqual(['Bếp (TikTok Shop)', 'Bếp (Lazada)', 'Kho']);
});

test('no ratings is no average, not zero', () => {
  expect(ratingFigures([])).toMatchObject({ total: 0, average: null, lowUnanswered: 0 });
});
