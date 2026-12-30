import { randomUUID } from 'node:crypto';
import { skuKey } from '../finance/cost-book';
import { normalizeVi } from '../policy/normalize';
import type { Database } from '../store/db';
import { GoodsInputSchema, type Goods, type GoodsInput, type Part, type PriceList } from './types';

interface Row {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  unit: string;
  min_stock: number | null;
  active: number;
}

/** The goods in the warehouse, what combos are made of, and their price lists. */
export class GoodsStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The same SKU again changes the goods. What the input leaves out stays as it was. */
  save(raw: GoodsInput): string {
    const g = GoodsInputSchema.parse(raw);
    const known = this.db.prepare('SELECT id, barcode, min_stock FROM goods WHERE sku_key = ?').get(skuKey(g.sku)) as Pick<Row, 'id' | 'barcode' | 'min_stock'> | undefined;
    const id = known?.id ?? randomUUID();
    const barcode = g.barcode === undefined ? (known?.barcode ?? null) : g.barcode || null;
    const minStock = g.minStock === undefined ? (known?.min_stock ?? null) : g.minStock;
    const at = this.now().toISOString();
    this.db
      .prepare(
        `INSERT INTO goods (id, sku, sku_key, barcode, name, unit, min_stock, active, search_norm, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET sku = excluded.sku, barcode = excluded.barcode, name = excluded.name, unit = excluded.unit, min_stock = excluded.min_stock,
           active = excluded.active, search_norm = excluded.search_norm, updated_at = excluded.updated_at`,
      )
      .run(id, g.sku, skuKey(g.sku), barcode, g.name, g.unit, minStock, g.active ? 1 : 0, normalizeVi([g.name, g.sku, barcode ?? ''].join(' ')), at, at);
    return id;
  }

  /** The goods keep their stock, links and prices under another code. */
  renameSku(id: string, sku: string): void {
    this.db.prepare('UPDATE goods SET sku = ?, sku_key = ? WHERE id = ?').run(sku.trim(), skuKey(sku), id);
  }

  setMinStock(id: string, minStock: number | null): void {
    this.db.prepare('UPDATE goods SET min_stock = ?, updated_at = ? WHERE id = ?').run(minStock, this.now().toISOString(), id);
  }

  /** What a combo is made of; nothing makes it plain goods again. A combo inside a combo isn't kept. */
  setParts(id: string, parts: readonly Part[]): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM goods_parts WHERE goods_id = ?').run(id);
      if (parts.length === 0) return;
      const combos = this.db.prepare('SELECT 1 FROM goods_parts WHERE goods_id = ?');
      if (parts.some((p) => p.goodsId === id || combos.get(p.goodsId)) || this.db.prepare('SELECT 1 FROM goods_parts WHERE part_id = ?').get(id)) throw new Error('a combo inside a combo');
      if (this.db.prepare('SELECT 1 FROM stock_moves WHERE goods_id = ? GROUP BY goods_id HAVING SUM(quantity) <> 0').get(id)) throw new Error('goods with stock of their own');
      const add = this.db.prepare('INSERT INTO goods_parts (goods_id, part_id, quantity) VALUES (?, ?, ?)');
      for (const p of parts) add.run(id, p.goodsId, p.quantity);
    })();
  }

  all(): Goods[] {
    const parts = new Map<string, Part[]>();
    for (const p of this.db.prepare('SELECT goods_id AS id, part_id AS goodsId, quantity FROM goods_parts ORDER BY rowid').all() as (Part & { id: string })[])
      parts.set(p.id, [...(parts.get(p.id) ?? []), { goodsId: p.goodsId, quantity: p.quantity }]);
    return (this.db.prepare('SELECT * FROM goods ORDER BY name COLLATE NOCASE, sku').all() as Row[]).map((r) => ({
      id: r.id,
      sku: r.sku,
      barcode: r.barcode,
      name: r.name,
      unit: r.unit,
      minStock: r.min_stock,
      active: r.active === 1,
      parts: parts.get(r.id) ?? [],
    }));
  }

  idOfSku(sku: string | null | undefined): string | null {
    const key = skuKey(sku);
    return key ? ((this.db.prepare('SELECT id FROM goods WHERE sku_key = ?').pluck().get(key) as string | undefined) ?? null) : null;
  }

  priceLists(): PriceList[] {
    return this.db.prepare('SELECT id, name FROM price_lists ORDER BY position, name').all() as PriceList[];
  }

  /** The list of that name, made when there is none. */
  priceList(name: string): string {
    const known = this.db.prepare('SELECT id FROM price_lists WHERE name = ?').pluck().get(name) as string | undefined;
    if (known) return known;
    const id = randomUUID();
    this.db.prepare('INSERT INTO price_lists (id, name, position) SELECT ?, ?, COALESCE(MAX(position), 0) + 1 FROM price_lists').run(id, name);
    return id;
  }

  /** Null takes the goods off that list. */
  setPrice(goodsId: string, listId: string, price: number | null): void {
    if (price === null) this.db.prepare('DELETE FROM goods_prices WHERE goods_id = ? AND list_id = ?').run(goodsId, listId);
    else this.db.prepare('INSERT INTO goods_prices (goods_id, list_id, price) VALUES (?, ?, ?) ON CONFLICT (goods_id, list_id) DO UPDATE SET price = excluded.price').run(goodsId, listId, price);
  }

  prices(): { goodsId: string; listId: string; price: number }[] {
    return this.db.prepare('SELECT goods_id AS goodsId, list_id AS listId, price FROM goods_prices').all() as { goodsId: string; listId: string; price: number }[];
  }
}
