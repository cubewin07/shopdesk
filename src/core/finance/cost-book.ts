import type { OrderItem } from '../../connectors/types';
import { normalizeVi } from '../policy/normalize';
import type { VnDate } from '../stats/period';

export interface CostRow {
  id: string;
  shopId: string | null;
  sku: string | null;
  name: string;
  variant: string;
  cost: number;
  appliesFrom: VnDate;
}
export interface KnownProduct {
  name: string;
  variants: string[];
}
/** `none`: no price fits. `several`: more than one does, and nothing says which. */
export type CostFound = { cost: number } | { cost: null; why: 'none' | 'several' };

export type Goods = Pick<OrderItem, 'name' | 'variant' | 'sku' | 'unnamed'>;

const NONE: CostFound = { cost: null, why: 'none' };
const SEVERAL: CostFound = { cost: null, why: 'several' };
/** What sources call the only variant of a product. */
const NO_VARIANT = new Set(['mac dinh', 'default']);

/** Words only: "24cm - Đen" and "24cm,đen" are one variant. */
const words = (s: string): string =>
  normalizeVi(s)
    .replace(/[()[\],;/|_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
/** A line's own variant, or empty when it only repeats the name or says "mặc định". */
const variantOf = (name: string, variant: string | undefined): string => {
  const v = words(variant ?? '');
  return NO_VARIANT.has(v) || v === words(name) ? '' : v;
};
/** Product and variant together, the same however the source writes or splits them. */
export const listingKey = (g: { name: string; variant?: string }): string => [words(g.name), variantOf(g.name, g.variant)].filter(Boolean).join(' ');
export const skuKey = (sku: string | null | undefined): string => (sku ?? '').trim().toLowerCase();

export interface GoodsId {
  /** Product and variant together, however the source splits them. */
  full: string;
  product: string;
  /** Empty: the source names none. */
  variant: string;
}

interface Entry extends CostRow, GoodsId {
  skuKey: string;
}

const distinct = (rows: readonly Entry[]): number[] => [...new Set(rows.map((r) => r.cost))];
const latest = (rows: readonly Entry[]): Entry[] => {
  const day = rows.reduce((d, r) => (r.appliesFrom > d ? r.appliesFrom : d), '');
  return rows.filter((r) => r.appliesFrom === day);
};
const only = (costs: number[]): CostFound => (costs.length === 0 ? NONE : costs.length === 1 ? { cost: costs[0]! } : SEVERAL);

function groupBy(rows: readonly Entry[], key: (e: Entry) => string): Map<string, Entry[]> {
  const out = new Map<string, Entry[]>();
  for (const r of rows) {
    const list = out.get(key(r));
    if (list) list.push(r);
    else out.set(key(r), [r]);
  }
  return out;
}

/**
 * Finds what a sold line cost on the day it was ordered: by SKU, then the shop's own price for that product
 * and variant, then any shop's, then the product alone when it has a single cost. Never a guess: when two
 * prices could fit, the cost is unknown.
 */
export class CostBook {
  private readonly bySku: Map<string, Entry[]>;
  private readonly byFull: Map<string, Entry[]>;
  private readonly byProduct: Map<string, Entry[]>;
  /** SKUs that had two prices on one day: they stand for more than one product. */
  private readonly reused: Set<string>;
  private readonly productNames: Set<string>;
  private readonly variants = new Map<string, Set<string>>();

  constructor(rows: readonly CostRow[], products: readonly KnownProduct[]) {
    this.productNames = new Set(products.map((p) => words(p.name)));
    for (const p of products) {
      for (const v of p.variants) {
        const id = this.identify({ name: p.name, variant: v });
        if (id.variant) this.variants.set(id.product, (this.variants.get(id.product) ?? new Set()).add(id.full));
      }
    }
    const entries = rows.map((r): Entry => ({ ...r, ...this.identify(r), skuKey: skuKey(r.sku) }));
    this.bySku = groupBy(entries.filter((e) => e.skuKey), (e) => e.skuKey);
    this.byFull = groupBy(entries, (e) => e.full);
    this.byProduct = groupBy(entries, (e) => e.product);
    const days = groupBy(entries.filter((e) => e.skuKey), (e) => `${e.shopId ?? ''}|${e.appliesFrom}|${e.skuKey}`);
    this.reused = new Set([...days.values()].filter((d) => distinct(d).length > 1).map((d) => d[0]!.skuKey));
  }

  /** Whether a price kept for `row` speaks for these goods: by name, or by a code that stands for them alone. */
  sameGoods(row: CostRow, goods: Goods): boolean {
    return this.identify(row).full === this.identify(goods).full || (row.sku !== null && !this.reused.has(skuKey(row.sku)));
  }

  /** Some sources write the variant into the name: "Chảo vân đá (24cm)". */
  identify(g: Pick<Goods, 'name' | 'variant'>): GoodsId {
    const name = words(g.name);
    const variant = variantOf(g.name, g.variant);
    if (variant) return { full: listingKey(g), product: name, variant };
    const split = /^(.+?)\s*[([]([^()[\]]+)[)\]]\s*$/.exec(g.name);
    if (split && !this.productNames.has(name)) return { full: name, product: words(split[1]!), variant: words(split[2]!) };
    return { full: name, product: name, variant: '' };
  }

  costOf(shopId: string, line: Goods, day: VnDate): CostFound {
    if (line.unnamed) return NONE;
    const id = this.identify(line);
    const sku = skuKey(line.sku);
    const valid = (rows: Entry[] | undefined, shop: string | null) => (rows ?? []).filter((r) => r.shopId === shop && r.appliesFrom <= day);

    if (sku) {
      for (const shop of [shopId, null]) {
        const rows = valid(this.bySku.get(sku), shop);
        if (rows.length === 0) continue;
        if (!this.reused.has(sku)) return only(distinct(latest(rows)));
        const named = rows.filter((r) => r.full === id.full);
        return named.length > 0 ? only(distinct(latest(named))) : SEVERAL;
      }
    }
    // The same name under another SKU may be another variant, unless both say which one they are.
    const fits = (r: Entry) => !sku || !r.skuKey || r.skuKey === sku || (r.full === id.full && r.variant !== '' && id.variant !== '');
    for (const shop of [shopId, null]) {
      const rows = valid(this.byFull.get(id.full), shop).filter(fits);
      if (rows.length === 0) continue;
      const skus = [...new Set(rows.map((r) => r.skuKey).filter(Boolean))];
      const perSku = (skus.length > 0 ? skus : ['']).flatMap((s) => latest(rows.filter((r) => r.skuKey === s || !r.skuKey)));
      const found = only(distinct(perSku));
      // Codes that differ in price, and a price for the name alone: that one is for lines without a code.
      const plain = rows.filter((r) => !r.skuKey);
      return found.cost === null && !sku && plain.length > 0 ? only(distinct(latest(plain))) : found;
    }
    for (const shop of [shopId, null]) {
      const rows = valid(this.byProduct.get(id.product), shop).filter(fits);
      if (rows.length === 0) continue;
      const whole = rows.some((r) => !r.variant);
      // Another variant's price says nothing about this one.
      if (id.variant && !whole) continue;
      const now = [...groupBy(rows, (r) => `${r.full}|${r.skuKey}`).values()].flatMap(latest);
      const found = only(distinct(now));
      if (found.cost === null || whole) return found;
      const priced = new Set(now.map((r) => r.full));
      return [...(this.variants.get(id.product) ?? [])].every((v) => priced.has(v)) ? found : NONE;
    }
    return NONE;
  }
}
