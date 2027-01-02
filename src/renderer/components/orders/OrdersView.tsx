import { useEffect, useMemo, useState } from 'react';
import type { OrderStatus } from '../../../connectors/types';
import type { Platform, Shop } from '../../../core/domain';
import { EXTRA_GROUPS, groupOf, MAIN_GROUPS, statusesOf, type OrderGroup } from '../../../core/orders/groups';
import type { ListedOrder, OrderFilter, OrderFlag, OrderSort } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { useOrdersPage } from '../../state/useOrders';
import { ExportButton } from '../ui/ExportButtons';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Select } from '../ui/Select';
import { useToast } from '../ui/Toast';
import { formatCount } from '../overview/format';
import { formatMoney, isAlertStatus, orderStatusLabel } from './format';
import { useHotkeys } from '../../state/useHotkeys';
import { SaleDialog } from '../store/SaleDialog';
import { SaleDrawer } from '../store/SaleDrawer';
import { StockDrawer } from '../store/StockDrawer';
import { useOverlayStore } from '../ui/overlay';
import { shopLabel } from '../shop-display';
import { ToShip } from './ToShip';
import { OrdersFreshness } from './OrdersFreshness';
import { OrderDrawer } from './OrderDrawer';
import { OrdersTable } from './OrdersTable';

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

type Period = 'all' | 'today' | '7d' | '30d' | 'custom';
/** How many calendar days each preset covers, today included. */
const PERIOD_DAYS = { today: 1, '7d': 7, '30d': 30 } as const;
const PERIOD_OPTIONS = (['all', 'today', '7d', '30d', 'custom'] as const).map((value) => ({ value, label: vi.orders.periods[value] }));

/** Local midnight, n days back. Stable within a day, so the orders are not reloaded on every render. */
const daysAgoStart = (n: number) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n).toISOString();
};

const CHIP_TRANSITION = 'transition-colors duration-150 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none';

/** Typing waits this long before the store is searched. */
export const SEARCH_WAIT_MS = 200;
const NEWEST_FIRST: OrderSort = { by: 'date', dir: 'desc' };

/** What Đơn hàng opens with: every order, those of one status, or the unusual ones. */
export type OrdersStart = OrderStatus | 'unusual' | '';
type Picked = OrderGroup | 'unusual' | '';

