import type { OrderStatus } from '../../connectors/types';
import { listingKey } from '../finance/cost-book';
import type { Stock } from '../stock/stock';
import type { OrdersStore } from './orders-store';
import type { OrderRef } from './prep-store';

/** Orders whose goods still lie at the shop. */
export const TO_PREPARE: ReadonlySet<OrderStatus> = new Set(['to_confirm', 'to_ship']);

export interface PickLine {
  /** Null: nothing says which goods it is, or the owner doesn't keep it in stock. It goes by the shop's own name. */
  goodsId: string | null;
  name: string;
  variant: string;
  sku: string | null;
  quantity: number;
  /** On the shelf. Null: not known. */
  onHand: number | null;
  orders: (OrderRef & { quantity: number })[];
}
export interface PickList {
  lines: PickLine[];
  /** Orders the list is for. */
  orders: OrderRef[];
  /** Asked for, but cancelled, shipped or gone since. */
  left: OrderRef[];
  /** Pieces their source only counts, so no line names them. */
  unnamed: (OrderRef & { quantity: number })[];
}

/** What to take from the shelves for these orders, as they are now. */
export function pickList(d: { orders: Pick<OrdersStore, 'get'>; stock: Pick<Stock, 'matcher' | 'levels' | 'openedAt'> }, refs: readonly OrderRef[]): PickList {
  const matcher = d.stock.matcher();
  const onHand = d.stock.openedAt() ? new Map(d.stock.levels().map((l) => [l.goodsId, l.onHand])) : null;
  const lines = new Map<string, PickLine>();
  const out: PickList = { lines: [], orders: [], left: [], unnamed: [] };
  const add = (key: string, line: Omit<PickLine, 'quantity' | 'orders'>, ref: OrderRef, quantity: number) => {
    const known = lines.get(key) ?? { ...line, quantity: 0, orders: [] };
    known.quantity += quantity;
    const mine = known.orders.find((o) => o.shopId === ref.shopId && o.platformOrderId === ref.platformOrderId);
    if (mine) mine.quantity += quantity;
    else known.orders.push({ ...ref, quantity });
    lines.set(key, known);
  };
  const asked = new Map(refs.map((r) => [`${r.shopId}|${r.platformOrderId}`, { shopId: r.shopId, platformOrderId: r.platformOrderId }]));
  for (const ref of asked.values()) {
    const order = d.orders.get(ref.shopId, ref.platformOrderId);
    if (!order || !TO_PREPARE.has(order.status)) {
      out.left.push(ref);
      continue;
    }
    out.orders.push(ref);
    const unnamed = order.items.reduce((n, i) => n + (i.unnamed ? i.quantity : 0), 0);
    if (unnamed > 0) out.unnamed.push({ ...ref, quantity: unnamed });
    for (const i of order.items) {
      if (i.unnamed) continue;
      const found = matcher.match(ref.shopId, i);
      if (typeof found === 'string') {
        add(`${ref.shopId}|${listingKey(i)}`, { goodsId: null, name: i.name, variant: i.variant ?? '', sku: i.sku ?? null, onHand: null }, ref, i.quantity);
        continue;
      }
      for (const part of matcher.taken(found.goods, i.quantity)) {
        const goods = matcher.get(part.goodsId);
        if (goods) add(goods.id, { goodsId: goods.id, name: goods.name, variant: '', sku: goods.sku, onHand: onHand?.get(goods.id) ?? null }, ref, part.quantity);
      }
    }
  }
  out.lines = [...lines.values()].toSorted((a, b) => Number(a.goodsId === null) - Number(b.goodsId === null) || a.name.localeCompare(b.name, 'vi') || a.variant.localeCompare(b.variant, 'vi'));
  return out;
}
