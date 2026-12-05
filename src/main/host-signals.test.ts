import { expect, test } from 'vitest';
import { NetworkWatch } from './host-signals';

test('reports when the network comes back, with when it was lost', () => {
  let online = true;
  let clock = new Date('2026-12-05T09:00:00Z');
  const back: string[] = [];
  const watch = new NetworkWatch({ isOnline: () => online, now: () => clock, onBack: (since) => back.push(since) });
  watch.check();
  online = false;
  clock = new Date('2026-12-05T09:05:00Z');
  watch.check();
  clock = new Date('2026-12-05T09:06:00Z');
  watch.check();
  expect(back).toEqual([]);
  online = true;
  clock = new Date('2026-12-05T09:20:00Z');
  watch.check();
  watch.check();
  expect(back).toEqual(['2026-12-05T09:05:00.000Z']);
});
