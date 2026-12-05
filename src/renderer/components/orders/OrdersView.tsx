import { useEffect, useState } from 'react';
import type { OrderStatus } from '../../../connectors/types';
import type { Shop } from '../../../core/domain';
import type { OrderFilter } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { useOrders } from '../../state/useOrders';
import { orderStatusLabel } from './format';
import { OrdersTable, type ConversationLinks } from './OrdersTable';

/** The most the table loads at once (the IPC maximum). */
export const ORDERS_PAGE_LIMIT = 500;

const STATUSES = Object.keys(orderStatusLabel) as OrderStatus[];

/** `<input type="date">` value (the user's local day) → ISO bounds of that local day. */
const localDayStart = (d: string) => {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, day).toISOString();
};
const localDayEnd = (d: string) => {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, day, 23, 59, 59, 999).toISOString();
};

const select = 'h-8 rounded border border-gray-300 bg-white px-2 text-sm';

export function OrdersView({ shops, onOpenConversation }: { shops: Shop[]; onOpenConversation: (conversationId: string) => void }) {
  const [shopId, setShopId] = useState('');
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const filter: OrderFilter = {
    limit: ORDERS_PAGE_LIMIT,
    ...(shopId && { shopId }),
    ...(status && { status }),
    ...(from && { from: localDayStart(from) }),
    ...(to && { to: localDayEnd(to) }),
  };
  const orders = useOrders(filter);

  const [links, setLinks] = useState<ConversationLinks>(new Map());
  useEffect(() => {
    void window.shopdesk.inbox.list({ view: 'all', limit: 500 }).then((items) => {
      setLinks(new Map(items.filter((i) => i.buyerId).map((i) => [`${i.shopId}|${i.buyerId}`, { conversationId: i.id, buyerName: i.buyerName }])));
    });
  }, [orders]);

  return (
    <div data-testid="orders" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-end gap-3 border-b border-gray-200 p-3 text-sm">
        <select aria-label={vi.orders.filterShop} value={shopId} onChange={(e) => setShopId(e.target.value)} className={select}>
          <option value="">{vi.orders.allShops}</option>
          {shops.map((s) => (
            <option key={s.id} value={s.id}>
              {s.displayName}
            </option>
          ))}
        </select>
        <select aria-label={vi.orders.filterStatus} value={status} onChange={(e) => setStatus(e.target.value as OrderStatus | '')} className={select}>
          <option value="">{vi.orders.allStatuses}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {orderStatusLabel[s]}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-gray-600">
          {vi.orders.from}
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={select} />
        </label>
        <label className="flex items-center gap-1 text-gray-600">
          {vi.orders.to}
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={select} />
        </label>
      </div>
      {orders.length >= ORDERS_PAGE_LIMIT && (
        <p role="status" className="border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {vi.orders.truncated(ORDERS_PAGE_LIMIT)}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        <OrdersTable orders={orders} shops={shops} links={links} onOpenConversation={onOpenConversation} />
      </div>
    </div>
  );
}
