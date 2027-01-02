import { randomUUID } from 'node:crypto';
import type { Database } from '../core/store/db';

export type RunOutcome = 'sent' | 'escalated' | 'blocked' | 'stale' | 'held' | 'handled' | 'refused' | 'invalid' | 'error' | 'paused';
export type RunTrigger = 'buyer' | 'instruction' | 'sweep';

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface RunRecord {
  shopId: string;
  conversationId: string;
  trigger: RunTrigger;
  model: string;
  servedBy: string | null;
  handbookVersion: string | null;
  /** What Claude saw: the turn text and the lookup tool calls. Never the API key. */
  input: unknown;
  decision: unknown | null;
  outcome: RunOutcome;
  error: string | null;
  usage: Usage | null;
  latencyMs: number;
}

interface Row {
  id: string;
  created_at: string;
  shop_id: string;
  conversation_id: string;
  trigger: RunTrigger;
  model: string;
  served_by: string | null;
  handbook_version: string | null;
  input_json: string;
  decision_json: string | null;
  outcome: RunOutcome;
  error: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  latency_ms: number;
}

const toRecord = (r: Row): RunRecord & { id: string; createdAt: string } => ({
  id: r.id,
  createdAt: r.created_at,
  shopId: r.shop_id,
  conversationId: r.conversation_id,
  trigger: r.trigger,
  model: r.model,
  servedBy: r.served_by,
  handbookVersion: r.handbook_version,
  input: JSON.parse(r.input_json) as unknown,
  decision: r.decision_json === null ? null : (JSON.parse(r.decision_json) as unknown),
  outcome: r.outcome,
  error: r.error,
  usage: r.input_tokens === null ? null : { input: r.input_tokens, output: r.output_tokens ?? 0, cacheRead: r.cache_read_tokens ?? 0, cacheWrite: r.cache_write_tokens ?? 0 },
  latencyMs: r.latency_ms,
});

/** Recorded autopilot runs (local only, like the messages they quote). */
export class RunsStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  record(r: RunRecord): string {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO autopilot_runs (id, created_at, shop_id, conversation_id, trigger, model, served_by, handbook_version, input_json, decision_json, outcome, error,
           input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, latency_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        this.now().toISOString(),
        r.shopId,
        r.conversationId,
        r.trigger,
        r.model,
        r.servedBy,
        r.handbookVersion,
        JSON.stringify(r.input),
        r.decision === null ? null : JSON.stringify(r.decision),
        r.outcome,
        r.error,
        r.usage?.input ?? null,
        r.usage?.output ?? null,
        r.usage?.cacheRead ?? null,
        r.usage?.cacheWrite ?? null,
        Math.round(r.latencyMs),
      );
    return id;
  }

  countSince(iso: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM autopilot_runs WHERE created_at >= ?').get(iso) as { n: number }).n;
  }

  /** Whether Claude answered after this moment, whatever it decided. */
  workedSince(iso: string): boolean {
    return this.db.prepare("SELECT 1 FROM autopilot_runs WHERE created_at > ? AND outcome <> 'error' LIMIT 1").get(iso) !== undefined;
  }

  summarySince(iso: string): { runs: number; byOutcome: Partial<Record<RunOutcome, number>>; usageByModel: Record<string, Usage> } {
    const byOutcome: Partial<Record<RunOutcome, number>> = {};
    for (const r of this.db.prepare('SELECT outcome, COUNT(*) AS n FROM autopilot_runs WHERE created_at >= ? GROUP BY outcome').all(iso) as { outcome: RunOutcome; n: number }[]) byOutcome[r.outcome] = r.n;
    const usageByModel: Record<string, Usage> = {};
    const rows = this.db
      .prepare(
        `SELECT model, SUM(input_tokens) AS i, SUM(output_tokens) AS o, SUM(cache_read_tokens) AS cr, SUM(cache_write_tokens) AS cw
         FROM autopilot_runs WHERE created_at >= ? AND input_tokens IS NOT NULL GROUP BY model`,
      )
      .all(iso) as { model: string; i: number; o: number; cr: number; cw: number }[];
    for (const r of rows) usageByModel[r.model] = { input: r.i, output: r.o, cacheRead: r.cr, cacheWrite: r.cw };
    return { runs: this.countSince(iso), byOutcome, usageByModel };
  }

  recent(limit: number): (RunRecord & { id: string; createdAt: string })[] {
    return (this.db.prepare('SELECT * FROM autopilot_runs ORDER BY created_at DESC, rowid DESC LIMIT ?').all(limit) as Row[]).map(toRecord);
  }

  prune(olderThanDays: number): number {
    const cutoff = new Date(this.now().getTime() - olderThanDays * 86_400_000).toISOString();
    return this.db.prepare('DELETE FROM autopilot_runs WHERE created_at < ?').run(cutoff).changes;
  }
}
