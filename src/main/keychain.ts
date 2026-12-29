/** Chromium's helper processes quit when the main process gives no sign of life for 15 s. */
const HELPERS_AT_RISK_MS = 10_000;
/** A question that a person had to answer, as opposed to the usual few milliseconds. */
const WORTH_LOGGING_MS = 1_000;
export const PROBE_MS = 500;
export const PROBES = 40;

export interface KeychainDeps {
  /** safeStorage.isEncryptionAvailable: holds the whole process until macOS has an answer. */
  ask: () => boolean;
  /** Any small request to Chromium's network process. One sent to a process that has quit is never answered. */
  network: () => Promise<unknown>;
  log: (msg: string, details: unknown) => void;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Gets the Keychain question out of the way before there is a window. After every update macOS asks
 * for the password again, because the app is signed for this Mac only, and nothing in ShopDesk runs
 * until it is answered. After a long wait Chromium's network process is gone, and a window that starts
 * loading before Chromium has replaced it stays blank for good. So: ask first, then wait for a sign of
 * life from the network process.
 */
export async function openKeychain({ ask, network, log }: KeychainDeps): Promise<void> {
  const from = Date.now();
  const available = ask();
  const answeredAt = Date.now();
  const waitedMs = answeredAt - from;
  if (waitedMs >= WORTH_LOGGING_MS) log('keychain question answered', { waitedMs, available });
  if (waitedMs < HELPERS_AT_RISK_MS) return;

  let answered = false;
  for (let i = 0; i < PROBES && !answered; i++) {
    const reply = network().then(
      () => true,
      () => sleep(PROBE_MS).then(() => false),
    );
    answered = await Promise.race([reply, sleep(PROBE_MS).then(() => false)]);
  }
  log('network process ready', { answered, afterMs: Date.now() - answeredAt });
}
