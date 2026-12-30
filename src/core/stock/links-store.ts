import { listingKey } from '../finance/cost-book';
import type { Database } from '../store/db';

export interface Listing {
  name: string;
  variant?: string;
}
export interface Link {
  shopId: string;
  key: string;
  name: string;
  variant: string;
  /** Null: the owner said that this isn't kept in stock. */
  goodsId: string | null;
}

/** Which goods each shop's products are. */
export class LinksStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The owner's word stands over a file's. Returns whether anything changed. */
  set(shopId: string, listing: Listing, goodsId: string | null, source: 'file' | 'owner'): boolean {
    const { changes } = this.db
      .prepare(
        `INSERT INTO listing_links (shop_id, listing_key, name, variant, goods_id, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (shop_id, listing_key) DO UPDATE SET goods_id = excluded.goods_id, source = excluded.source, created_at = excluded.created_at
         WHERE (excluded.source = 'owner' OR listing_links.source = 'file') AND (listing_links.goods_id IS NOT excluded.goods_id OR listing_links.source <> excluded.source)`,
      )
      .run(shopId, listingKey(listing), listing.name, listing.variant ?? '', goodsId, source, this.now().toISOString());
    return changes > 0;
  }

  remove(shopId: string, listing: Listing): void {
    this.db.prepare('DELETE FROM listing_links WHERE shop_id = ? AND listing_key = ?').run(shopId, listingKey(listing));
  }

  /** The shop now shows these listings as they should be: on sale, or sold out. */
  checked(listings: readonly { shopId: string; name: string; variant: string; onSale: boolean }[]): void {
    const at = this.now().toISOString();
    const keep = this.db.prepare(
      `INSERT INTO listing_checks (shop_id, listing_key, on_sale, checked_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (shop_id, listing_key) DO UPDATE SET on_sale = excluded.on_sale, checked_at = excluded.checked_at`,
    );
    for (const l of listings) keep.run(l.shopId, listingKey(l), l.onSale ? 1 : 0, at);
  }

  checks(): Map<string, { onSale: boolean; at: string }> {
    const rows = this.db.prepare('SELECT shop_id AS shopId, listing_key AS key, on_sale AS onSale, checked_at AS at FROM listing_checks').all() as { shopId: string; key: string; onSale: number; at: string }[];
    return new Map(rows.map((r) => [`${r.shopId}|${r.key}`, { onSale: r.onSale === 1, at: r.at }]));
  }

  all(): Link[] {
    return this.db.prepare('SELECT shop_id AS shopId, listing_key AS key, name, variant, goods_id AS goodsId FROM listing_links').all() as Link[];
  }
}
