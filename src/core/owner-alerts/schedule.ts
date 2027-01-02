import { isQuiet, minutesOf, type ServiceSettings } from '../stats/service-settings';
import { DAY_MS, HOUR_MS, vnDayStart } from '../stats/vn-time';

const MIN = 60_000;
/** A morning summary that was missed is still worth showing this long. */
const MORNING_LASTS = 12 * HOUR_MS;
/** What came in during the quiet hours waits for the morning summary when that is this near. */
const WAIT_FOR_MORNING = 3 * HOUR_MS;
const BEFORE_QUIET_MIN = 5;

type Times = Pick<ServiceSettings, 'quiet' | 'morning' | 'evening'>;

/** When the two summaries of `t`'s day are due. One that was set inside the quiet hours moves to their end, or to just before them. */
export function summaryTimes(t: number, s: Times): { morning: number | null; evening: number | null } {
  const day = vnDayStart(t);
  const at = (time: string) => day + minutesOf(time) * MIN;
  const quiet = (time: string) => isQuiet(at(time), s.quiet);
  return {
    morning: s.morning === null ? null : at(quiet(s.morning) ? s.quiet!.to : s.morning),
    evening: s.evening === null ? null : quiet(s.evening) ? day + ((minutesOf(s.quiet!.from) * MIN - BEFORE_QUIET_MIN * MIN + DAY_MS) % DAY_MS) : at(s.evening),
  };
}

export function morningDue(t: number, s: Times): boolean {
  const { morning } = summaryTimes(t, s);
  return morning !== null && t >= morning && t < morning + MORNING_LASTS && !isQuiet(t, s.quiet);
}

/** Until the quiet hours or midnight: the day's results aren't worth a late evening. */
export function eveningDue(t: number, s: Times): boolean {
  const { evening } = summaryTimes(t, s);
  return evening !== null && t >= evening && !isQuiet(t, s.quiet);
}

/** Whether the morning summary that isn't shown yet is near enough to say what the night brought. */
export function morningIsNear(t: number, s: Times): boolean {
  const { morning } = summaryTimes(t, s);
  return morning !== null && morning - t <= WAIT_FOR_MORNING && t < morning + MORNING_LASTS;
}

/** Until when a deadline falls before the owner can act on it tomorrow. */
export function tomorrowMorning(t: number, s: Times): number {
  const next = t + DAY_MS;
  return (summaryTimes(next, s).morning ?? vnDayStart(next) + 8 * HOUR_MS) + 3 * HOUR_MS;
}