function Chip({ id, label, count, active, alert = false, onClick }: { id: string; label: string; count: number | null; active: boolean; alert?: boolean; onClick: () => void }) {
  const look = active
    ? alert
      ? 'border-lacquer bg-lacquer text-white'
      : 'border-cobalt bg-cobalt text-white'
    : alert
      ? 'border-lacquer-line bg-lacquer-tint text-lacquer hover:border-lacquer/50'
      : 'border-line bg-sheet text-ink-soft hover:border-control hover:bg-white';
  return (
    <button
      type="button"
      data-testid={`status-chip-${id}`}
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-semibold ${CHIP_TRANSITION} ${look}`}
    >
      <span>{label}</span>
      {count !== null && <span className={`text-[12px] tabular-nums ${active ? 'text-white/80' : alert ? 'text-lacquer/80' : 'text-muted'}`}>{formatCount(count)}</span>}
    </button>
  );
}

export function OrdersView({
  shops,
  initialFilter = '',
  initialShopId = '',
  initialOrder,
  onOpenConversation,
  onOpenShop,
}: {
  shops: Shop[];
  /** Opened from Tổng quan: start with only these orders. */
  initialFilter?: OrdersStart;
  /** Opened from the store's row there: start with its orders. */
  initialShopId?: string;
  /** Opened from a notification: start on this order. */
  initialOrder?: { shopId: string; orderId: string };
  onOpenConversation: (conversationId: string) => void;
  onOpenShop?: (shopId: string) => void;
}) {
  const [platform, setPlatform] = useState<Platform | ''>('');
  const [shopId, setShopId] = useState(initialOrder?.shopId ?? initialShopId);
  const [picked, setPicked] = useState<Picked>(initialFilter === '' || initialFilter === 'unusual' ? initialFilter : groupOf(initialFilter));
  const [typed, setTyped] = useState(initialOrder?.orderId ?? '');
  const [search, setSearch] = useState(typed);
  const [period, setPeriod] = useState<Period>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<OrderSort>(NEWEST_FIRST);
  const [selectedOrderKey, setSelectedOrderKey] = useState<string | null>(initialOrder ? `${initialOrder.shopId}|${initialOrder.orderId}` : null);
  const [selling, setSelling] = useState(false);
  const [counting, setCounting] = useState(false);
  /** Once the shared stock is open, the store sells from it and has no count of its own. */
  const [ownStock, setOwnStock] = useState(false);
  useEffect(() => void window.shopdesk.stock.openedAt().then((at) => setOwnStock(at === null)), []);
  const toast = useToast();
  const overlays = useOverlayStore();
  useHotkeys({
    'mod+n': (e) => {
      if (overlays.isOpen()) return;
      e.preventDefault();
      setSelling(true);
    },
  });

  useEffect(() => {
    const id = setTimeout(() => setSearch(typed.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(id);
  }, [typed]);

  const filter: OrderFilter = {
    limit: ORDERS_PAGE_LIMIT,
    sort,
    ...(platform && { platform }),
    ...(shopId && { shopId }),
    ...(search && { search }),
    ...(picked === 'unusual' ? { unusual: true } : picked && { statuses: statusesOf(picked) }),
    ...(period === 'custom' && from && { from: localDayStart(from) }),
    ...(period === 'custom' && to && { to: localDayEnd(to) }),
    ...(period in PERIOD_DAYS && { from: daysAgoStart(PERIOD_DAYS[period as keyof typeof PERIOD_DAYS] - 1) }),
  };
  const page = useOrdersPage(filter);
  const orders = page?.orders ?? [];

  const platforms = useMemo(() => [...new Set(shops.map((s) => s.platform))], [shops]);
  const shownShops = platform ? shops.filter((s) => s.platform === platform) : shops;
  const oneShop = shops.find((s) => s.id === shopId);

  const countOf = (g: OrderGroup) => (page ? statusesOf(g).reduce((n, s) => n + (page.counts[s] ?? 0), 0) : null);
  const everything = page && Object.values(page.counts).reduce((n, c) => n + c, 0);
  const matching = picked === 'unusual' ? (page?.unusual ?? 0) : picked ? (countOf(picked) ?? 0) : (everything ?? 0);
  const groups = [...MAIN_GROUPS, ...EXTRA_GROUPS.filter((g) => picked === g || (countOf(g) ?? 0) > 0)];
  const labelOf = (g: OrderGroup) => (oneShop && g !== 'done' ? orderStatusLabel(oneShop.platform, g) : vi.orders.groups[g]);
  const pick = (p: Picked) => setPicked(picked === p ? '' : p);
  const hasFilters = Boolean(platform || shopId || picked || search || period !== 'all');

  const selectedOrder = orders.find((o) => `${o.shopId}|${o.platformOrderId}` === selectedOrderKey) ?? null;
  const selectedShop = shops.find((s) => s.id === selectedOrder?.shopId);
  const inStore = selectedShop?.platform === 'store';

  const dismiss = (o: ListedOrder, f: OrderFlag) => {
    const set = (dismissed: boolean) => window.shopdesk.orders.dismissUnusual(o.shopId, o.platformOrderId, f.reason, dismissed);
    void set(true).then((done) => {
      if (done) toast.show({ tone: 'success', title: vi.orders.flags.dismissed(o.platformOrderId), action: { label: vi.orders.flags.undo, onClick: () => void set(false) } });
    });
  };

  return (
    <div data-testid="orders" className="flex h-full min-h-0 flex-col gap-4 px-8 pt-7 pb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="page-title">{vi.tabs.orders}</h1>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[310px]">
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
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="field w-full pl-9"
            />
          </div>
          {platforms.length > 1 && (
            <Select
              data-testid="orders-platform"
              aria-label={vi.orders.filterPlatform}
              value={platform}
              onChange={(e) => {
                const next = e.target.value as Platform | '';
                setPlatform(next);
                if (next && oneShop && oneShop.platform !== next) setShopId('');
              }}
            >
              <option value="">{vi.orders.allPlatforms}</option>
              {platforms.map((p) => (
                <option key={p} value={p}>
                  {vi.platform[p]}
                </option>
              ))}
            </Select>
          )}
          <Select aria-label={vi.orders.filterShop} value={shopId} onChange={(e) => setShopId(e.target.value)}>
            <option value="">{vi.orders.allShops}</option>
            {shownShops.map((s) => (
              <option key={s.id} value={s.id}>
                {shopLabel(s, shownShops)}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <OrdersFreshness shops={shops} />

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="order-last ml-auto flex items-center gap-2.5">
          <ExportButton request={{ what: 'orders', filter }} />
          {ownStock && (
            <button type="button" data-testid="store-stock-open" onClick={() => setCounting(true)} className="btn-quiet">
              {vi.store.stock}
            </button>
          )}
          <button type="button" data-testid="store-sale-open" title={vi.store.recordHint} onClick={() => setSelling(true)} className="btn-secondary">
            {vi.store.record}
          </button>
        </div>
        <SegmentedControl testId="orders-period" ariaLabel={vi.orders.filterPeriod} value={period} options={PERIOD_OPTIONS} onChange={setPeriod} />
        {period === 'custom' && (
          <div className="flex flex-wrap items-center gap-3">
            {(
              [
                [vi.orders.from, from, setFrom],
                [vi.orders.to, to, setTo],
              ] as const
            ).map(([label, value, set]) => (
              <label key={label} className="flex items-center gap-2 text-[13.5px] font-semibold text-muted">
                {label}
                <input type="date" value={value} onChange={(e) => set(e.target.value)} className="field text-sm font-medium" />
              </label>
            ))}
          </div>
        )}
      </div>

      <div role="group" aria-label={vi.orders.filterStatus} className="flex flex-wrap items-center gap-2">
        <Chip id="all" label={vi.orders.allChip} count={everything} active={picked === ''} onClick={() => setPicked('')} />
        {groups.map((g) => (
          <Chip key={g} id={g} label={labelOf(g)} count={countOf(g)} active={picked === g} alert={g !== 'done' && isAlertStatus(g)} onClick={() => pick(g)} />
        ))}
        {(picked === 'unusual' || (page?.unusual ?? 0) > 0) && (
          <Chip id="unusual" label={vi.orders.unusual} count={page?.unusual ?? null} active={picked === 'unusual'} alert onClick={() => pick('unusual')} />
        )}
      </div>

      {page && matching > orders.length && orders.length > 0 && (
        <p role="status" className="rounded-xl border border-turmeric-line bg-turmeric-tint px-4 py-2.5 text-[13.5px] text-turmeric">
          {vi.orders.truncated(formatCount(orders.length), formatCount(matching))}
        </p>
      )}
      {(picked === 'to_ship' || picked === 'to_confirm') && onOpenShop && <ToShip orders={orders} shops={shops} onOpenShop={onOpenShop} />}
      <div className="card min-h-0 overflow-auto">
        {page && (
          <OrdersTable
            orders={orders}
            shops={shops}
            sort={sort}
            onSort={setSort}
            explain={picked === 'unusual'}
            onDismiss={dismiss}
            emptyText={picked === 'unusual' ? vi.orders.unusualEmpty : hasFilters ? vi.orders.emptyFiltered : vi.orders.empty}
            selectedOrderKey={selectedOrderKey}
            onOpenConversation={onOpenConversation}
            onSelectOrder={(o) => setSelectedOrderKey(`${o.shopId}|${o.platformOrderId}`)}
          />
        )}
      </div>
      {selling && (
        <SaleDialog
          onClose={() => setSelling(false)}
          onSave={async (sale) => {
            const saved = await window.shopdesk.store.record(sale);
            toast.show({ tone: 'success', title: vi.store.dialog.saved(saved.id, formatMoney(saved.total, 'VND')) });
          }}
        />
      )}
      {counting && <StockDrawer onClose={() => setCounting(false)} />}
      {inStore && selectedOrder && <SaleDrawer key={selectedOrder.platformOrderId} id={selectedOrder.platformOrderId} onClose={() => setSelectedOrderKey(null)} />}
      <OrderDrawer
        order={inStore ? null : selectedOrder}
        shop={selectedShop}
        buyerName={selectedOrder?.buyerName}
        conversationId={selectedOrder?.conversationId ?? undefined}
        onClose={() => setSelectedOrderKey(null)}
        onOpenConversation={onOpenConversation}
        onOpenShop={onOpenShop}
        onDismiss={selectedOrder ? (f) => dismiss(selectedOrder, f) : undefined}
      />
    </div>
  );
}
