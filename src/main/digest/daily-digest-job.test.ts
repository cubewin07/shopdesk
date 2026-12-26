import { expect, test, vi } from 'vitest';
import { scheduleDailyDigest, type Digest } from './daily-digest-job';

function setup(compose: (since: string, until: string) => Digest | null) {
  let now = new Date('2026-12-21T03:00:00Z');
  const timers: { fn: () => void; ms: number }[] = [];
  const d = {
    compose: vi.fn(compose),
    send: vi.fn((_text: string) => {}),
    audit: vi.fn((_action: string, _details: unknown) => {}),
    now: () => now,
    setTimer: (fn: () => void, ms: number) => {
      timers.push({ fn, ms });
      return () => {};
    },
  };
  scheduleDailyDigest(d);
  const fire = (early = 0) => {
    const t = timers.at(-1)!;
    now = new Date(now.getTime() + t.ms - early);
    t.fn();
  };
  return { d, timers, fire };
}

test('at 21:30 Vietnam time it sends the last 24 hours, audits it, and schedules the next day', () => {
  const h = setup(() => ({ text: 'tổng kết', action: 'shopmanager.shadow_digest', details: { buyerMessages: 3 } }));
  expect(h.timers[0]!.ms).toBe(11.5 * 3_600_000);
  h.fire();
  expect(h.d.compose).toHaveBeenCalledWith('2026-12-20T14:30:00.000Z', '2026-12-21T14:30:00.000Z');
  expect(h.d.send).toHaveBeenCalledWith('tổng kết');
  expect(h.d.audit).toHaveBeenCalledWith('shopmanager.shadow_digest', { buyerMessages: 3 });
  expect(h.timers).toHaveLength(2);
  expect(h.timers[1]!.ms).toBe(24 * 3_600_000);
});

test('when there is nothing to report for the current stage it stays quiet but keeps its schedule', () => {
  const h = setup(() => null);
  h.fire();
  expect(h.d.send).not.toHaveBeenCalled();
  expect(h.timers).toHaveLength(2);
});

test('a timer that fires a moment early (the clock was adjusted) does not send the digest twice', () => {
  const h = setup(() => ({ text: 'tổng kết', action: 'rollout.digest', details: {} }));
  h.fire(150);
  expect(h.timers[1]!.ms).toBe(24 * 3_600_000 + 150);
});
