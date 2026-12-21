import { useEffect, useMemo, useState } from 'react';
import type { OrderStatus } from '../../../connectors/types';
import type { Shop } from '../../../core/domain';
import type { OrderFilter } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { useOrders } from '../../state/useOrders';
import { normalizeVi } from '../../text/normalize';
import { isAlertStatus, ORDER_STATUSES, orderStatusLabel } from './format';
import { OrderDrawer } from './OrderDrawer';
import { OrdersTable, type ConversationLinks } from './OrdersTable';

/** The most the table loads at once (the IPC maximum). */
export const ORDERS_PAGE_LIMIT = 500;

/** `<input type="date">` value (the user's local day) → ISO bounds of that local day. */
const localDayStart = (d: string) => {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, day).toISOString();
};
const localDayEnd = (d: string) => {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, day, 23, 59, 59, 999).toISOString();
};

const CHIP_TRANSITION = 'transition-colors duration-150 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none';

export function OrdersView({
  shops,
  onOpenConversation,
  onOpenShop,
}: {
  shops: Shop[];
  onOpenConversation: (conversationId: string) => void;
  onOpenShop?: (shopId: string) => void;
}) {
  const [shopId, setShopId] = useState('');
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selectedOrderKey, setSelectedOrderKey] = useState<string | null>(null);

  const filter: OrderFilter = {
    limit: ORDERS_PAGE_LIMIT,
    ...(shopId && { shopId }),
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

  const selectedShop = useMemo(() => shops.find((s) => s.id === shopId), [shops, shopId]);

  const searchedOrders = useMemo(() => {
    const q = normalizeVi(search.trim().replace(/^#/, ''));
    if (!q) return orders;
    return orders.filter((o) => {
      if (normalizeVi(o.platformOrderId).includes(q)) return true;
      const buyerName = o.buyerId ? links.get(`${o.shopId}|${o.buyerId}`)?.buyerName : undefined;
      if (buyerName && normalizeVi(buyerName).includes(q)) return true;
      return normalizeVi(o.buyerId).includes(q);
    });
  }, [orders, links, search]);

  const statusCounts = useMemo(() => {
    const counts = new Map<OrderStatus, number>();
    for (const o of searchedOrders) counts.set(o.status, (counts.get(o.status) ?? 0) + 1);
    return counts;
  }, [searchedOrders]);

  const visibleOrders = useMemo(() => {
    if (!status) return searchedOrders;
    return searchedOrders.filter((o) => o.status === status);
  }, [searchedOrders, status]);

  const visibleStatuses = useMemo(
    () => ORDER_STATUSES.filter((s) => (statusCounts.get(s) ?? 0) > 0 || s === status),
    [statusCounts, status],
  );

  const hasFilters = Boolean(shopId || status || search.trim() || from || to);

  const selectedOrder = useMemo(
    () => (selectedOrderKey ? orders.find((o) => `${o.shopId}|${o.platformOrderId}` === selectedOrderKey) ?? null : null),
    [orders, selectedOrderKey],
  );
  const selectedOrderShop = selectedOrder ? shops.find((s) => s.id === selectedOrder.shopId) : undefined;
  const selectedOrderLink = selectedOrder?.buyerId ? links.get(`${selectedOrder.shopId}|${selectedOrder.buyerId}`) : undefined;

  return (
    <div data-testid="orders" className="flex h-full min-h-0 flex-col gap-4 px-8 pt-7 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-3xl font-bold tracking-tight">{vi.tabs.orders}</h1>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[270px]">
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted"
            >
              <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.7" />
              <path d="M13.2 13.2L16.5 16.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              data-testid="orders-search"
              aria-label={vi.orders.searchLabel}
              placeholder={vi.orders.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="field w-full pl-9"
            />
          </div>
          <select aria-label={vi.orders.filterShop} value={shopId} onChange={(e) => setShopId(e.target.value)} className="field">
            <option value="">{vi.orders.allShops}</option>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.displayName}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap items-center gap-1.5 rounded-[10px] border border-control bg-white px-2.5 py-1 transition-colors duration-150 focus-within:border-jade motion-reduce:transition-none">
            <label className="flex items-center gap-1.5 text-[13px] font-semibold text-muted">
              <span>{vi.orders.from}</span>
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="min-h-8 rounded-md border border-transparent bg-paper/60 px-2 text-[13.5px] font-medium text-ink focus:border-jade focus:bg-white focus:outline-none"
              />
            </label>
            <span aria-hidden="true" className="text-xs text-muted">
              →
            </span>
            <label className="flex items-center gap-1.5 text-[13px] font-semibold text-muted">
              <span>{vi.orders.to}</span>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="min-h-8 rounded-md border border-transparent bg-paper/60 px-2 text-[13.5px] font-medium text-ink focus:border-jade focus:bg-white focus:outline-none"
              />
            </label>
            {(from || to) && (
              <button
                type="button"
                data-testid="orders-clear-dates"
                onClick={() => {
                  setFrom('');
                  setTo('');
                }}
                className={`rounded-md px-2 py-1 text-xs font-semibold text-muted hover:bg-paper hover:text-ink ${CHIP_TRANSITION}`}
              >
                {vi.orders.clearDates}
              </button>
            )}
          </div>
        </div>
      </div>

      <div role="group" aria-label={vi.orders.filterStatus} className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="status-chip-all"
          aria-pressed={status === ''}
          onClick={() => setStatus('')}
          className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-semibold ${CHIP_TRANSITION} ${
            status === ''
              ? 'border-ink bg-ink text-white'
              : 'border-line bg-sheet text-ink-soft hover:border-control hover:bg-white'
          }`}
        >
          <span>{vi.orders.allChip}</span>
          <span className={`text-[12px] tabular-nums ${status === '' ? 'text-white/80' : 'text-muted'}`}>{searchedOrders.length}</span>
        </button>
        {visibleStatuses.map((s) => {
          const count = statusCounts.get(s) ?? 0;
          const active = status === s;
          const alert = isAlertStatus(s);
          const label = selectedShop ? orderStatusLabel(selectedShop.platform, s) : vi.orderStatus[s];
          return (
            <button
              key={s}
              type="button"
              data-testid={`status-chip-${s}`}
              aria-pressed={active}
              onClick={() => setStatus(active ? '' : s)}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-semibold ${CHIP_TRANSITION} ${
                active
                  ? alert
                    ? 'border-lacquer bg-lacquer text-white'
                    : 'border-ink bg-ink text-white'
                  : alert
                    ? 'border-lacquer-line bg-lacquer-tint text-lacquer hover:border-lacquer/50'
                    : 'border-line bg-sheet text-ink-soft hover:border-control hover:bg-white'
              }`}
            >
              <span>{label}</span>
              <span className={`text-[12px] tabular-nums ${active ? 'text-white/80' : alert ? 'text-lacquer/80' : 'text-muted'}`}>{count}</span>
            </button>
          );
        })}
      </div>

      {orders.length >= ORDERS_PAGE_LIMIT && (
        <p role="status" className="rounded-xl border border-turmeric-line bg-turmeric-tint px-4 py-2.5 text-[13.5px] text-turmeric">
          {vi.orders.truncated(ORDERS_PAGE_LIMIT)}
        </p>
      )}
      <div className="card min-h-0 flex-1 overflow-auto">
        <OrdersTable
          orders={visibleOrders}
          shops={shops}
          links={links}
          emptyText={hasFilters ? vi.orders.emptyFiltered : vi.orders.empty}
          selectedOrderKey={selectedOrderKey}
          onOpenConversation={onOpenConversation}
          onSelectOrder={(o) => setSelectedOrderKey(`${o.shopId}|${o.platformOrderId}`)}
        />
      </div>
      <OrderDrawer
        order={selectedOrder}
        shop={selectedOrderShop}
        buyerName={selectedOrderLink?.buyerName}
        conversationId={selectedOrderLink?.conversationId}
        onClose={() => setSelectedOrderKey(null)}
        onOpenConversation={onOpenConversation}
        onOpenShop={onOpenShop}
      />
    </div>
  );
}
