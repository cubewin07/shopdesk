import { randomUUID } from 'node:crypto';
import { normalizeVi } from '../policy/normalize';
import type { Database } from '../store/db';
import type { CostRow } from './cost-book';
import type { Added, CostPriceInput, MoneySource } from './types';

const KEY = "COALESCE(shop_id, ''), COALESCE(sku, ''), name_norm, variant_norm, applies_from";

const COLUMNS = 'id, shop_id AS shopId, sku, name, variant, cost, applies_from AS appliesFrom';
const SAME = "COALESCE(shop_id, '') = ? AND COALESCE(sku, '') = ? AND name_norm = ? AND variant_norm = ? AND applies_from = ?";
const keyOf = (r: CostPriceInput) => [r.shopId ?? '', r.sku ?? '', normalizeVi(r.name), normalizeVi(r.variant ?? ''), r.appliesFrom] as const;

/** What each product costs the shop, from a day on. `created_at` is when a price was last said, so that an older file never undoes it. */
export class CostPricesStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The same product and day again corrects the price; another day starts a new one and leaves older orders alone. */
  add(rows: readonly CostPriceInput[], source: MoneySource): Added {
    const at = this.now().toISOString();
    const known = this.db.prepare(`SELECT 1 FROM cost_prices WHERE ${SAME}`);
    const upsert = this.db.prepare(
      `INSERT INTO cost_prices (id, shop_id, sku, name, variant, name_norm, variant_norm, cost, applies_from, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (${KEY}) DO UPDATE SET cost = excluded.cost, source = excluded.source, name = excluded.name, variant = excluded.variant, created_at = excluded.created_at`,
    );
    let added = 0;
    this.db.transaction(() => {
      for (const r of rows) {
        const key = keyOf(r);
        const [, , name, variant] = key;
        if (!known.get(...key)) added += 1;
        upsert.run(randomUUID(), r.shopId ?? null, r.sku ?? null, r.name, r.variant ?? '', name, variant, r.cost, r.appliesFrom, source, at);
      }
    })();
    return { added, known: rows.length - added };
  }

  all(): CostRow[] {
    return this.db.prepare(`SELECT ${COLUMNS} FROM cost_prices ORDER BY applies_from DESC, id`).all() as CostRow[];
  }

  get(id: string): CostRow | null {
    return (this.db.prepare(`SELECT ${COLUMNS} FROM cost_prices WHERE id = ?`).get(id) as CostRow | undefined) ?? null;
  }

  /** The row that adding `r` would correct. */
  same(r: CostPriceInput): CostRow | null {
    return (this.db.prepare(`SELECT ${COLUMNS} FROM cost_prices WHERE ${SAME}`).get(...keyOf(r)) as CostRow | undefined) ?? null;
  }

  /** Corrects a mistake: orders since that price's first day are worked out again. */
  correct(id: string, cost: number): void {
    this.db.prepare("UPDATE cost_prices SET cost = ?, source = 'manual', created_at = ? WHERE id = ?").run(cost, this.now().toISOString(), id);
  }

  remove(id: string): void {
    this.db.prepare('DELETE FROM cost_prices WHERE id = ?').run(id);
  }
}
