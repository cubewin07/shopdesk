import type { Product, ProductVariant } from '../../connectors/types';
import { normalizeVi } from '../policy/normalize';
import type { Database } from '../store/db';

export interface StoredProduct extends Product {
  shopId: string;
  updatedAt: string;
}

interface Row {
  shop_id: string;
  platform_product_id: string;
  name: string;
  variants_json: string | null;
  updated_at: string | null;
}

const toProduct = (r: Row): StoredProduct => ({
  shopId: r.shop_id,
  platformProductId: r.platform_product_id,
  name: r.name,
  variants: r.variants_json ? (JSON.parse(r.variants_json) as ProductVariant[]) : [],
  updatedAt: r.updated_at ?? '',
});

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Read-only product facts (G5): the only source Claude may quote prices and stock from. */
export class ProductsStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  upsert(shopId: string, p: Product): void {
    this.db
      .prepare(
        `INSERT INTO products (shop_id, platform_product_id, name, name_norm, variants_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (shop_id, platform_product_id) DO UPDATE SET
           name = excluded.name, name_norm = excluded.name_norm, variants_json = excluded.variants_json, updated_at = excluded.updated_at`,
      )
      .run(shopId, p.platformProductId, p.name, normalizeVi(p.name), JSON.stringify(p.variants), this.now().toISOString());
  }

  /** A shop's complete product listing: upsert each one and drop those the shop no longer sells. */
  replaceAll(shopId: string, list: readonly Product[]): void {
    this.db.transaction(() => {
      for (const p of list) this.upsert(shopId, p);
      const keep = new Set(list.map((p) => p.platformProductId));
      const ids = this.db.prepare('SELECT platform_product_id AS id FROM products WHERE shop_id = ?').all(shopId) as { id: string }[];
      const del = this.db.prepare('DELETE FROM products WHERE shop_id = ? AND platform_product_id = ?');
      for (const { id } of ids) if (!keep.has(id)) del.run(shopId, id);
    })();
  }

  /** Accent- and case-insensitive substring search over product names. */
  search(q: { shopId?: string; query: string; limit?: number }): StoredProduct[] {
    const args: unknown[] = [`%${escapeLike(normalizeVi(q.query))}%`];
    let sql = `SELECT p.* FROM products p JOIN shops s ON s.id = p.shop_id AND s.deleted_at IS NULL WHERE p.name_norm LIKE ? ESCAPE '\\'`;
    if (q.shopId) {
      sql += ' AND p.shop_id = ?';
      args.push(q.shopId);
    }
    sql += ' ORDER BY p.name_norm LIMIT ?';
    return (this.db.prepare(sql).all(...args, q.limit ?? 50) as Row[]).map(toProduct);
  }

  get(shopId: string, platformProductId: string): StoredProduct | null {
    const row = this.db.prepare('SELECT * FROM products WHERE shop_id = ? AND platform_product_id = ?').get(shopId, platformProductId) as Row | undefined;
    return row ? toProduct(row) : null;
  }
}
