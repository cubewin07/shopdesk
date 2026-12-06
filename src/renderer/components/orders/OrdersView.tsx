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

const select = 'field';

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
    <div data-testid="orders" className="flex h-full min-h-0 flex-col gap-4 px-8 pt-7 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-3xl font-bold tracking-tight">{vi.tabs.orders}</h1>
        <div className="flex flex-wrap items-end gap-2.5">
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
        <label className="flex items-center gap-2 text-[13.5px] font-semibold text-muted">
          {vi.orders.from}
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={select} />
        </label>
        <label className="flex items-center gap-2 text-[13.5px] font-semibold text-muted">
          {vi.orders.to}
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={select} />
        </label>
        </div>
      </div>
      {orders.length >= ORDERS_PAGE_LIMIT && (
        <p role="status" className="rounded-xl border border-turmeric-line bg-turmeric-tint px-4 py-2.5 text-[13.5px] text-turmeric">
          {vi.orders.truncated(ORDERS_PAGE_LIMIT)}
        </p>
      )}
      <div className="card min-h-0 flex-1 overflow-auto">
        <OrdersTable orders={orders} shops={shops} links={links} onOpenConversation={onOpenConversation} />
      </div>
    </div>
  );
}
