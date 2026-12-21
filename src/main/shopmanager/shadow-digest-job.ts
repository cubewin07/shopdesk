import type { ShadowDigest } from '../../core/shadow/shadow-digest';
import { nextDigestAt } from '../../core/shadow/schedule';
import { tg } from '../../telegram/strings.vi';

const DAY_MS = 86_400_000;

/**
 * The shadow week's daily Telegram digest at 21:30 Vietnam time, covering the last 24 hours.
 * Quiet whenever `active()` is false (dry run off, or no ShopManager shops). Returns a stop function.
 */
export function scheduleShadowDigest(d: {
  active: () => boolean;
  digest: (since: string, until: string) => ShadowDigest;
  claude: (since: string) => { runs: number; usd: number };
  send: (text: string) => void;
  audit: (details: ShadowDigest) => void;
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
  const arm = () => {
    const at = now();
    cancel = setTimer(fire, nextDigestAt(at).getTime() - at.getTime());
  };
  const fire = () => {
    if (d.active()) {
      const until = now();
      const since = new Date(until.getTime() - DAY_MS).toISOString();
      const digest = d.digest(since, until.toISOString());
      d.send(tg.shadowDigest(digest, d.claude(since)));
      d.audit(digest);
    }
    arm();
  };
  arm();
  return () => cancel();
}
