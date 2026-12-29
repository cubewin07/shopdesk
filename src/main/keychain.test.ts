import { expect, test, vi } from 'vitest';
import { openKeychain, SETTLE_MS } from './keychain';

function setup(waitMs: number, available = true) {
  let now = 0;
  const steps: string[] = [];
  const log = vi.fn();
  const done = openKeychain({
    ask: () => {
      steps.push('ask');
      now += waitMs;
      return available;
    },
    now: () => now,
    sleep: async (ms) => void steps.push(`sleep ${ms}`),
    log,
  });
  return { done, steps, log };
}

test('goes straight on when macOS answers at once', async () => {
  const { done, steps, log } = setup(40);
  await done;
  expect(steps).toEqual(['ask']);
  expect(log).not.toHaveBeenCalled();
});

test('after a long wait, gives Chromium time to replace the helpers that quit', async () => {
  const { done, steps, log } = setup(16_000);
  await done;
  expect(steps).toEqual(['ask', `sleep ${SETTLE_MS}`]);
  expect(log).toHaveBeenCalledWith('keychain question answered', { waitedMs: 16_000, available: true });
});

test('a refusal does not stop ShopDesk from opening', async () => {
  const { done, log } = setup(5_000, false);
  await expect(done).resolves.toBeUndefined();
  expect(log).toHaveBeenCalledWith('keychain question answered', { waitedMs: 5_000, available: false });
});
