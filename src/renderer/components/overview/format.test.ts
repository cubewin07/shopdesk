import { expect, test } from 'vitest';
import { axisTop, change, formatPct, formatShort, formatVnd, formatWait, vnDate, vnHour, vnRange } from './format';

test('money in full and in short', () => {
  expect(formatVnd(18_420_000)).toBe('18.420.000 ₫');
  expect([0, 950, 850_000, 9_240_000, 12_000_000, 1_300_000_000, -2_500_000].map(formatShort)).toEqual(['0', '950', '850k', '9,2 tr', '12 tr', '1,3 tỷ', '-2,5 tr']);
});

test('a share reads as whole only when it is', () => {
  // 339 of 340 buyers answered: one is still waiting.
  expect([1, 339 / 340, 0.9996, 0.994, 0.796, 0.054, 0].map(formatPct)).toEqual(['100%', '99,7%', '99,9%', '99%', '80%', '5,4%', '0%']);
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

test('a stretch of days, as short as it can be said', () => {
  const at = (d: string) => new Date(`${d}T00:00:00+07:00`).toISOString();
  const say = (from: string, to: string) => vnRange(at(from), at(to), at('2026-12-29'));
  expect(say('2026-11-01', '2026-11-30')).toBe('1 đến 29/11');
  expect(say('2026-11-25', '2026-12-04')).toBe('25/11 đến 3/12');
  expect(say('2026-11-05', '2026-11-06')).toBe('5/11');
  expect(say('2025-01-01', '2025-12-30')).toBe('1/1 đến 29/12/2025');
  expect(say('2025-12-30', '2026-01-02')).toBe('30/12/2025 đến 1/1/2026');
});

test('how long somebody waited', () => {
  expect([20_000, 6 * 60_000, 80 * 60_000, 120 * 60_000, 60 * 3_600_000].map(formatWait)).toEqual(['dưới 1 phút', '6 phút', '1 giờ 20 phút', '2 giờ', '2,5 ngày']);
});
