import { expect, test } from 'vitest';
import { eveningDue, morningDue, morningIsNear, summaryTimes, tomorrowMorning } from './schedule';

const vn = (time: string, day = '22') => Date.parse(`2026-12-${day}T${time}:00.000+07:00`);
const night = { quiet: { from: '22:00', to: '07:00' }, morning: '08:00', evening: '21:30' };

test('both summaries at their own time', () => {
  expect(summaryTimes(vn('15:00'), night)).toEqual({ morning: vn('08:00'), evening: vn('21:30') });
  expect(['07:59', '08:00', '19:59', '20:00'].map((t) => morningDue(vn(t), night))).toEqual([false, true, true, false]);
  expect(['21:29', '21:30', '21:59', '22:00'].map((t) => eveningDue(vn(t), night))).toEqual([false, true, true, false]);
});

test('a summary set inside the quiet hours moves out of them', () => {
  const s = { quiet: { from: '21:00', to: '09:00' }, morning: '08:00', evening: '21:30' };
  expect(summaryTimes(vn('15:00'), s)).toEqual({ morning: vn('09:00'), evening: vn('20:55') });
  expect(summaryTimes(vn('15:00'), { ...s, quiet: { from: '00:00', to: '07:00' }, evening: '00:30' }).evening).toBe(vn('23:55'));
});

test('off is never due, and no quiet hours hold nothing back', () => {
  const off = { ...night, morning: null, evening: null };
  expect([morningDue(vn('09:00'), off), eveningDue(vn('21:40'), off), morningIsNear(vn('07:30'), off)]).toEqual([false, false, false]);
  expect(eveningDue(vn('23:30'), { ...night, quiet: null })).toBe(true);
});

test('the night waits for a morning summary within three hours', () => {
  expect(['04:59', '05:00', '07:00', '08:01'].map((t) => morningIsNear(vn(t), night))).toEqual([false, true, true, true]);
});

test('tomorrow morning ends three hours after its summary', () => {
  expect(tomorrowMorning(vn('21:30'), night)).toBe(vn('11:00', '23'));
  expect(tomorrowMorning(vn('21:30'), { ...night, morning: null })).toBe(vn('11:00', '23'));
});
