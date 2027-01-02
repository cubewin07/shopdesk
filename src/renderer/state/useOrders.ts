import { useEffect, useRef, useState } from 'react';
import type { OrderFilter, OrdersPage } from '../../core/orders/orders-store';

/** A page of Đơn hàng, read again on syncs, order changes and new warnings (latest wins). While another filter loads the last page stays. */
export function useOrdersPage(filter: OrderFilter): OrdersPage | null {
  const [page, setPage] = useState<OrdersPage | null>(null);
  const seq = useRef(0);
  const key = JSON.stringify(filter);
  useEffect(() => {
    const refresh = () => {
      const n = ++seq.current;
      void window.shopdesk.orders.page(JSON.parse(key) as OrderFilter).then((p) => {
        if (n === seq.current) setPage(p);
      });
    };
    refresh();
    const off = window.shopdesk.onEvent((e) => {
      if (e.type === 'order.updated' || e.type === 'orders.synced' || e.type === 'orders.unusual_changed' || e.type === 'orders.prepared_changed' || e.type === 'shop.removed') refresh();
    });
    return () => {
      off();
      seq.current++;
    };
  }, [key]);
  return page;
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
