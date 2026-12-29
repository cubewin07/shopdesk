import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openKeychain, PROBE_MS, PROBES } from './keychain';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const never = () => new Promise<void>(() => {});

/** `probes`: what Chromium's network process does with each request, the last one repeated. */
async function open(waitMs: number, probes: (() => Promise<unknown>)[] = [async () => 0], available = true) {
  const log = vi.fn();
  const network = vi.fn(() => probes[Math.min(network.mock.calls.length, probes.length) - 1]!());
  const ask = () => {
    vi.setSystemTime(Date.now() + waitMs);
    return available;
  };
  const done = openKeychain({ ask, network, log });
  await vi.runAllTimersAsync();
  await done;
  return { network, log };
}

test('goes straight on when macOS answers at once', async () => {
  const { network, log } = await open(40);
  expect(network).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
});

test('after a long wait, asks again until Chromium has replaced the process that quit', async () => {
  const { network, log } = await open(16_000, [never, () => Promise.reject(new Error('gone')), async () => 0]);
  expect(network).toHaveBeenCalledTimes(3);
  expect(log).toHaveBeenCalledWith('keychain question answered', { waitedMs: 16_000, available: true });
  expect(log).toHaveBeenCalledWith('network process ready', { answered: true, afterMs: 2 * PROBE_MS });
});

test('opens anyway when the network process never answers', async () => {
  const { network, log } = await open(16_000, [never]);
  expect(network).toHaveBeenCalledTimes(PROBES);
  expect(log).toHaveBeenCalledWith('network process ready', { answered: false, afterMs: PROBES * PROBE_MS });
});

test('a refusal does not stop ShopDesk from opening', async () => {
  const { log } = await open(5_000, undefined, false);
  expect(log).toHaveBeenCalledWith('keychain question answered', { waitedMs: 5_000, available: false });
});
