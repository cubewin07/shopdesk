import type { ProductVariant } from '../../connectors/types';
import type { Database } from '../store/db';
import type { LinksStore } from './links-store';
import type { Matcher } from './matcher';
import type { Level } from './types';

/** A shop's product whose number on the platform no longer fits what can be sold. */
export interface ListingToChange {
  shopId: string;
  /** Null: ShopDesk has no product list of this shop, so it can't say what the listing shows. */
  platformProductId: string | null;
  goodsId: string;
  name: string;
  variant: string;
  /** What the platform showed when it was last read, and when that was: null, or when the owner last set it by hand. */
  listed: number | null;
  readAt: string;
  sellable: number;
  /** `oversell`: it promises more than there is. `sold_out`: it shows none while there are some. */
  why: 'oversell' | 'sold_out';
}

/**
 * Listings to change by hand (design §3). The scarcest first: what is gone, then what runs out soonest.
 * A listing below what can be sold is left alone; only an empty one costs sales.
 */
export function listingsToChange(db: Database, links: LinksStore, matcher: Matcher, levels: ReadonlyMap<string, Level>, daysLeft: (goodsId: string) => number | null): ListingToChange[] {
  const rows = db
    .prepare("SELECT p.shop_id AS shopId, p.platform_product_id AS id, p.name, p.variants_json AS variants, p.updated_at AS readAt FROM products p JOIN shops s ON s.id = p.shop_id AND s.deleted_at IS NULL AND s.platform <> 'store'")
    .all() as { shopId: string; id: string; name: string; variants: string | null; readAt: string | null }[];
  const out: ListingToChange[] = [];
  for (const p of rows) {
    for (const v of p.variants ? (JSON.parse(p.variants) as ProductVariant[]) : []) {
      const found = matcher.match(p.shopId, { name: p.name, variant: v.name, sku: v.sku });
      if (typeof found === 'string') continue;
      const sellable = Math.max(0, levels.get(found.goods.id)?.sellable ?? 0);
      const why = v.stock > sellable ? 'oversell' : v.stock === 0 && sellable > 0 ? 'sold_out' : null;
      if (why) out.push({ shopId: p.shopId, platformProductId: p.id, goodsId: found.goods.id, name: p.name, variant: v.name === p.name ? '' : v.name, listed: v.stock, readAt: p.readAt ?? '', sellable, why });
    }
  }
  out.push(...unreadListings(db, links, levels));
  const urgency = (l: ListingToChange) => (l.why === 'sold_out' ? 1e9 : l.sellable === 0 ? -1 : (daysLeft(l.goodsId) ?? 1e6));
  return out.toSorted((a, b) => urgency(a) - urgency(b) || a.sellable - b.sellable || (b.listed ?? 0) - (a.listed ?? 0));
}

/** Shops that sell online and have no product list here: only their links say what they offer. */
export const shopsWithoutProducts = (db: Database): string[] =>
  db.prepare("SELECT id FROM shops s WHERE deleted_at IS NULL AND platform <> 'store' AND NOT EXISTS (SELECT 1 FROM products p WHERE p.shop_id = s.id)").pluck().all() as string[];

/** Their goods sold out, or came back, since the owner last set the listing. */
function unreadListings(db: Database, links: LinksStore, levels: ReadonlyMap<string, Level>): ListingToChange[] {
  const shops = new Set(shopsWithoutProducts(db));
  const checks = links.checks();
  return links.all().flatMap((l): ListingToChange[] => {
    if (!l.goodsId || !shops.has(l.shopId)) return [];
    const check = checks.get(`${l.shopId}|${l.key}`);
    const sellable = Math.max(0, levels.get(l.goodsId)?.sellable ?? 0);
    if ((check?.onSale ?? true) === sellable > 0) return [];
    return [{ shopId: l.shopId, platformProductId: null, goodsId: l.goodsId, name: l.name, variant: l.variant, listed: null, readAt: check?.at ?? '', sellable, why: sellable > 0 ? 'sold_out' : 'oversell' }];
  });
}

