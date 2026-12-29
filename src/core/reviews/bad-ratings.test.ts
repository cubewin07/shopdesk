import { expect, test } from 'vitest';
import { badlyRated } from './bad-ratings';
import type { StoredReview } from './reviews-store';

let n = 0;
const rated = (productName: string, ratings: number[], shopId = 'a'): StoredReview[] =>
  ratings.map((rating) => ({ shopId, platformOrderId: `o${++n}`, platformProductId: `p-${shopId}`, productName, rating, comment: '', replied: false, createdAt: new Date(Date.UTC(2026, 11, 1) + n * 1000).toISOString() }));
const limits = { lowRatings: 3, lowShare: 20 };

test('at least 3 low ratings and 20% of them', () => {
  expect(badlyRated(rated('Chảo A', [1, 2, 3, 5]), limits)).toMatchObject([{ name: 'Chảo A', low: 3, total: 4, average: 2.75 }]);
  expect(badlyRated(rated('Chảo B', [1, 2, 5]), limits)).toEqual([]);
  expect(badlyRated(rated('Chảo C', [1, 1, 1, ...Array<number>(12).fill(5)]), limits)).toHaveLength(1); // exactly 20%
  expect(badlyRated(rated('Chảo D', [1, 1, 1, ...Array<number>(13).fill(5)]), limits)).toEqual([]);
});

test('a single bad review never counts, whatever the limits', () => {
  expect(badlyRated(rated('Chảo A', [1]), { lowRatings: 1, lowShare: 10 })).toEqual([]);
});

test('one product across shops is one product, worst first', () => {
  const list = [...rated('Nồi inox 3 đáy', [1, 1]), ...rated('NỒI INOX 3 ĐÁY', [2, 5], 'b'), ...rated('Quánh', [1, 1, 1, 1])];
  expect(badlyRated(list, limits)).toMatchObject([{ name: 'Quánh', low: 4 }, { low: 3, total: 4, shopIds: ['a', 'b'] }]);
});

test('products without a name are not thrown together', () => {
  expect(badlyRated([...rated('', [1, 1]), ...rated('', [1], 'b')], limits)).toEqual([]);
});
