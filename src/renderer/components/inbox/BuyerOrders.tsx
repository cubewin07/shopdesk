import { useEffect, useState } from 'react';
import type { Platform } from '../../../core/domain';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import {
  formatMoney,
  itemLabel,
  orderStatusLabel,
  statusClass,
} from '../orders/format';

/** The buyer's orders in this shop, kept live (G4). A card opens the order's details. */
export function BuyerOrders({
  conversationId,
  shopId,
  platform,
  onLoaded,
  onOpen,
}: {
  conversationId: string;
  shopId: string;
  platform: Platform | undefined;
  onLoaded?: (orders: StoredOrder[]) => void;
  onOpen?: (order: StoredOrder) => void;
}) {
  const [orders, setOrders] = useState<StoredOrder[]>([]);

  useEffect(() => {
    let seq = 0;
    const refresh = () => {
      const n = ++seq;
      void window.shopdesk.orders
        .forConversation(conversationId)
        .then((list) => {
          if (n !== seq) return;
          setOrders(list);
          onLoaded?.(list);
        });
    };
    refresh();
    return window.shopdesk.onEvent((e) => {
      if (
        (e.type === 'order.updated' || e.type === 'orders.synced') &&
        e.shopId === shopId
      )
        refresh();
    });
    // onLoaded is a notification callback; re-subscribing on its identity is not wanted
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, shopId]);

  const t = vi.inbox.buyerPanel;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{t.orders}</h3>
      {orders.length === 0 && (
        <p className="text-sm text-muted">{t.noOrders}</p>
      )}
      <ul className="flex flex-col gap-2">
        {orders.map((o) => (
          <li key={o.platformOrderId}>
            <button
              type="button"
              data-testid={`buyer-order-${o.platformOrderId}`}
              onClick={() => onOpen?.(o)}
              className="flex w-full flex-col gap-1 rounded-[16px] bg-white px-4 py-3 text-left text-sm transition-shadow duration-[var(--dur-fast)] hover:shadow-raise active:scale-[0.99] motion-reduce:transition-none"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="font-mono text-note text-muted">
                  #{o.platformOrderId}
                </span>
                <span className={`pill text-note font-normal ${statusClass(o.status)}`}>
                  {platform
                    ? orderStatusLabel(platform, o.status)
                    : vi.orderStatus[o.status]}
                </span>
              </div>
              <div className="min-w-0 [overflow-wrap:anywhere]">
                {o.items[0] ? itemLabel(o.items[0]) : ''}
              </div>
              <div className="font-semibold tabular-nums">
                {formatMoney(o.total, o.currency)}
              </div>
              {o.trackingNo && (
                <div className="text-muted">
                  {t.tracking}: {o.trackingNo}
                </div>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
