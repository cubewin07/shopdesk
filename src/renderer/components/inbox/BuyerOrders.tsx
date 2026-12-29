import { useEffect, useState } from 'react';
import type { Platform } from '../../../core/domain';
import type { BuyerGap, StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { formatCount } from '../overview/format';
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
  /** Undefined until known: an empty list must not say "no orders" before that. */
  const [gap, setGap] = useState<BuyerGap | null | undefined>(undefined);

  useEffect(() => {
    let seq = 0;
    const refresh = () => {
      const n = ++seq;
      const { forConversation, buyerGap } = window.shopdesk.orders;
      void Promise.all([forConversation(conversationId), buyerGap(conversationId)])
        .then(([list, missing]) => {
          if (n !== seq) return;
          setOrders(list);
          setGap(missing);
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
      {gap === null && orders.length === 0 && (
        <p className="text-sm text-muted">{t.noOrders}</p>
      )}
      <ul className="-mx-3 flex flex-col">
        {orders.map((o) => (
          <li key={o.platformOrderId} className="relative before:absolute before:inset-x-3 before:top-0 before:h-px before:bg-line-soft first:before:hidden">
            <button
              type="button"
              data-testid={`buyer-order-${o.platformOrderId}`}
              onClick={() => onOpen?.(o)}
              className="flex w-full flex-col gap-1 rounded-[16px] px-3 py-3 text-left text-sm transition-colors duration-[var(--dur-fast)] hover:bg-paper"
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
      {gap && (
        <p data-testid="buyer-gap" className="text-note leading-relaxed text-muted">
          {gap.kind === 'partly' ? t.gaps.partly(formatCount(gap.n)) : t.gaps[gap.kind]}
        </p>
      )}
    </section>
  );
}
