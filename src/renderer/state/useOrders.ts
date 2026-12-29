import { useEffect, useRef, useState } from 'react';
import type { OrderFilter, StoredOrder } from '../../core/orders/orders-store';

/** Cross-shop orders for a filter, refreshed on sync and live order updates (latest wins). No filter, no orders. */
export function useOrders(filter: OrderFilter | null): StoredOrder[] {
  const [orders, setOrders] = useState<StoredOrder[]>([]);
  const seq = useRef(0);
  const key = JSON.stringify(filter);
  useEffect(() => {
    const f = JSON.parse(key) as OrderFilter | null;
    if (!f) {
      seq.current++;
      setOrders([]);
      return;
    }
    const refresh = () => {
      const n = ++seq.current;
      void window.shopdesk.orders.list(f).then((list) => {
        if (n === seq.current) setOrders(list);
      });
    };
    refresh();
    return window.shopdesk.onEvent((e) => {
      if (e.type === 'order.updated' || e.type === 'orders.synced' || e.type === 'shop.removed') refresh();
    });
  }, [key]);
  return orders;
}

/** When each shop's orders were last read, by shop id. Null until known. */
export function useOrderReads(): Map<string, string> | null {
  const [reads, setReads] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    let live = true;
    const refresh = () =>
      void window.shopdesk.orders.reads().then((list) => {
        if (live) setReads(new Map(list.map((r) => [r.shopId, r.syncedAt])));
      });
    refresh();
    const off = window.shopdesk.onEvent((e) => {
      if (e.type === 'orders.synced' || e.type === 'shop.removed') refresh();
    });
    return () => {
      live = false;
      off();
    };
  }, []);
  return reads;
}
