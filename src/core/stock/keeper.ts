import type { EventBus } from '../events';
import type { Stock } from './stock';

/** Settles stock whenever orders were read, typed in or imported. */
export function keepStock(bus: EventBus, stock: Stock, d: { onError: (e: unknown) => void }): () => void {
  const settle = (shopId?: string) => {
    try {
      // What is held back changes even when no line is written.
      stock.settle(shopId);
      if (stock.openedAt()) bus.emit({ type: 'stock.changed' });
    } catch (e) {
      d.onError(e);
    }
  };
  const off = [
    bus.on('orders.synced', (e) => settle(e.shopId)),
    bus.on('order.updated', (e) => settle(e.shopId)),
    bus.on('import.done', () => settle()),
  ];
  settle();
  return () => off.forEach((f) => f());
}
