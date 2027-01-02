import type { Settings } from '../settings';
import { TELL_AGAIN_MS } from './alert-store';

/** How long Claude's duty session may be silent before the owner hears of it, in minutes. */
export const DUTY_ALERT_SETTING = 'telegram.dutyAlertMinutes';
const DEFAULT_DUTY_ALERT_MINUTES = 10;

/** A positive number from a setting, or the default. */
export function minutesSetting(settings: Settings, key: string, fallback: number): number {
  const n = Number(settings.get(key));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
export const dutyAlertMinutes = (settings: Settings): number => minutesSetting(settings, DUTY_ALERT_SETTING, DEFAULT_DUTY_ALERT_MINUTES);

/** `recent`: not waiting for events right now, but it was a moment ago. `unknown`: not seen since ShopDesk started. */
export type DutyState = 'not_needed' | 'on' | 'recent' | 'stopped' | 'unknown';

/** Whether Claude's duty session is there for the shops that count on it (spec §6.7). */
export function dutyState(d: { /** Shops in use that the session answers. */ served: number; onDuty: boolean; lastActivityAt: string | null; paused: boolean; minutes: number; now: number }): DutyState {
  if (d.served === 0) return 'not_needed'; // the autopilot has every shop: nobody expects a session
  if (d.onDuty) return 'on';
  if (d.paused) return 'not_needed';
  if (!d.lastActivityAt) return 'unknown';
  return d.now - Date.parse(d.lastActivityAt) <= d.minutes * 60_000 ? 'recent' : 'stopped';
}

/** The same alert at most once per 15 minutes. */
export class Throttle {
  private readonly last = new Map<string, number>();

  allows(key: string, now: number): boolean {
    const before = this.last.get(key);
    if (before !== undefined && now - before < TELL_AGAIN_MS) return false;
    this.last.set(key, now);
    return true;
  }
}
