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
  /** `platformOf` tags every entry about a shop with its platform (owner's logging request, 2026-12-12). */
  constructor(
    private readonly db: Database,
    private readonly platformOf?: (shopId: string) => string | null,
  ) {}

  record(entry: { actor: AuditActor; action: string; shopId?: string; conversationId?: string; details?: unknown }): void {
    const platform = entry.shopId ? (this.platformOf?.(entry.shopId) ?? null) : null;
    const details =
      platform === null
        ? entry.details
        : entry.details === undefined || entry.details === null
          ? { platform }
          : typeof entry.details === 'object' && !Array.isArray(entry.details)
            ? { ...(entry.details as Record<string, unknown>), platform }
            : { value: entry.details, platform };
    this.db
      .prepare('INSERT INTO audit_log (ts, actor, action, shop_id, conversation_id, details_json) VALUES (?, ?, ?, ?, ?, ?)')
      .run(
        new Date().toISOString(),
        entry.actor,
        entry.action,
        entry.shopId ?? null,
        entry.conversationId ?? null,
        details === undefined ? null : JSON.stringify(details),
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
