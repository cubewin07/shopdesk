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
