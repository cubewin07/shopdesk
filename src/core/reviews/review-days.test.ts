import { expect, test } from 'vitest';
import { periodWindow } from '../stats/period';
import { lastDays } from './review-days';

test('the last 30 days are the same days as the period "30 ngày"', () => {
  for (const at of ['2026-02-03T16:59:00.000Z', '2026-02-03T17:00:00.000Z', '2026-02-04T05:00:00.000Z']) {
    expect(lastDays(30, Date.parse(at))).toBe(periodWindow({ kind: '30d' }, Date.parse(at)).from);
  }
});
