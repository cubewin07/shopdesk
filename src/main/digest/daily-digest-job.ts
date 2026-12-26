import { nextDigestAt } from '../../core/shadow/schedule';

const DAY_MS = 86_400_000;

/** One evening's summary: the Telegram text and what to audit. */
export interface Digest {
  text: string;
  action: string;
  details: unknown;
}

/**
 * The ShopManager rollout's daily Telegram digest at 21:30 Vietnam time, covering the last 24 hours.
 * `compose` picks the stage's digest (shadow week, approve-all), or null to stay quiet. Returns a stop function.
 */
export function scheduleDailyDigest(d: {
  compose: (since: string, until: string) => Digest | null;
  send: (text: string) => void;
  audit: (action: string, details: unknown) => void;
  now?: () => Date;
  setTimer?: (fn: () => void, ms: number) => () => void;
}): () => void {
  const now = d.now ?? (() => new Date());
  const setTimer =
    d.setTimer ??
    ((fn, ms) => {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    });
  let cancel = () => {};
  let target = now();
  // From the last target, not only the clock: a timer can fire a moment early, and would then pick the
  // same evening again and send the digest twice.
  const arm = () => {
    const at = now();
    target = nextDigestAt(at > target ? at : target);
    cancel = setTimer(fire, target.getTime() - at.getTime());
  };
  const fire = () => {
    const until = now();
    const digest = d.compose(new Date(until.getTime() - DAY_MS).toISOString(), until.toISOString());
    if (digest) {
      d.send(digest.text);
      d.audit(digest.action, digest.details);
    }
    arm();
  };
  arm();
  return () => cancel();
}
