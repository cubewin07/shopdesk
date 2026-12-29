import { DAY_MS, vnDayStart } from '../stats/vn-time';

/** How far back ShopDesk shows ratings, and reads them. */
export const REVIEW_DAYS = 90;

/** The start of the last `days` days in Vietnam, today being one of them. */
export const lastDays = (days: number, now: number): number => vnDayStart(now) - (days - 1) * DAY_MS;
