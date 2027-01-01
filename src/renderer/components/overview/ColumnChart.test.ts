import { expect, test } from 'vitest';
import { beforeLine } from './ColumnChart';

const line = (...before: (number | null)[]) => beforeLine(before.map((b, i) => ({ key: String(i), value: null, before: b })), (v) => 100 - v);

test('the period before is one line through the middle of its columns', () => {
  expect(line(10, 0, 40)).toBe('M0.5 90L1.5 100L2.5 60');
});

test('it breaks where nothing is known, never falls to 0, and a lone column is a dot', () => {
  expect(line(10, 20, null, 30, null, 5, 6)).toBe('M0.5 90L1.5 80M3.5 70h0M5.5 95L6.5 94');
  expect(line(null, null)).toBe('');
  expect(beforeLine([{ key: 'a', value: 3 }], (v) => v)).toBe('');
});
