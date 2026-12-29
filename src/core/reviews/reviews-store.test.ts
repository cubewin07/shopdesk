import { beforeEach, expect, test } from 'vitest';
import type { Review } from '../../connectors/types';
import { openDb } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { ReviewsStore } from './reviews-store';

let repo: ShopsRepo;
let store: ReviewsStore;
let a: string;
let b: string;

const review = (n: number, over: Partial<Review> = {}): Review => ({
  platformOrderId: `o${n}`,
  platformProductId: 'p1',
  productName: 'Chảo thử',
  rating: 5,
  comment: '',
  replied: true,
  createdAt: `2026-12-${String(10 + n)}T00:00:00.000Z`,
  ...over,
});
const read = (over: Partial<{ from: string; at: string; full: boolean }> = {}) => ({ from: '2026-10-01T00:00:00.000Z', at: '2026-12-29T00:00:00.000Z', full: true, ...over });

beforeEach(() => {
  const db = openDb(':memory:');
  repo = new ShopsRepo(db);
  a = repo.create({ platform: 'shopee', displayName: 'A' }).id;
  b = repo.create({ platform: 'tiktok', displayName: 'B' }).id;
  store = new ReviewsStore(db, () => Date.parse('2026-12-29T00:00:00.000Z'));
});

test('newest first, by shop, stars and answered or not', () => {
  store.record(a, [review(1), review(3, { rating: 2, replied: false, comment: 'Móp' })], read());
  store.record(b, [review(2, { replied: false })], read());
  const ids = (f: Parameters<typeof store.list>[0]) => store.list(f).map((r) => r.platformOrderId);
  expect(ids({})).toEqual(['o3', 'o2', 'o1']);
  expect(ids({ shopIds: [a] })).toEqual(['o3', 'o1']);
  expect(ids({ shopIds: [] })).toEqual([]);
  expect(ids({ ratings: [1, 2, 3] })).toEqual(['o3']);
  expect(ids({ replied: false })).toEqual(['o3', 'o2']);
  expect(ids({ limit: 1 })).toEqual(['o3']);
  expect(store.list({ limit: 1 })[0]).toEqual({ shopId: a, ...review(3, { rating: 2, replied: false, comment: 'Móp' }) });
});

test('read again, a review is updated and not repeated', () => {
  store.record(a, [review(1, { replied: false })], read());
  store.record(a, [review(1, { replied: true })], read());
  expect(store.list({})).toMatchObject([{ replied: true }]);
});

test('ratings older than 90 days are left out of the list and the figures', () => {
  store.record(a, [review(1), review(2, { createdAt: '2026-09-01T00:00:00.000Z' })], read());
  expect(store.list({})).toHaveLength(1);
  expect(store.summary().counts).toEqual([{ shopId: a, rating: 5, total: 1, unanswered: 0 }]);
});

test('counts per shop and star; a removed shop is gone', () => {
  store.record(a, [review(1), review(2, { replied: false }), review(3, { rating: 1, replied: false })], read());
  store.record(b, [review(1)], read());
  expect(store.summary().counts.filter((c) => c.shopId === a)).toEqual([
    { shopId: a, rating: 5, total: 2, unanswered: 1 },
    { shopId: a, rating: 1, total: 1, unanswered: 1 },
  ]);
  repo.remove(a);
  expect(store.summary()).toMatchObject({ counts: [{ shopId: b }], reads: [{ shopId: b }] });
});

test('a short read keeps the older start when it joins the last one, and not over a gap', () => {
  const reads = () => store.summary().reads[0];
  expect(store.fullReadAt(a)).toBeNull();
  store.record(a, [], read());
  store.record(a, [], read({ from: '2026-12-20T00:00:00.000Z', at: '2026-12-29T01:00:00.000Z', full: false }));
  expect(reads()).toEqual({ shopId: a, syncedAt: '2026-12-29T01:00:00.000Z', completeFrom: '2026-10-01T00:00:00.000Z' });
  expect(store.fullReadAt(a)).toBe('2026-12-29T00:00:00.000Z');
  store.record(a, [], read({ from: '2027-02-01T00:00:00.000Z', at: '2027-02-10T00:00:00.000Z', full: false }));
  expect(reads()!.completeFrom).toBe('2027-02-01T00:00:00.000Z');
});

