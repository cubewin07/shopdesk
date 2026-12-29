import { randomUUID } from 'node:crypto';
import type { Database } from '../store/db';
import type { Added, CostInput } from './types';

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
