import type { PlatformReturn, ReturnStage } from '../../connectors/types';
import type { Database } from '../store/db';

/** Nothing is decided yet: the shop, the buyer or the platform still has to do something. */
export const OPEN_STAGES: readonly ReturnStage[] = ['coming', 'check', 'review', 'shopee', 'disputed', 'claiming', 'unknown'];

/** What a return looked like when a read found it changed. */
export interface ReturnChange extends Pick<PlatformReturn, 'stage' | 'stageRaw' | 'refund' | 'compensation' | 'goodsBackAt' | 'replyBy'> {
  seenAt: string;
}
export interface StoredReturn extends PlatformReturn {
  shopId: string;
  firstSeenAt: string;
  changedAt: string;
  /** Oldest first, the first sight included. */
  history: ReturnChange[];
}
export interface ReturnReads {
  /** When ShopDesk began to follow this shop's returns. */
  beganAt: string;
  readAt: string;
  fullAt: string | null;
}

interface Row {
  return_key: string;
  platform_order_id: string;
  kind: PlatformReturn['kind'];
  code: string;
  stage: ReturnStage;
  stage_raw: string;
  hint: string;
  reason: string;
  solution: string;
  refund: number | null;
  compensation: number | null;
  delivered: number;
  goods_moving: number;
  goods_back_at: string | null;
  reply_by: string | null;
  items_json: string;
  first_seen_at: string;
  changed_at: string;
}
type ChangeRow = Pick<Row, 'return_key' | 'stage' | 'stage_raw' | 'refund' | 'compensation' | 'goods_back_at' | 'reply_by'> & { seen_at: string };

/** Returns and failed deliveries as the platform tells them, with every change. */
export class ReturnsStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Keeps a read. Returns the orders of what is new or changed. One that the read leaves out stays: a list has an end. */
  record(shopId: string, list: readonly PlatformReturn[], read: { full: boolean; complete: boolean }): string[] {
    const at = this.now().toISOString();
    const known = this.db.prepare('SELECT stage_raw, refund, compensation, goods_back_at, reply_by FROM returns WHERE shop_id = ? AND return_key = ?');
    const save = this.db.prepare(
      `INSERT INTO returns (shop_id, return_key, platform_order_id, kind, code, stage, stage_raw, hint, reason, solution, refund, compensation, delivered, goods_moving, goods_back_at, reply_by, items_json, first_seen_at, changed_at)
       VALUES (@shopId, @key, @platformOrderId, @kind, @code, @stage, @stageRaw, @hint, @reason, @solution, @refund, @compensation, @delivered, @goodsMoving, @goodsBackAt, @replyBy, @items, @at, @at)
       ON CONFLICT (shop_id, return_key) DO UPDATE SET stage = excluded.stage, stage_raw = excluded.stage_raw, hint = excluded.hint, reason = excluded.reason, solution = excluded.solution,
         refund = excluded.refund, compensation = excluded.compensation, delivered = excluded.delivered, goods_moving = excluded.goods_moving, goods_back_at = excluded.goods_back_at, reply_by = excluded.reply_by, items_json = excluded.items_json,
         changed_at = CASE WHEN @changed THEN excluded.changed_at ELSE changed_at END`,
    );
    const change = this.db.prepare(
      `INSERT INTO return_changes (shop_id, return_key, stage, stage_raw, refund, compensation, goods_back_at, reply_by, seen_at)
       VALUES (@shopId, @key, @stage, @stageRaw, @refund, @compensation, @goodsBackAt, @replyBy, @at)`,
    );
    const changed = new Set<string>();
    this.db.transaction(() => {
      for (const r of list) {
        const was = known.get(shopId, r.key) as Pick<Row, 'stage_raw' | 'refund' | 'compensation' | 'goods_back_at' | 'reply_by'> | undefined;
        const same = was && was.stage_raw === r.stageRaw && was.refund === r.refund && was.compensation === r.compensation && was.goods_back_at === r.goodsBackAt && was.reply_by === r.replyBy;
        const row = { ...r, shopId, at, delivered: Number(r.delivered), goodsMoving: Number(r.goodsMoving), items: JSON.stringify(r.items), changed: Number(!same) };
        save.run(row);
        if (same) continue;
        change.run(row);
        changed.add(r.platformOrderId);
      }
      if (read.complete)
        this.db
          .prepare('INSERT INTO return_reads (shop_id, began_at, read_at, full_at) VALUES (@shopId, @at, @at, @fullAt) ON CONFLICT (shop_id) DO UPDATE SET read_at = excluded.read_at, full_at = COALESCE(excluded.full_at, full_at)')
          .run({ shopId, at, fullAt: read.full ? at : null });
    })();
    return [...changed];
  }

  /** Every return of a shop, in the order they were first seen. */
  of(shopId: string): StoredReturn[] {
    const changes = Map.groupBy(this.db.prepare('SELECT * FROM return_changes WHERE shop_id = ? ORDER BY id').all(shopId) as ChangeRow[], (c) => c.return_key);
    const rows = this.db.prepare('SELECT * FROM returns WHERE shop_id = ? ORDER BY first_seen_at, rowid').all(shopId) as Row[];
    return rows.map((r) => ({
      shopId,
      key: r.return_key,
      kind: r.kind,
      platformOrderId: r.platform_order_id,
      code: r.code,
      stage: r.stage,
      stageRaw: r.stage_raw,
      hint: r.hint,
      reason: r.reason,
      solution: r.solution,
      refund: r.refund,
      compensation: r.compensation,
      delivered: r.delivered === 1,
      goodsMoving: r.goods_moving === 1,
      goodsBackAt: r.goods_back_at,
      replyBy: r.reply_by,
      items: JSON.parse(r.items_json) as PlatformReturn['items'],
      firstSeenAt: r.first_seen_at,
      changedAt: r.changed_at,
      history: (changes.get(r.return_key) ?? []).map((c) => ({ stage: c.stage, stageRaw: c.stage_raw, refund: c.refund, compensation: c.compensation, goodsBackAt: c.goods_back_at, replyBy: c.reply_by, seenAt: c.seen_at })),
    }));
  }

  /** Null: this shop's returns have never been read whole. */
  readsOf(shopId: string): ReturnReads | null {
    return (this.db.prepare('SELECT began_at AS beganAt, read_at AS readAt, full_at AS fullAt FROM return_reads WHERE shop_id = ?').get(shopId) as ReturnReads | undefined) ?? null;
  }
}
