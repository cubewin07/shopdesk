import { useEffect, useState } from 'react';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { formatMoney, itemLabel, orderStatusLabel, statusClass } from '../orders/format';

/** The buyer's orders in this shop, kept live (G4). */
export function BuyerOrders({ conversationId, shopId, onLoaded }: { conversationId: string; shopId: string; onLoaded?: (orders: StoredOrder[]) => void }) {
  const [orders, setOrders] = useState<StoredOrder[]>([]);

  useEffect(() => {
    let seq = 0;
    const refresh = () => {
      const n = ++seq;
      void window.shopdesk.orders.forConversation(conversationId).then((list) => {
        if (n !== seq) return;
        setOrders(list);
        onLoaded?.(list);
      });
    };
    refresh();
    return window.shopdesk.onEvent((e) => {
      if ((e.type === 'order.updated' || e.type === 'orders.synced') && e.shopId === shopId) refresh();
    });
    // onLoaded is a notification callback; re-subscribing on its identity is not wanted
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, shopId]);

  const t = vi.inbox.buyerPanel;
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold text-gray-500 uppercase">{t.orders}</h3>
      {orders.length === 0 && <p className="text-xs text-gray-500">{t.noOrders}</p>}
      <ul className="space-y-2">
        {orders.map((o) => (
          <li key={o.platformOrderId} data-testid={`buyer-order-${o.platformOrderId}`} className="rounded border border-gray-200 p-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-semibold">#{o.platformOrderId}</span>
              <span className={`rounded-full px-2 py-0.5 ${statusClass(o.status)}`}>{orderStatusLabel[o.status]}</span>
            </div>
            <div className="mt-1 text-gray-700">{o.items[0] ? itemLabel(o.items[0]) : ''}</div>
            <div className="text-gray-700">{formatMoney(o.total, o.currency)}</div>
            {o.trackingNo && (
              <div className="text-gray-500">
                {t.tracking}: {o.trackingNo}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
