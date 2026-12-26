import { expect, test } from 'vitest';
import { nextDigestAt } from './schedule';

// Vietnam is UTC+7 all year: 21:30 there is 14:30 UTC.
test('the digest goes at 21:30 Vietnam time, today if that is still ahead, else tomorrow', () => {
  expect(nextDigestAt(new Date('2026-12-21T03:00:00Z')).toISOString()).toBe('2026-12-21T14:30:00.000Z');
  expect(nextDigestAt(new Date('2026-12-21T14:30:00Z')).toISOString()).toBe('2026-12-22T14:30:00.000Z');
  // 01:00 on the 22nd in Vietnam is still the 21st in UTC
  expect(nextDigestAt(new Date('2026-12-21T18:00:00Z')).toISOString()).toBe('2026-12-22T14:30:00.000Z');
});
