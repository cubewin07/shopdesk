import { expect, test } from 'vitest';
import { shareOfCost } from './cost-share';

const rent = { amount: 6_200_000, spread: 'month', onDay: '2026-12-01' } as const;

test('a week carries 7 of the month’s 31 days', () => {
  expect(shareOfCost(rent, '2026-12-07', '2026-12-13')).toBe(1_400_000);
  // Whichever day of the month it was entered for.
  expect(shareOfCost({ ...rent, onDay: '2026-12-19' }, '2026-12-07', '2026-12-13')).toBe(1_400_000);
});

test('a week over the end of a month takes only its own days of it', () => {
  // 28 to 31 December: 4 days of 31.
  expect(shareOfCost(rent, '2026-12-28', '2027-01-03')).toBe(800_000);
  expect(shareOfCost(rent, '2027-01-01', '2027-01-31')).toBe(0);
  expect(shareOfCost(rent, '2026-01-01', '2026-12-31')).toBe(6_200_000);
});

test('the days of a month add up to exactly its amount', () => {
  const odd = { amount: 1_000_000, spread: 'month', onDay: '2026-02-01' } as const;
  const days = Array.from({ length: 28 }, (_, i) => `2026-02-${String(i + 1).padStart(2, '0')}`);
  expect(days.reduce((n, d) => n + shareOfCost(odd, d, d), 0)).toBe(1_000_000);
});

test('a daily cost falls on its day', () => {
  const ads = { amount: 200_000, spread: 'day', onDay: '2026-12-10' } as const;
  expect(shareOfCost(ads, '2026-12-10', '2026-12-10')).toBe(200_000);
  expect(shareOfCost(ads, '2026-12-11', '2026-12-20')).toBe(0);
});
