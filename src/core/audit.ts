import type { Database } from './store/db';

export type AuditActor = 'claude' | 'owner' | 'operator' | 'system';

export interface AuditEntry {
  id: number;
  ts: string;
  actor: AuditActor;
  action: string;
  shopId: string | null;
  conversationId: string | null;
  details: unknown;
}

interface AuditRow {
  id: number;
  ts: string;
  actor: AuditActor;
  action: string;
  shop_id: string | null;
  conversation_id: string | null;
  details_json: string | null;
}

export class AuditLog {
  constructor(private readonly db: Database) {}

  record(entry: { actor: AuditActor; action: string; shopId?: string; conversationId?: string; details?: unknown }): void {
    this.db
      .prepare('INSERT INTO audit_log (ts, actor, action, shop_id, conversation_id, details_json) VALUES (?, ?, ?, ?, ?, ?)')
      .run(
        new Date().toISOString(),
        entry.actor,
        entry.action,
        entry.shopId ?? null,
        entry.conversationId ?? null,
        entry.details === undefined ? null : JSON.stringify(entry.details),
      );
  }

  recent(limit: number): AuditEntry[] {
    const rows = this.db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit) as AuditRow[];
    return rows.map((r) => ({
      id: r.id,
      ts: r.ts,
      actor: r.actor,
      action: r.action,
      shopId: r.shop_id,
      conversationId: r.conversation_id,
      details: r.details_json === null ? null : (JSON.parse(r.details_json) as unknown),
    }));
  }
}
