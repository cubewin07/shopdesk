import { z } from 'zod';
import type { Settings } from '../settings';
import { DAY_MS, vnDayStart } from './vn-time';

/** Cài đặt → Chăm sóc khách: when the owner is warned about waiting buyers and badly rated products. */
const KEY = 'service.warnings';
export const WAIT_MINUTES = [10, 15, 30, 60, 120] as const;
/** At least two: one bad review never warns. */
export const LOW_RATINGS = [2, 3, 5, 10] as const;
export const LOW_SHARES = [10, 20, 30, 50] as const;
export const RATING_DAYS = [7, 30, 90] as const;

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const oneOf = <T extends readonly number[]>(list: T) => z.number().refine((n): n is T[number] => list.includes(n));

export const ServiceSettingsSchema = z.object({
  waitMinutes: oneOf(WAIT_MINUTES),
  /** No notifications between these times in Vietnam; null: at any hour. */
  quiet: z.object({ from: Time, to: Time }).refine((q) => q.from !== q.to).nullable(),
  /** A product is badly rated with at least this many low ratings… */
  lowRatings: oneOf(LOW_RATINGS),
  /** …that are at least this share of its ratings, in percent… */
  lowShare: oneOf(LOW_SHARES),
  /** …over the last so many days. */
  ratingDays: oneOf(RATING_DAYS),
});
export type ServiceSettings = z.infer<typeof ServiceSettingsSchema>;

export const DEFAULT_SERVICE_SETTINGS: ServiceSettings = { waitMinutes: 30, quiet: { from: '22:00', to: '07:00' }, lowRatings: 3, lowShare: 20, ratingDays: 30 };

export function serviceSettings(settings: Settings): ServiceSettings {
  const raw = settings.get(KEY);
  if (raw === null) return DEFAULT_SERVICE_SETTINGS;
  try {
    return ServiceSettingsSchema.parse(JSON.parse(raw));
  } catch {
    return DEFAULT_SERVICE_SETTINGS;
  }
}

export const saveServiceSettings = (settings: Settings, value: ServiceSettings): void => settings.set(KEY, JSON.stringify(ServiceSettingsSchema.parse(value)));

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Whether `t` falls in the quiet hours, which may run past midnight. The end itself is not quiet. */
export function isQuiet(t: number, quiet: ServiceSettings['quiet']): boolean {
  if (!quiet) return false;
  const now = ((t - vnDayStart(t)) % DAY_MS) / 60_000;
  const [from, to] = [minutesOf(quiet.from), minutesOf(quiet.to)];
  return from < to ? now >= from && now < to : now >= from || now < to;
}
