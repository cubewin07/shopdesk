/** Vietnam has one time zone and no daylight saving. Statistics use the platforms' day, not the computer's. */
const OFFSET_MS = 7 * 3_600_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** Midnight in Vietnam at or before `t`, as epoch ms. */
export function vnDayStart(t: number): number {
  return Math.floor((t + OFFSET_MS) / DAY_MS) * DAY_MS - OFFSET_MS;
}
