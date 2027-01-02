import type { ProductVariant } from '../../connectors/types';
import type { Database } from '../store/db';
import type { LinksStore } from './links-store';
import { listingKey } from '../finance/cost-book';
import type { Matcher } from './matcher';
import type { Level, UnknownListing } from './types';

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

/** Something a shop offers that nobody has linked: ShopDesk can't tell whether its number is right. */
export interface UnlinkedListing {
  shopId: string;
  name: string;
  variant: string;
  sku: string | null;
  price: number | null;
  listed: number;
  /** Pieces ordered lately: of this variant, and of the whole product. Many orders don't name the variant. */
  sold: number;
  soldInAll: number;
}

interface ProductRow {
  shopId: string;
  id: string;
  name: string;
  variants: string | null;
  readAt: string | null;
}
const productsOf = (db: Database) =>
  db
    .prepare("SELECT p.shop_id AS shopId, p.platform_product_id AS id, p.name, p.variants_json AS variants, p.updated_at AS readAt FROM products p JOIN shops s ON s.id = p.shop_id AND s.deleted_at IS NULL AND s.platform <> 'store'")
    .all() as ProductRow[];
const variantsOf = (p: ProductRow) => (p.variants ? (JSON.parse(p.variants) as ProductVariant[]) : []);
const variantName = (p: ProductRow, v: ProductVariant) => (v.name === p.name ? '' : v.name);

/** How much of what a shop offers ShopDesk can compare with stock. */
export interface LinkedShare {
  shopId: string;
  /** Variants on sale, and those of them that are linked or that the owner doesn't keep in stock. Null: its products can't be read. */
  onSale: number | null;
  linked: number;
  /** Listings that sold and took nothing from stock. */
  soldUnlinked: number;
}

/** In the order the shops are kept. */
export function linkedShares(db: Database, links: LinksStore, matcher: Matcher, sold: readonly UnknownListing[]): LinkedShare[] {
  const products = Map.groupBy(productsOf(db), (p) => p.shopId);
  const named = Map.groupBy(links.all(), (l) => l.shopId);
  const shops = db.prepare("SELECT id FROM shops WHERE deleted_at IS NULL AND platform <> 'store' ORDER BY created_at, rowid").pluck().all() as string[];
  return shops.map((shopId) => {
    const soldUnlinked = sold.filter((u) => u.shopId === shopId).length;
    const mine = products.get(shopId);
    if (!mine) return { shopId, onSale: null, linked: named.get(shopId)?.length ?? 0, soldUnlinked };
    const onSale = new Map(mine.flatMap((p) => variantsOf(p).filter((v) => v.stock > 0).map((v) => [listingKey({ name: p.name, variant: variantName(p, v) }), { name: p.name, variant: variantName(p, v), sku: v.sku }] as const)));
    return { shopId, onSale: onSale.size, linked: [...onSale.values()].filter((l) => matcher.match(shopId, l) !== 'unknown').length, soldUnlinked };
  });
}

/** What is on sale and can't be compared, the best-selling products first: a few of them make most of the sales. Those `sold` already are asked about there; one that shows 0 promises nothing. */
export function unlinkedListings(db: Database, matcher: Matcher, sold: readonly UnknownListing[], lately: { of(shopId: string, l: { name: string; variant?: string }): number }): UnlinkedListing[] {
  const seen = new Set(sold.map((u) => `${u.shopId}|${listingKey(u)}`));
  return productsOf(db)
    .flatMap((p) =>
      variantsOf(p).flatMap((v): UnlinkedListing[] => {
        const line = { name: p.name, variant: variantName(p, v), sku: v.sku };
        const key = `${p.shopId}|${listingKey(line)}`;
        if (v.stock <= 0 || seen.has(key) || matcher.match(p.shopId, line) !== 'unknown') return [];
        seen.add(key);
        return [{ shopId: p.shopId, name: p.name, variant: line.variant, sku: v.sku ?? null, price: v.price || null, listed: v.stock, sold: lately.of(p.shopId, line), soldInAll: lately.of(p.shopId, { name: p.name }) }];
      }),
    )
    .toSorted((a, b) => b.soldInAll - a.soldInAll || a.name.localeCompare(b.name, 'vi') || a.shopId.localeCompare(b.shopId) || b.sold - a.sold || a.variant.localeCompare(b.variant, 'vi'));
}

/**
 * Listings to change by hand (design §3). The scarcest first: what is gone, then what runs out soonest.
 * A listing below what can be sold is left alone; only an empty one costs sales.
 */
export function listingsToChange(db: Database, links: LinksStore, matcher: Matcher, levels: ReadonlyMap<string, Level>, daysLeft: (goodsId: string) => number | null): ListingToChange[] {
  const out: ListingToChange[] = [];
  for (const p of productsOf(db)) {
    for (const v of variantsOf(p)) {
      const found = matcher.match(p.shopId, { name: p.name, variant: v.name, sku: v.sku });
      if (typeof found === 'string') continue;
      const sellable = Math.max(0, levels.get(found.goods.id)?.sellable ?? 0);
      const why = v.stock > sellable ? 'oversell' : v.stock === 0 && sellable > 0 ? 'sold_out' : null;
      if (why) out.push({ shopId: p.shopId, platformProductId: p.id, goodsId: found.goods.id, name: p.name, variant: variantName(p, v), listed: v.stock, readAt: p.readAt ?? '', sellable, why });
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

