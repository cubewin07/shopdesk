import type { OrderItem } from '../../connectors/types';
import { listingKey, skuKey, type Warehouse } from '../finance/cost-book';
import type { Link } from './links-store';
import type { Goods, Part } from './types';

/** `ignored`: the owner said it isn't kept in stock. `unknown`: nothing says which goods it is. */
export type Matched = { goods: Goods } | 'ignored' | 'unknown';

/** Which goods an order's line is: by link, else by an SKU that is exactly one of ours. Never by a similar name. */
export class Matcher implements Warehouse {
  private readonly byId: Map<string, Goods>;
  private readonly bySku: Map<string, Goods>;
  private readonly links: Map<string, string | null>;

  constructor(goods: readonly Goods[], links: readonly Link[]) {
    this.byId = new Map(goods.map((g) => [g.id, g]));
    this.bySku = new Map(goods.map((g) => [skuKey(g.sku), g]));
    this.links = new Map(links.map((l) => [`${l.shopId}|${l.key}`, l.goodsId]));
  }

  match(shopId: string, line: Pick<OrderItem, 'name' | 'variant' | 'sku' | 'unnamed'>): Matched {
    if (line.unnamed) return 'unknown';
    const linked = this.linked(shopId, line);
    if (linked === null) return 'ignored';
    const goods = linked ?? this.ofSku(line.sku);
    return goods ? { goods } : 'unknown';
  }

  /** Undefined: not linked. Null: the owner said that it isn't kept in stock. */
  linked(shopId: string, line: Pick<OrderItem, 'name' | 'variant'>): Goods | null | undefined {
    const id = this.links.get(`${shopId}|${listingKey(line)}`);
    return typeof id === 'string' ? this.byId.get(id) : id;
  }
  ofSku(sku: string | null | undefined): Goods | undefined {
    return this.bySku.get(skuKey(sku));
  }
  get(id: string): Goods | undefined {
    return this.byId.get(id);
  }

  /** What `quantity` of these goods takes from the shelves: a combo takes its parts. */
  taken(goods: Goods, quantity: number): Part[] {
    return goods.parts.length === 0 ? [{ goodsId: goods.id, quantity }] : goods.parts.map((p) => ({ goodsId: p.goodsId, quantity: p.quantity * quantity }));
  }
}
