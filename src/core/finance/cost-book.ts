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
type NotFound = { cost: null; why: 'none' | 'several' };
/** `goods`: whose price it is, when it came through the stock. `none`: no price fits. `several`: more than one does, and nothing says which. */
export type CostFound = { cost: number; goods?: string } | NotFound;
/** With the day from which that price applies. */
type Priced = { cost: number; from: VnDate; goods?: string };

export interface StockGoods {
  id: string;
  sku: string;
  name: string;
  /** Empty: not a combo. */
  parts: { goodsId: string; quantity: number }[];
}
/** What the warehouse knows of a shop's product (`Matcher`). */
export interface Warehouse {
  /** Undefined: not linked. Null: the owner said that it isn't kept in stock. */
  linked(shopId: string, line: { name: string; variant?: string }): StockGoods | null | undefined;
  ofSku(sku: string | null | undefined): StockGoods | undefined;
  get(id: string): StockGoods | undefined;
}

export type Goods = Pick<OrderItem, 'name' | 'variant' | 'sku' | 'unnamed'>;

const NONE: NotFound = { cost: null, why: 'none' };
const SEVERAL: NotFound = { cost: null, why: 'several' };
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
const only = (rows: readonly Entry[]): Priced | NotFound => {
  const costs = distinct(rows);
  return costs.length === 0 ? NONE : costs.length === 1 ? { cost: costs[0]!, from: latest(rows)[0]!.appliesFrom } : SEVERAL;
};
const valid = (rows: Entry[] | undefined, shop: string | null, day: VnDate): Entry[] => (rows ?? []).filter((r) => r.shopId === shop && r.appliesFrom <= day);
/** The same name under another SKU may be another variant, unless both say which one they are. */
const fits =
  (id: GoodsId, sku: string) =>
  (r: Entry): boolean =>
    !sku || !r.skuKey || r.skuKey === sku || (r.full === id.full && r.variant !== '' && id.variant !== '');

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
 *
 * A listing linked to the stock costs what its goods cost, and a combo what its parts do. A price given for the
 * listing itself goes before that, unless the goods have a newer one: a purchase changes what every listing costs.
 */
export class CostBook {
  private readonly bySku: Map<string, Entry[]>;
  private readonly byFull: Map<string, Entry[]>;
  private readonly byProduct: Map<string, Entry[]>;
  /** SKUs that had two prices on one day: they stand for more than one product. */
  private readonly reused: Set<string>;
  private readonly productNames: Set<string>;
  private readonly variants = new Map<string, Set<string>>();

  constructor(
    rows: readonly CostRow[],
    products: readonly KnownProduct[],
    private readonly stock?: Warehouse,
  ) {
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
    const linked = this.stock?.linked(shopId, line);
    const coded = linked === undefined ? this.stock?.ofSku(line.sku) : undefined;
    // Plain goods are found by their code as they are. A combo's code seldom has a price; its parts do.
    const goods = linked ?? (coded && coded.parts.length > 0 ? coded : null);
    const found = goods ? this.ofStock(shopId, line, goods, day) : this.ofListing(shopId, line, day);
    return found.cost === null ? found : { cost: found.cost, ...(found.goods && { goods: found.goods }) };
  }

  private ofStock(shopId: string, line: Goods, goods: StockGoods, day: VnDate): Priced | NotFound {
    const may = (r: Entry) => !this.isAnother(goods, r);
    const own = this.byName(shopId, line, day, may);
    const theirs = this.ofGoods(shopId, goods, day);
    if (theirs.cost !== null) return own.cost !== null && own.from >= theirs.from ? own : { ...theirs, goods: goods.name };
    if (own.cost !== null) return own;
    // The shop may use another goods' code for it, whose price then says nothing here.
    const other = this.stock!.ofSku(line.sku);
    return this.ofListing(shopId, other && other.id !== goods.id ? { ...line, sku: undefined } : line, day, may);
  }

  /** The price that the goods' own code has, or for a combo its parts together. */
  private ofGoods(shopId: string, goods: StockGoods, day: VnDate): Priced | NotFound {
    const own = this.ofListing(shopId, goods, day);
    if (goods.parts.length === 0) return own;
    const sum: Priced = { cost: 0, from: '' };
    for (const p of goods.parts) {
      const part = this.stock!.get(p.goodsId);
      const found = part ? this.ofListing(shopId, part, day) : NONE;
      if (found.cost === null) return own.cost === null ? found : own;
      sum.cost += found.cost * p.quantity;
      if (found.from > sum.from) sum.from = found.from;
    }
    return own.cost !== null && own.from >= sum.from ? own : sum;
  }

  /** The price of other goods that happen to be called the same. */
  private isAnother(goods: StockGoods, r: Entry): boolean {
    const other = this.stock!.ofSku(r.sku);
    return other !== undefined && other.id !== goods.id && this.identify(other).full === r.full;
  }

  private ofListing(shopId: string, line: Goods, day: VnDate, may: (r: Entry) => boolean = () => true): Priced | NotFound {
    const id = this.identify(line);
    const sku = skuKey(line.sku);
    if (sku) {
      for (const shop of [shopId, null]) {
        const rows = valid(this.bySku.get(sku), shop, day);
        if (rows.length === 0) continue;
        if (!this.reused.has(sku)) return only(latest(rows));
        const named = rows.filter((r) => r.full === id.full);
        return named.length > 0 ? only(latest(named)) : SEVERAL;
      }
    }
    const named = this.byName(shopId, line, day, may);
    if (named.cost !== null || named.why === 'several') return named;
    for (const shop of [shopId, null]) {
      const rows = valid(this.byProduct.get(id.product), shop, day).filter((r) => fits(id, sku)(r) && may(r));
      if (rows.length === 0) continue;
      const whole = rows.some((r) => !r.variant);
      // Another variant's price says nothing about this one.
      if (id.variant && !whole) continue;
      const now = [...groupBy(rows, (r) => `${r.full}|${r.skuKey}`).values()].flatMap(latest);
      const found = only(now);
      if (found.cost === null || whole) return found;
      const priced = new Set(now.map((r) => r.full));
      return [...(this.variants.get(id.product) ?? [])].every((v) => priced.has(v)) ? found : NONE;
    }
    return NONE;
  }

  /** By product and variant together: the shop's own price, else the one for every shop. */
  private byName(shopId: string, line: Goods, day: VnDate, may: (r: Entry) => boolean = () => true): Priced | NotFound {
    const id = this.identify(line);
    const sku = skuKey(line.sku);
    for (const shop of [shopId, null]) {
      const rows = valid(this.byFull.get(id.full), shop, day).filter((r) => fits(id, sku)(r) && may(r));
      if (rows.length === 0) continue;
      const skus = [...new Set(rows.map((r) => r.skuKey).filter(Boolean))];
      const perSku = (skus.length > 0 ? skus : ['']).flatMap((s) => latest(rows.filter((r) => r.skuKey === s || !r.skuKey)));
      const found = only(perSku);
      // Codes that differ in price, and a price for the name alone: that one is for lines without a code.
      const plain = rows.filter((r) => !r.skuKey);
      return found.cost === null && !sku && plain.length > 0 ? only(latest(plain)) : found;
    }
    return NONE;
  }
}
