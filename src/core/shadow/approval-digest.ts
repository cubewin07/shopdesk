import type { Database } from '../store/db';
import { inShops } from './shadow-digest';

/** How the owner handled drafts in one window of approve-all (rollout step 3), ShopManager and Sapo shops only. */
export interface ApprovalDigest {
  /** Escalations opened. */
  drafts: number;
  sentAsIs: number;
  edited: number;
  ignored: number;
  expired: number;
  /** Still waiting for the owner at the end of the window, whenever opened. */
  waiting: number;
  /** Messages that reached buyers. */
  sent: number;
  holdingSent: number;
  /** Sends that failed for real (dry runs excluded). */
  failed: number;
}

/** Counts approve-all traffic in [since, until) for the given shops. ISO timestamps. */
export function approvalDigest(db: Database, shopIds: readonly string[], since: string, until: string): ApprovalDigest {
  const shops = inShops(shopIds);
  const ESC = `FROM escalations e JOIN conversations c ON c.id = e.conversation_id WHERE c.shop_id IN (${shops})`;
  const OUT = `FROM outbox o JOIN conversations c ON c.id = o.conversation_id WHERE c.shop_id IN (${shops})`;
  const one = (sql: string, ...args: string[]) => (db.prepare(sql).get(...shopIds, ...args) as { n: number }).n;
  const resolved = (status: string) => one(`SELECT COUNT(*) AS n ${ESC} AND e.status = ? AND e.resolved_at >= ? AND e.resolved_at < ?`, status, since, until);
  return {
    drafts: one(`SELECT COUNT(*) AS n ${ESC} AND e.created_at >= ? AND e.created_at < ?`, since, until),
    sentAsIs: resolved('sent_draft'),
    edited: resolved('sent_edited'),
    ignored: resolved('ignored'),
    expired: resolved('expired'),
    waiting: one(`SELECT COUNT(*) AS n ${ESC} AND e.status = 'pending' AND e.created_at < ?`, until),
    sent: one(`SELECT COUNT(*) AS n ${OUT} AND o.status = 'sent' AND o.created_at >= ? AND o.created_at < ?`, since, until),
    holdingSent: (db
      .prepare(
        `SELECT COUNT(*) AS n FROM audit_log WHERE shop_id IN (${shops}) AND action = 'escalation.holding'
           AND json_extract(details_json, '$.result') = 'queued' AND ts >= ? AND ts < ?`,
      )
      .get(...shopIds, since, until) as { n: number }).n,
    failed: one(`SELECT COUNT(*) AS n ${OUT} AND o.status = 'failed' AND COALESCE(o.error, '') <> 'dry_run' AND o.created_at >= ? AND o.created_at < ?`, since, until),
  };
}