const scope = (from: string, to: string, shopIds = [a, b]) => ({ from: Date.parse(`${from}T00:00:00.000Z`), to: Date.parse(`${to}T00:00:00.000Z`), shopIds, everything: true });

test('the average and the stars of a period, older than 90 days too', () => {
  store.record(a, [review(1, { rating: 5 }), review(2, { rating: 4 }), review(3, { rating: 1 }), review(9, { rating: 2, createdAt: '2026-08-05T00:00:00.000Z' })], read({ from: '2026-08-01T00:00:00.000Z' }));
  store.record(b, [review(2, { rating: 4 })], read());
  expect(store.ratings(scope('2026-12-11', '2026-12-13'))).toEqual({ count: 3, average: 13 / 3, stars: [0, 0, 0, 2, 1], completeFrom: null, unread: [] });
  expect(store.ratings(scope('2026-08-01', '2026-09-01', [a]))).toMatchObject({ count: 1, average: 2, completeFrom: null });
  expect(store.ratings(scope('2026-12-20', '2026-12-21'))).toMatchObject({ count: 0, average: null });
  expect(store.list({ from: '2026-08-01T00:00:00.000Z', to: '2026-09-01T00:00:00.000Z' })).toHaveLength(1);
  expect(store.summary({ from: '2026-08-01T00:00:00.000Z', to: '2026-09-01T00:00:00.000Z' }).counts).toEqual([{ shopId: a, rating: 2, total: 1, unanswered: 0 }]);
});

test('ratings that are missing are said: from when, and which shop', () => {
  expect(store.ratings(scope('2026-12-01', '2026-12-31'))).toBeNull();
  store.record(a, [review(1)], read({ from: '2026-12-10T00:00:00.000Z' }));
  expect(store.ratings(scope('2026-12-01', '2026-12-31'))).toMatchObject({ count: 1, completeFrom: '2026-12-10T00:00:00.000Z', unread: [b] });
  expect(store.ratings(scope('2026-12-15', '2026-12-31', [a]))).toMatchObject({ completeFrom: null, unread: [] });
  expect(store.ratings(scope('2026-12-01', '2026-12-31', [b]))).toBeNull();
});

test('a product’s ratings are found by its name, and only the last days make it badly rated', () => {
  const bad = (n: number, over: Partial<Review> = {}) => review(n, { rating: 1, productName: 'NỒI INOX', ...over });
  store.record(a, [bad(1), bad(2), review(4)], read());
  store.record(b, [bad(3, { productName: 'Nồi inox' })], read());
  const limits = { lowRatings: 3, lowShare: 20, ratingDays: 30 };
  expect(store.badlyRated(limits)).toMatchObject([{ low: 3, total: 3, shopIds: expect.arrayContaining([a, b]) }]);
  expect(store.list({ product: store.badlyRated(limits)[0]!.key })).toHaveLength(3);
  expect(store.badlyRated({ ...limits, ratingDays: 17 })).toEqual([]);
});

test('what low ratings complain about, each count opening its reviews', () => {
  store.record(
    a,
    [
      review(1, { rating: 1, comment: 'Giao chậm, hộp bị móp' }),
      review(2, { rating: 3, comment: 'giao cham qua' }),
      review(3, { rating: 2, comment: '' }),
      review(4, { rating: 5, comment: 'Giao chậm nhưng nồi đẹp' }),
    ],
    read(),
  );
  store.record(b, [review(5, { rating: 1, comment: 'Giao nhầm size' })], read());
  expect(store.complaints()).toHaveLength(4);
  expect(store.complaints()).toEqual(
    expect.arrayContaining([
      { shopId: a, complaint: 'delivery', count: 2 },
      { shopId: a, complaint: 'packaging', count: 1 },
      { shopId: a, complaint: 'other', count: 1 },
      { shopId: b, complaint: 'wrong_item', count: 1 },
    ]),
  );
  const ids = (complaint: 'delivery' | 'other', limit = 10) => store.list({ complaint, limit }).map((r) => r.platformOrderId);
  expect(ids('delivery')).toEqual(['o2', 'o1']);
  expect(ids('delivery', 1)).toEqual(['o2']);
  expect(ids('other')).toEqual(['o3']);
  expect(store.complaints({ from: '2026-12-15T00:00:00.000Z' })).toEqual([{ shopId: b, complaint: 'wrong_item', count: 1 }]);
});
