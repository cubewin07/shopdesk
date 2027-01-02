import { beforeEach, expect, test } from 'vitest';
import { EventBus } from '../events';
import { Settings } from '../settings';
import { openDb } from '../store/db';
import { DEFAULT_SERVICE_SETTINGS, isQuiet, saveServiceSettings, serviceSettings, type ServiceSettings } from './service-settings';

let settings: Settings;
beforeEach(() => {
  settings = new Settings(openDb(':memory:'), new EventBus());
});
/** A time of day in Vietnam. */
const vn = (time: string) => Date.parse(`2026-12-22T${time}:00.000+07:00`);

test('15 minutes and quiet nights to start with; what is saved comes back', () => {
  expect(serviceSettings(settings)).toEqual(DEFAULT_SERVICE_SETTINGS);
  expect(DEFAULT_SERVICE_SETTINGS).toMatchObject({ waitMinutes: 15, lowRatings: 3, lowShare: 20, ratingDays: 30, morning: '08:00', evening: '21:30' });
  expect(Object.values(DEFAULT_SERVICE_SETTINGS.alerts)).toEqual(Array(8).fill(true));
  const mine: ServiceSettings = { waitMinutes: 60, quiet: null, lowRatings: 5, lowShare: 30, ratingDays: 7, alerts: { ...DEFAULT_SERVICE_SETTINGS.alerts, order: false }, morning: null, evening: '20:00' };
  saveServiceSettings(settings, mine);
  expect(serviceSettings(settings)).toEqual(mine);
});

test('settings saved before alerts could be chosen are kept, with the new ones at their defaults', () => {
  settings.set('service.warnings', JSON.stringify({ waitMinutes: 30, quiet: null, lowRatings: 5, lowShare: 10, ratingDays: 90 }));
  expect(serviceSettings(settings)).toEqual({ waitMinutes: 30, quiet: null, lowRatings: 5, lowShare: 10, ratingDays: 90, alerts: DEFAULT_SERVICE_SETTINGS.alerts, morning: '08:00', evening: '21:30' });
});

test('a value that makes no sense is refused, and a stored one falls back to the defaults', () => {
  for (const wrong of [{ waitMinutes: 0 }, { lowRatings: 1 }, { quiet: { from: '22:00', to: '22:00' } }, { quiet: { from: '25:00', to: '07:00' } }])
    expect(() => saveServiceSettings(settings, { ...DEFAULT_SERVICE_SETTINGS, ...wrong } as ServiceSettings)).toThrow();
  settings.set('service.warnings', '{"waitMinutes":');
  expect(serviceSettings(settings)).toEqual(DEFAULT_SERVICE_SETTINGS);
});

test('quiet hours past midnight, within a day, and none', () => {
  const night = { from: '22:00', to: '07:00' };
  expect(['21:59', '22:00', '03:00', '06:59', '07:00'].map((t) => isQuiet(vn(t), night))).toEqual([false, true, true, true, false]);
  const noon = { from: '12:00', to: '13:30' };
  expect(['11:59', '12:00', '13:29', '13:30'].map((t) => isQuiet(vn(t), noon))).toEqual([false, true, true, false]);
  expect(isQuiet(vn('03:00'), null)).toBe(false);
});
