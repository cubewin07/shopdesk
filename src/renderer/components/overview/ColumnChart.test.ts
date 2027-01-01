import { expect, test } from 'vitest';
import { beforeLevels } from './ColumnChart';

const levels = (...before: (number | null)[]) => beforeLevels(before.map((b, i) => ({ key: String(i), value: null, before: b })), (v) => 100 - v);

test('the period before is a level on each column', () => {
  expect(levels(10, 40)).toBe('M0.1 90h0.8M1.1 60h0.8');
});

test('nothing is drawn where it is not known, or where there was nothing', () => {
  expect(levels(10, null, 0, 30)).toBe('M0.1 90h0.8M3.1 70h0.8');
  expect(levels(null, null)).toBe('');
  expect(beforeLevels([{ key: 'a', value: 3 }], (v) => v)).toBe('');
});
