import { expect, test } from 'vitest';
import { covers, daysSpan, joinSpans } from './cover';

const at = (d: string) => Date.parse(d);

test('a day and an instant both cover their whole days in Vietnam', () => {
  const whole = { from: at('2026-11-30T17:00:00Z'), to: at('2026-12-02T17:00:00Z') };
  expect(daysSpan('2026-12-01', '2026-12-02')).toEqual(whole);
  expect(daysSpan('2026-12-01T05:00:00.000Z', '2026-12-02T01:00:00.000Z')).toEqual(whole);
});

test('files side by side cover the time together, a missing one leaves a gap', () => {
  const week = (from: string, to: string) => daysSpan(from, to);
  const near = joinSpans([week('2026-12-09', '2026-12-14'), week('2026-12-01', '2026-12-07')], 1);
  expect(near).toHaveLength(1);
  expect(covers(near, at('2026-12-02T00:00:00Z'), at('2026-12-13T00:00:00Z'))).toBe(true);
  const gap = joinSpans([week('2026-12-01', '2026-12-07'), week('2026-12-15', '2026-12-21')], 6);
  expect(gap).toHaveLength(2);
  expect(covers(gap, at('2026-12-02T00:00:00Z'), at('2026-12-16T00:00:00Z'))).toBe(false);
});
