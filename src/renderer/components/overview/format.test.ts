import { expect, test } from 'vitest';
import { axisTop, change, formatShort, formatVnd, vnDate, vnHour } from './format';

test('money in full and in short', () => {
  expect(formatVnd(18_420_000)).toBe('18.420.000 ₫');
  expect([0, 950, 850_000, 9_240_000, 12_000_000, 1_300_000_000].map(formatShort)).toEqual(['0', '950', '850k', '9,2 tr', '12 tr', '1,3 tỷ']);
});

test('hours and dates are Vietnam time', () => {
  expect(vnHour('2026-12-21T17:00:00.000Z')).toBe(0);
  expect(vnDate('2026-12-21T17:00:00.000Z')).toBe('22/12');
});

test('change against the earlier period', () => {
  expect(change(112, 100)).toEqual({ direction: 'up', pct: '12%' });
  expect(change(50, 100)).toEqual({ direction: 'down', pct: '50%' });
  expect(change(100, 100)).toEqual({ direction: 'same', pct: '0%' });
  expect(change(5, 0)).toEqual({ direction: 'new' });
});

test('the axis ends on a round number at or above the highest bar', () => {
  expect([0, 7, 1_250_000, 4_000_000, 9_100_000].map(axisTop)).toEqual([0, 8, 2_000_000, 4_000_000, 10_000_000]);
});
