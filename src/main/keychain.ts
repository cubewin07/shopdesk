/** Chromium's helper processes quit when the main process gives no sign of life for 15 s. */
const HELPERS_AT_RISK_MS = 10_000;
/** A question that a person had to answer, as opposed to the usual few milliseconds. */
const WORTH_LOGGING_MS = 1_000;
export const SETTLE_MS = 1_000;

export interface KeychainDeps {
  /** safeStorage.isEncryptionAvailable: holds the whole process until macOS has an answer. */
  ask: () => boolean;
  log: (msg: string, details: unknown) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Gets the Keychain question out of the way before there is a window. After every update macOS asks
 * for the password again, because the app is signed for this Mac only, and nothing in ShopDesk runs
 * until it is answered. After a long wait Chromium's network process is gone, and a window that starts
 * loading before Chromium notices stays blank for good. So: ask first, then let Chromium replace it.
 */
export async function openKeychain({ ask, log, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: KeychainDeps): Promise<void> {
  const from = now();
  const available = ask();
  const waitedMs = now() - from;
  if (waitedMs >= WORTH_LOGGING_MS) log('keychain question answered', { waitedMs, available });
  if (waitedMs >= HELPERS_AT_RISK_MS) await sleep(SETTLE_MS);
}
