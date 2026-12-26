import { hasDataConnector, shopStage, type Shop } from '../../core/domain';
import { approvalDigest } from '../../core/shadow/approval-digest';
import { shadowDigest } from '../../core/shadow/shadow-digest';
import type { Database } from '../../core/store/db';
import type { ShopsRepo } from '../../core/store/shops-repo';
import { escapeHtml } from '../../telegram/cards';
import { tg } from '../../telegram/strings.vi';
import type { Digest } from './daily-digest-job';

/** The shop names under a section's title line. */
function named(text: string, shops: Shop[]): string {
  const [title, ...rest] = text.split('\n');
  return [title, `🏪 ${shops.map((s) => escapeHtml(s.displayName)).join(', ')}`, ...rest].join('\n');
}

/**
 * The evening digest across rollout stages (phase 7): a Chạy thử section for real connected shops
 * in dry run (and ShopManager shops while ShopManager dry-runs), a Duyệt hết section for those in
 * approve-all. Null when no real connected shop is in either stage.
 */
export function composeRolloutDigest(d: {
  db: Database;
  repo: Pick<ShopsRepo, 'list'>;
  shopManager: () => { enabled: boolean; dryRun: boolean };
  claude: (since: string) => { runs: number; usd: number };
}): (since: string, until: string) => Digest | null {
  return (since, until) => {
    const sm = d.shopManager();
    const real = d.repo.list().filter((s) => s.platform !== 'fake' && hasDataConnector(s));
    const inShadow = (s: Shop) => shopStage(s) === 'shadow' || (s.shopManagerId !== null && sm.enabled && sm.dryRun && s.mode !== 'off');
    const shadow = real.filter(inShadow);
    const approve = real.filter((s) => !inShadow(s) && shopStage(s) === 'approve_all');
    if (shadow.length === 0 && approve.length === 0) return null;

    const claude = d.claude(since);
    const sections: string[] = [];
    const details: Record<string, unknown> = {};
    if (shadow.length) {
      const counts = shadowDigest(d.db, shadow.map((s) => s.id), since, until, { unmatched: shadow.some((s) => s.shopManagerId !== null) });
      sections.push(named(tg.shadowDigest(counts, approve.length ? null : claude), shadow));
      details.shadow = { shops: shadow.map((s) => s.id), ...counts };
    }
    if (approve.length) {
      const counts = approvalDigest(d.db, approve.map((s) => s.id), since, until);
      sections.push(named(tg.approvalDigest(counts, claude), approve));
      details.approveAll = { shops: approve.map((s) => s.id), ...counts };
    }
    return { text: sections.join('\n\n'), action: 'rollout.digest', details };
  };
}
