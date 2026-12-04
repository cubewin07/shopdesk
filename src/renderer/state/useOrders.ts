import { useEffect, useRef, useState } from 'react';
import type { OrderFilter, StoredOrder } from '../../core/orders/orders-store';

/** Cross-shop orders for a filter, refreshed on sync and live order updates (latest wins). */
export function useOrders(filter: OrderFilter): StoredOrder[] {
  const [orders, setOrders] = useState<StoredOrder[]>([]);
  const seq = useRef(0);
  const key = JSON.stringify(filter);
  useEffect(() => {
    const f = JSON.parse(key) as OrderFilter;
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
