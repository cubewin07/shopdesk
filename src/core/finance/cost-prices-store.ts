import { randomUUID } from 'node:crypto';
import { normalizeVi } from '../policy/normalize';
import type { Database } from '../store/db';
import type { Added, CostPriceInput, MoneySource } from './types';

const KEY = "COALESCE(shop_id, ''), COALESCE(sku, ''), name_norm, variant_norm, applies_from";

/** What each product costs the shop, from a day on. */
export class CostPricesStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The same product and day again corrects the price; another day starts a new one and leaves older orders alone. */
  add(rows: readonly CostPriceInput[], source: MoneySource): Added {
    const at = this.now().toISOString();
    const known = this.db.prepare("SELECT 1 FROM cost_prices WHERE COALESCE(shop_id, '') = ? AND COALESCE(sku, '') = ? AND name_norm = ? AND variant_norm = ? AND applies_from = ?");
    const upsert = this.db.prepare(
      `INSERT INTO cost_prices (id, shop_id, sku, name, variant, name_norm, variant_norm, cost, applies_from, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (${KEY}) DO UPDATE SET cost = excluded.cost, source = excluded.source, name = excluded.name, variant = excluded.variant`,
    );
    let added = 0;
    this.db.transaction(() => {
      for (const r of rows) {
        const [name, variant] = [normalizeVi(r.name), normalizeVi(r.variant ?? '')];
        if (!known.get(r.shopId ?? '', r.sku ?? '', name, variant, r.appliesFrom)) added += 1;
        upsert.run(randomUUID(), r.shopId ?? null, r.sku ?? null, r.name, r.variant ?? '', name, variant, r.cost, r.appliesFrom, source, at);
      }
    })();
    return { added, known: rows.length - added };
  }
}
