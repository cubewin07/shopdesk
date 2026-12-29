import { expect, test } from 'vitest';
import { certainMatches, type MatchableEntry, type MatchablePayout } from './bank-match';

const at = (d: string) => Date.parse(d);
const payout = (id: string, over: Partial<MatchablePayout> = {}): MatchablePayout => ({ id, paidAt: at('2026-12-10T03:00:00Z'), amount: 440_000, byHand: null, refused: [], ...over });
const entry = (id: string, over: Partial<MatchableEntry> = {}): MatchableEntry => ({ id, bookedAt: at('2026-12-11T02:00:00Z'), amount: 440_000, ...over });
const match = (p: MatchablePayout[], e: MatchableEntry[]) => Object.fromEntries(certainMatches(p, e));

test('one entry with the same amount, from the payout day up to 5 days later', () => {
  expect(match([payout('p')], [entry('e'), entry('other', { amount: 440_001 })])).toEqual({ p: 'e' });
  const booked = (d: string) => match([payout('p')], [entry('e', { bookedAt: at(d) })]);
  expect(booked('2026-12-09T16:59:59Z')).toEqual({}); // the evening before, in Vietnam
  expect(booked('2026-12-09T17:00:00Z')).toEqual({ p: 'e' }); // earlier the same day
  expect(booked('2026-12-15T16:59:59Z')).toEqual({ p: 'e' });
  expect(booked('2026-12-15T17:00:00Z')).toEqual({});
});

test('any doubt leaves it to the owner', () => {
  expect(match([payout('p')], [entry('e1'), entry('e2')])).toEqual({});
  expect(match([payout('p1'), payout('p2')], [entry('e')])).toEqual({});
  // p1 fits only e1, but e1 fits p2 as well.
  expect(match([payout('p1'), payout('p2', { paidAt: at('2026-12-08T03:00:00Z') })], [entry('e1'), entry('e2', { bookedAt: at('2026-12-09T02:00:00Z') })])).toEqual({});
});

test('what the owner matched is settled, so the other one of two is certain', () => {
  expect(match([payout('p1', { byHand: 'e1' }), payout('p2')], [entry('e1'), entry('e2')])).toEqual({ p2: 'e2' });
});

test('a match the owner undid is not made again, nor handed to another payout', () => {
  expect(match([payout('p', { refused: ['e'] })], [entry('e')])).toEqual({});
  expect(match([payout('p1', { refused: ['e'] }), payout('p2')], [entry('e')])).toEqual({});
});

test('a payout that takes money back has no money in to find', () => {
  expect(match([payout('p', { amount: -5_000 })], [entry('e', { amount: -5_000 })])).toEqual({});
});
