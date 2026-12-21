import { expect, test, vi } from 'vitest';
import type { ShadowDigest } from '../../core/shadow/shadow-digest';
import { scheduleShadowDigest } from './shadow-digest-job';

const ZERO: ShadowDigest = { buyerMessages: 0, conversations: 0, unmatched: 0, wouldAutoSend: 0, ownerApproved: 0, escalated: 0, templates: 0 };

function setup(active: boolean) {
  let now = new Date('2026-12-21T03:00:00Z');
  const timers: { fn: () => void; ms: number }[] = [];
  const d = {
    active: vi.fn(() => active),
    digest: vi.fn((_since: string, _until: string) => ({ ...ZERO, buyerMessages: 3, conversations: 2 })),
    claude: vi.fn((_since: string) => ({ runs: 2, usd: 0.05 })),
    send: vi.fn((_text: string) => {}),
    audit: vi.fn((_details: unknown) => {}),
    now: () => now,
    setTimer: (fn: () => void, ms: number) => {
      timers.push({ fn, ms });
      return () => {};
    },
  };
  const stop = scheduleShadowDigest(d);
  const fire = () => {
    const t = timers.at(-1)!;
    now = new Date(now.getTime() + t.ms);
    t.fn();
  };
  return { d, timers, fire, stop };
}

test('at 21:30 Vietnam time it sends the last 24 hours, audits it, and schedules the next day', () => {
  const h = setup(true);
  expect(h.timers[0]!.ms).toBe(11.5 * 3_600_000);
  h.fire();
  expect(h.d.digest).toHaveBeenCalledWith('2026-12-20T14:30:00.000Z', '2026-12-21T14:30:00.000Z');
  expect(h.d.send.mock.calls[0]![0]).toContain('3 tin của khách trong 2 cuộc trò chuyện');
  expect(h.d.audit).toHaveBeenCalledWith(expect.objectContaining({ buyerMessages: 3 }));
  expect(h.timers).toHaveLength(2);
  expect(h.timers[1]!.ms).toBe(24 * 3_600_000);
});

test('outside the shadow week (dry run off or no ShopManager shops) it stays quiet but keeps its schedule', () => {
  const h = setup(false);
  h.fire();
  expect(h.d.send).not.toHaveBeenCalled();
  expect(h.d.digest).not.toHaveBeenCalled();
  expect(h.timers).toHaveLength(2);
});
