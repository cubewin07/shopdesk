import { DAY_MS } from '../stats/vn-time';
import type { Database } from '../store/db';
import type { GoodsStore } from './goods-store';
import type { LinksStore } from './links-store';
import { linkedShares, listingsToChange, shopsWithoutProducts, unlinkedListings, type LinkedShare, type ListingToChange, type UnlinkedListing } from './listings';
import type { Stock } from './stock';
import type { Goods, Level, OrderToCheck, PriceList, UnknownListing } from './types';

/** How fast goods sell is taken from the orders of this many days. */
export const PACE_DAYS = 28;
/** Without a limit of the owner's own, goods run low when they last this many days or fewer. */
export const LOW_DAYS = 7;

export interface StockRow extends Goods, Omit<Level, 'goodsId'> {
  /** Pieces ordered in the last `PACE_DAYS` days. */
  sold: number;
  /** At that pace. Null: none sold lately. */
  daysLeft: number | null;
  low: boolean;
  /** By price list. */
  prices: Record<string, number>;
  /** Shop products that are these goods. */
  listings: number;
}
export interface StockPage {
  /** Null: the count hasn't started, so orders move nothing yet. */
  openedAt: string | null;
  rows: StockRow[];
  priceLists: PriceList[];
  toChange: ListingToChange[];
  /** Shops whose listings can't be compared, only watched for goods that sell out or come back. */
  unread: string[];
  /** Of those, the ones without a single link: not even that is known. */
  blind: string[];
  /** On sale, and linked to nothing. */
  unlinked: UnlinkedListing[];
  unknown: UnknownListing[];
  /** By shop. */
  linked: LinkedShare[];
  /** Pieces sold that the source only counts, so they are in no list and left no stock. */
  unnamed: number;
  toCheck: OrderToCheck[];
}

export function stockPage(d: { db: Database; goods: GoodsStore; links: LinksStore; stock: Stock }, now: number): StockPage {
  const goods = d.goods.all();
  const levels = new Map(d.stock.levels().map((l) => [l.goodsId, l]));
  const since = new Date(now - PACE_DAYS * DAY_MS).toISOString();
  const sold = d.stock.sold(since);
  const daysLeft = (id: string): number | null => {
    const n = sold.get(id) ?? 0;
    return n > 0 ? Math.floor((Math.max(0, levels.get(id)?.sellable ?? 0) * PACE_DAYS) / n) : null;
  };
  const prices = new Map<string, Record<string, number>>();
  for (const p of d.goods.prices()) prices.set(p.goodsId, { ...prices.get(p.goodsId), [p.listId]: p.price });
  const listings = new Map<string, number>();
  for (const l of d.links.all()) if (l.goodsId) listings.set(l.goodsId, (listings.get(l.goodsId) ?? 0) + 1);
  const openedAt = d.stock.openedAt();
  const matcher = d.stock.matcher();
  const unknown = d.stock.unknown();
  const unread = openedAt ? shopsWithoutProducts(d.db) : [];
  const linked = new Set(d.links.all().map((l) => l.shopId));
  return {
    openedAt,
    rows: goods.map((g) => {
      const { goodsId: _, ...level } = levels.get(g.id)!;
      const days = daysLeft(g.id);
      return { ...g, ...level, sold: sold.get(g.id) ?? 0, daysLeft: days, low: g.active && (g.minStock !== null ? level.sellable <= g.minStock : days !== null && days <= LOW_DAYS), prices: prices.get(g.id) ?? {}, listings: listings.get(g.id) ?? 0 };
    }),
    priceLists: d.goods.priceLists(),
    toChange: openedAt ? listingsToChange(d.db, d.links, matcher, levels, daysLeft) : [],
    unread,
    blind: unread.filter((id) => !linked.has(id)),
    unlinked: openedAt ? unlinkedListings(d.db, matcher, unknown, d.stock.soldListings(since)) : [],
    unknown,
    linked: openedAt ? linkedShares(d.db, d.links, matcher, unknown) : [],
    unnamed: d.stock.unnamed(),
    toCheck: d.stock.toCheck(),
  };
}
