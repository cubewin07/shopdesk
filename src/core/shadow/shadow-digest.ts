import type { Database } from '../store/db';

/** What the shadow week saw in one window, for ShopManager and Sapo shops only. */
export interface ShadowDigest {
  buyerMessages: number;
  conversations: number;
  /** Detections ShopManager couldn't find (TikTok sync lag). */
  unmatched: number;
  /** Replies Claude would have sent by itself. */
  wouldAutoSend: number;
  /** Replies the owner approved or wrote, recorded instead of sent. */
  ownerApproved: number;
  escalated: number;
  templates: number;
}

/** `IN (…)` placeholders for a list of shop ids; an empty list matches nothing. */
export function inShops(ids: readonly string[]): string {
  return ids.length ? ids.map(() => '?').join(', ') : 'NULL';
}

/**
 * Counts the shadow week's traffic in [since, until) for the given shops. ISO timestamps.
 * `unmatched` counts ShopManager detections it couldn't find (they carry no shop).
 */
export function shadowDigest(db: Database, shopIds: readonly string[], since: string, until: string, opts: { unmatched?: boolean } = {}): ShadowDigest {
  const shops = inShops(shopIds);
  const one = (sql: string, ...args: string[]) => (db.prepare(sql).get(...args) as { n: number }).n;
  const dryRun = (origins: string) =>
    one(
      `SELECT COUNT(*) AS n FROM outbox o JOIN conversations c ON c.id = o.conversation_id
       WHERE o.created_at >= ? AND o.created_at < ? AND o.status = 'failed' AND o.error = 'dry_run'
         AND o.origin IN (${origins}) AND c.shop_id IN (${shops})`,
      since,
      until,
      ...shopIds,
    );
  const buyer = db
    .prepare(
      `SELECT COUNT(*) AS n, COUNT(DISTINCT conversation_id) AS c FROM messages
       WHERE sent_at >= ? AND sent_at < ? AND sender = 'buyer' AND shop_id IN (${shops})`,
    )
    .get(since, until, ...shopIds) as { n: number; c: number };
  return {
    buyerMessages: buyer.n,
    conversations: buyer.c,
    unmatched: opts.unmatched ? one("SELECT COUNT(*) AS n FROM audit_log WHERE ts >= ? AND ts < ? AND action = 'shopmanager.unmatched'", since, until) : 0,
    wouldAutoSend: dryRun("'ai_auto', 'ai_after_instruction'"),
    ownerApproved: dryRun("'human_app', 'owner_telegram'"),
    escalated: one(
      `SELECT COUNT(*) AS n FROM escalations e JOIN conversations c ON c.id = e.conversation_id
       WHERE e.created_at >= ? AND e.created_at < ? AND c.shop_id IN (${shops})`,
      since,
      until,
      ...shopIds,
    ),
    templates: one(`SELECT COUNT(*) AS n FROM audit_log WHERE ts >= ? AND ts < ? AND action = 'template.drafted' AND shop_id IN (${shops})`, since, until, ...shopIds),
  };
}
