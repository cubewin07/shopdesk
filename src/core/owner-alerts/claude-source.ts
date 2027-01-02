import { z } from 'zod';
import type { Shop } from '../domain';
import type { DutyHolder } from '../duty';
import type { AutopilotAlert, EventBus } from '../events';
import type { Settings } from '../settings';
import { dutyAlertMinutes, dutyState } from './duty';
import type { Found, Source } from './types';

const KINDS = ['invalid_key', 'unreachable', 'daily_limit', 'rejected'] as const satisfies readonly AutopilotAlert[];
/** The autopilot says once that something is wrong; ShopDesk may be started again before it is put right. */
const KEY = 'ownerAlerts.autopilot';
const Trouble = z.object({ kind: z.enum(KINDS), at: z.string() });

export interface ClaudeDeps {
  bus: EventBus;
  settings: Settings;
  shops: { list(): readonly Shop[] };
  roster: { holder(shopId: string): DutyHolder };
  /** EventFeed's view of Claude's duty session. */
  duty: () => { onDuty: boolean; lastActivityAt: string | null };
  autopilot: () => { enabled: boolean; keyInvalid: boolean };
  /** Whether the autopilot got an answer from Claude after this moment. */
  workedSince: (iso: string) => boolean;
  now?: () => number;
}

/** Claude isn't answering: the duty session went quiet, or the autopilot can't go on. */
export function claudeSource(d: ClaudeDeps): Source {
  const now = d.now ?? Date.now;
  d.bus.on('autopilot.alert', ({ kind }) => d.settings.set(KEY, JSON.stringify({ kind, at: new Date(now()).toISOString() })));

  const trouble = () => {
    try {
      return Trouble.parse(JSON.parse(d.settings.get(KEY) ?? 'null'));
    } catch {
      return null;
    }
  };
  const over = (t: z.infer<typeof Trouble>, answering: number): boolean => {
    if (answering === 0) return true;
    const { enabled, keyInvalid } = d.autopilot();
    if (t.kind === 'invalid_key') return !keyInvalid;
    if (t.kind === 'daily_limit') return enabled;
    return !enabled || d.workedSince(t.at);
  };
  return {
    name: 'claude',
    on: ['autopilot.alert', 'autopilot.changed', 'claude.paused', 'duty.changed'],
    every: 60_000,
    read: () => {
      const inUse = d.shops.list().filter((s) => s.mode !== 'off');
      const served = inUse.filter((s) => d.roster.holder(s.id) === 'mcp').length;
      const state = dutyState({ ...d.duty(), served, paused: d.settings.isPaused(), minutes: dutyAlertMinutes(d.settings), now: now() });
      // Since a start nobody knows whether the session is gone: what was said before it stays.
      const known = state === 'unknown' ? d.settings.get(`${KEY}.duty`) === '1' : state === 'stopped';
      if (state !== 'unknown') d.settings.set(`${KEY}.duty`, known ? '1' : '0');
      const t = trouble();
      const found: Found[] = known ? [{ key: 'claude:duty', problem: { kind: 'claude', state: 'off_duty' } }] : [];
      if (t && !over(t, inUse.length - served)) found.push({ key: `claude:autopilot:${t.kind}`, problem: { kind: 'claude', state: t.kind } });
      return found;
    },
  };
}
