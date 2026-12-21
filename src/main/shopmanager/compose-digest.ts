import { approvalDigest } from '../../core/shadow/approval-digest';
import { shadowDigest } from '../../core/shadow/shadow-digest';
import type { Database } from '../../core/store/db';
import type { ShopsRepo } from '../../core/store/shops-repo';
import { tg } from '../../telegram/strings.vi';
import type { Digest } from './daily-digest-job';

/**
 * The digest for the ShopManager rollout's current stage: the shadow week while dry run is on,
 * approve-all once it is off. Nothing while the engine is off or serves no shop.
 */
export function composeRolloutDigest(d: {
  db: Database;
  repo: Pick<ShopsRepo, 'list'>;
  config: { enabled: boolean; dryRun: boolean };
  claude: (since: string) => { runs: number; usd: number };
}): (since: string, until: string) => Digest | null {
  return (since, until) => {
    if (!d.config.enabled || !d.repo.list().some((s) => s.shopManagerId !== null)) return null;
    if (d.config.dryRun) {
      const details = shadowDigest(d.db, since, until);
      return { text: tg.shadowDigest(details, d.claude(since)), action: 'shopmanager.shadow_digest', details };
    }
    const details = approvalDigest(d.db, since, until);
    return { text: tg.approvalDigest(details, d.claude(since)), action: 'shopmanager.approval_digest', details };
  };
}
