import { describe, expect, test } from 'vitest';
import { PeriodSpecSchema, periodWindow, vnDate, type PeriodSpec } from './period';

// Tuesday 29/12/2026, 15:02 in Vietnam
const NOW = Date.parse('2026-12-29T08:02:00.000Z');
/** A moment as Vietnam's clock shows it. */
const vn = (t: number) => new Date(t + 7 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ');
const span = (spec: PeriodSpec, now = NOW) => {
  const w = periodWindow(spec, now);
  return { now: `${vn(w.from)} → ${vn(w.to)}`, before: `${vn(w.previousFrom)} → ${vn(w.previousTo)}`, chartTo: vn(w.chartTo) };
};

describe('what a period covers, and what it is compared with', () => {
  test('today: until now, against the same hours of yesterday', () => {
    expect(span({ kind: 'today' })).toEqual({ now: '2026-12-29 00:00 → 2026-12-29 15:02', before: '2026-12-28 00:00 → 2026-12-28 15:02', chartTo: '2026-12-30 00:00' });
  });
  test('yesterday: the whole day', () => {
    expect(span({ kind: 'yesterday' })).toEqual({ now: '2026-12-28 00:00 → 2026-12-29 00:00', before: '2026-12-27 00:00 → 2026-12-28 00:00', chartTo: '2026-12-29 00:00' });
  });
  test('7 days include today', () => {
    expect(span({ kind: '7d' })).toMatchObject({ now: '2026-12-23 00:00 → 2026-12-29 15:02', before: '2026-12-16 00:00 → 2026-12-22 15:02' });
  });
  test('a week starts on Monday', () => {
    expect(span({ kind: 'week' })).toEqual({ now: '2026-12-28 00:00 → 2026-12-29 15:02', before: '2026-12-21 00:00 → 2026-12-22 15:02', chartTo: '2027-01-04 00:00' });
  });
  test('this month: against the same days of last month', () => {
    expect(span({ kind: 'month' })).toEqual({ now: '2026-12-01 00:00 → 2026-12-29 15:02', before: '2026-11-01 00:00 → 2026-11-29 15:02', chartTo: '2027-01-01 00:00' });
  });
  test('the earlier month never runs past its own end', () => {
    expect(span({ kind: 'month' }, Date.parse('2026-03-31T05:00:00.000Z')).before).toBe('2026-02-01 00:00 → 2026-03-01 00:00');
  });
  test('last month: whole, against the whole month before', () => {
    expect(span({ kind: 'last_month' })).toEqual({ now: '2026-11-01 00:00 → 2026-12-01 00:00', before: '2026-10-01 00:00 → 2026-11-01 00:00', chartTo: '2026-12-01 00:00' });
  });
  test('last month in January is December', () => {
    expect(span({ kind: 'last_month' }, Date.parse('2027-01-10T05:00:00.000Z')).now).toBe('2026-12-01 00:00 → 2027-01-01 00:00');
  });
  test('quarter and year', () => {
    expect(span({ kind: 'quarter' })).toMatchObject({ now: '2026-10-01 00:00 → 2026-12-29 15:02', before: '2026-07-01 00:00 → 2026-09-28 15:02' });
    expect(span({ kind: 'year' })).toMatchObject({ now: '2026-01-01 00:00 → 2026-12-29 15:02', before: '2025-01-01 00:00 → 2025-12-29 15:02' });
  });
  test('chosen dates: both days included, against as many days before', () => {
    expect(span({ kind: 'custom', from: '2026-11-10', to: '2026-11-19' })).toEqual({ now: '2026-11-10 00:00 → 2026-11-20 00:00', before: '2026-10-31 00:00 → 2026-11-10 00:00', chartTo: '2026-11-20 00:00' });
  });
  test('chosen dates that end today run until now', () => {
    expect(span({ kind: 'custom', from: '2026-12-28', to: '2026-12-29' })).toMatchObject({ now: '2026-12-28 00:00 → 2026-12-29 15:02', before: '2026-12-26 00:00 → 2026-12-27 15:02' });
  });
});

describe('the columns of the board', () => {
  const columns = (spec: PeriodSpec, bucket?: 'day' | 'week' | 'month') => periodWindow(spec, NOW, bucket);
  test('hours for one day, days for a month, weeks for a quarter, months for a year', () => {
    expect(columns({ kind: 'today' })).toMatchObject({ bucket: 'hour', buckets: ['hour'] });
    expect(columns({ kind: 'month' })).toMatchObject({ bucket: 'day', buckets: ['day', 'week'] });
    expect(columns({ kind: 'quarter' })).toMatchObject({ bucket: 'week', buckets: ['week', 'month'] });
    expect(columns({ kind: 'year' })).toMatchObject({ bucket: 'month', buckets: ['week', 'month'] });
  });
  test('edges are the start of each column, then the end', () => {
    const w = columns({ kind: 'month' });
    expect(w.edges).toHaveLength(32);
    expect([vn(w.edges[0]!), vn(w.edges[31]!)]).toEqual(['2026-12-01 00:00', '2027-01-01 00:00']);
  });
  test('weeks start on Monday, except where the period cuts one', () => {
    expect(columns({ kind: 'month' }, 'week').edges.map(vn)).toEqual(['2026-12-01 00:00', '2026-12-07 00:00', '2026-12-14 00:00', '2026-12-21 00:00', '2026-12-28 00:00', '2027-01-01 00:00']);
  });
  test('a year has its twelve months, and the year before lines up with them', () => {
    const w = columns({ kind: 'year' });
    expect(w.edges).toHaveLength(13);
    expect(w.previousEdges.map(vn).slice(0, 3)).toEqual(['2025-01-01 00:00', '2025-02-01 00:00', '2025-03-01 00:00']);
  });
  test('an unsuitable choice falls back to the usual one', () => {
    expect(columns({ kind: 'today' }, 'month').bucket).toBe('hour');
  });
  test('earlier weeks are as many days into their period as the weeks they stand beside', () => {
    // 1 to 6 December beside 1 to 6 November, not beside its first Sunday; the last column never holds two weeks.
    const w = columns({ kind: 'month' }, 'week');
    expect(w.previousEdges.map(vn)).toEqual(['2026-11-01 00:00', '2026-11-07 00:00', '2026-11-14 00:00', '2026-11-21 00:00', '2026-11-28 00:00', '2026-12-01 00:00']);
  });
  test('there are as many earlier columns as columns', () => {
    for (const kind of ['today', '7d', '30d', 'week', 'month', 'last_month', 'quarter', 'year'] as const) {
      const w = columns({ kind });
      expect(w.previousEdges, kind).toHaveLength(w.edges.length);
    }
  });
});

describe('what the page may ask for', () => {
  const ok = (v: unknown) => PeriodSpecSchema.safeParse(v).success;
  test('known periods and real dates only', () => {
    expect(ok({ kind: 'month' })).toBe(true);
    expect(ok({ kind: 'decade' })).toBe(false);
    expect(ok({ kind: 'custom', from: '2026-11-01', to: '2026-11-30' })).toBe(true);
    expect(ok({ kind: 'custom', from: '2026-02-30', to: '2026-03-01' })).toBe(false);
    expect(ok({ kind: 'custom', from: '2026-11-30', to: '2026-11-01' })).toBe(false);
    expect(ok({ kind: 'custom', from: '2020-01-01', to: '2026-01-01' })).toBe(false);
  });
});

test('the date in Vietnam', () => {
  expect(vnDate(Date.parse('2026-12-28T17:00:00.000Z'))).toBe('2026-12-29');
  expect(vnDate(Date.parse('2026-12-28T16:59:59.000Z'))).toBe('2026-12-28');
});
