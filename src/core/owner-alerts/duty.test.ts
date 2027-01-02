import { expect, test } from 'vitest';
import { EventBus } from '../events';
import { Settings } from '../settings';
import { openDb } from '../store/db';
import { dutyAlertMinutes, dutyState, Throttle } from './duty';

const NOW = Date.parse('2027-01-05T03:00:00.000Z');
const state = (over: Partial<Parameters<typeof dutyState>[0]>) => dutyState({ served: 1, onDuty: false, lastActivityAt: new Date(NOW - 11 * 60_000).toISOString(), paused: false, minutes: 10, now: NOW, ...over });

test('a session that has gone quiet for longer than the limit has stopped', () => {
  expect(state({})).toBe('stopped');
  expect(state({ minutes: 11 })).toBe('recent');
  expect(state({ onDuty: true })).toBe('on');
});

test('nobody expects a session when no shop needs one, or the owner paused Claude', () => {
  expect(state({ served: 0 })).toBe('not_needed');
  expect(state({ paused: true })).toBe('not_needed');
  expect(state({ lastActivityAt: null })).toBe('unknown');
});

test('the limit is 10 minutes unless a setting says otherwise', () => {
  const settings = new Settings(openDb(':memory:'), new EventBus());
  expect(dutyAlertMinutes(settings)).toBe(10);
  settings.set('telegram.dutyAlertMinutes', '25');
  expect(dutyAlertMinutes(settings)).toBe(25);
  settings.set('telegram.dutyAlertMinutes', '-1');
  expect(dutyAlertMinutes(settings)).toBe(10);
});

test('the same alert passes once per 15 minutes', () => {
  const t = new Throttle();
  expect([t.allows('a', NOW), t.allows('b', NOW), t.allows('a', NOW + 14 * 60_000), t.allows('a', NOW + 15 * 60_000)]).toEqual([true, true, false, true]);
});
