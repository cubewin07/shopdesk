import type { OrderItem } from '../../connectors/types';
import { listingKey } from '../finance/cost-book';

/** Pieces of an order, by the name the shop sells them under. */
export interface SomeOf {
  name: string;
  variant: string;
  quantity: number;
}

/** Of each line of an order, how many pieces are meant. */
export function shareOut(items: readonly OrderItem[], some: readonly SomeOf[]): number[] {
  const left = new Map<string, number>();
  for (const s of some) left.set(listingKey(s), (left.get(listingKey(s)) ?? 0) + s.quantity);
  return items.map((i) => {
    const quantity = Math.min(i.quantity, left.get(listingKey(i)) ?? 0);
    left.set(listingKey(i), (left.get(listingKey(i)) ?? 0) - quantity);
    return quantity;
  });
}

/** The order's own lines, which carry the SKU, with only the pieces that are meant. */
export function someOf(items: readonly OrderItem[], some: readonly SomeOf[]): OrderItem[] {
  const share = shareOut(items, some);
  return items.flatMap((i, n) => (share[n]! > 0 ? [{ ...i, quantity: share[n]! }] : []));
}
