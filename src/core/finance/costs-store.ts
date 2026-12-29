import { randomUUID } from 'node:crypto';
import type { Database } from '../store/db';
import type { Platform } from '../domain';
import type { VnDate } from '../stats/period';
import type { Added, CostInput, CostKind, MoneySource } from './types';

export interface StoredCost {
  id: string;
  kind: CostKind;
  amount: number;
  spread: 'day' | 'month';
  onDay: VnDate;
  shopId: string | null;
  platform: Platform | null;
  note: string;
  source: MoneySource;
}

const COLUMNS = 'id, kind, amount, spread, on_day AS onDay, shop_id AS shopId, platform, note, source';

/** Costs that belong to no order: ads, rent, wages and the like. */
export class CostsStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** One typed in by a person. Returns its id. */
  add(c: CostInput): string {
    const id = randomUUID();
    this.insert(id, c, 'manual', null, null);
    return id;
  }

  /** A row that is already there is left alone, so a file can be read twice. */
  addFromFile(rows: readonly (CostInput & { naturalKey: string })[], importId?: string): Added {
    let added = 0;
    this.db.transaction(() => {
      for (const r of rows) added += this.insert(randomUUID(), r, 'file', r.naturalKey, importId ?? null);
    })();
    return { added, known: rows.length - added };
  }

  get(id: string): StoredCost | null {
    return (this.db.prepare(`SELECT ${COLUMNS} FROM costs WHERE id = ?`).get(id) as StoredCost | undefined) ?? null;
  }

  /** A row from a file keeps its key, so reading that file again doesn't undo the correction. */
  change(id: string, c: CostInput): void {
    this.db
      .prepare('UPDATE costs SET kind = ?, amount = ?, spread = ?, on_day = ?, platform = ?, shop_id = ?, note = ?, updated_at = ? WHERE id = ?')
      .run(c.kind, c.amount, c.spread, c.onDay, c.platform ?? null, c.shopId ?? null, c.note ?? '', this.now().toISOString(), id);
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM costs WHERE id = ?').run(id);
  }

  /** Those that touch these days, both included, newest first. A monthly one touches every day of its month. */
  touching(from: VnDate, to: VnDate): StoredCost[] {
    return this.db
      .prepare(
        `SELECT ${COLUMNS} FROM costs WHERE (spread = 'day' AND on_day BETWEEN ? AND ?) OR (spread = 'month' AND substr(on_day, 1, 7) BETWEEN ? AND ?)
         ORDER BY on_day DESC, created_at DESC, id`,
      )
      .all(from, to, from.slice(0, 7), to.slice(0, 7)) as StoredCost[];
  }

  private insert(id: string, c: CostInput, source: 'manual' | 'file', naturalKey: string | null, importId: string | null): number {
    const at = this.now().toISOString();
    return this.db
      .prepare(
        `INSERT INTO costs (id, kind, amount, spread, on_day, platform, shop_id, note, source, import_id, natural_key, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (natural_key) DO NOTHING`,
      )
      .run(id, c.kind, c.amount, c.spread, c.onDay, c.platform ?? null, c.shopId ?? null, c.note ?? '', source, importId, naturalKey, at, at).changes;
  }
}
