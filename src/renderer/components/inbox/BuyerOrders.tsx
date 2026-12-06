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
    <section className="flex flex-col gap-2">
      <h3 className="label-sm">{t.orders}</h3>
      {orders.length === 0 && <p className="text-[13.5px] text-muted">{t.noOrders}</p>}
      <ul className="flex flex-col gap-2">
        {orders.map((o) => (
          <li key={o.platformOrderId} data-testid={`buyer-order-${o.platformOrderId}`} className="flex flex-col gap-1 rounded-[10px] border border-line bg-sheet px-3 py-2.5 text-[13.5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[12.5px]">#{o.platformOrderId}</span>
              <span className={`pill ${statusClass(o.status)}`}>{orderStatusLabel[o.status]}</span>
            </div>
            <div>{o.items[0] ? itemLabel(o.items[0]) : ''}</div>
            <div className="font-mono text-[12.5px]">{formatMoney(o.total, o.currency)}</div>
            {o.trackingNo && (
              <div className="text-muted">
                {t.tracking}: {o.trackingNo}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
