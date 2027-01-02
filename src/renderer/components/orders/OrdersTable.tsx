import { Fragment } from 'react';
import type { Shop } from '../../../core/domain';
import type { ListedOrder, OrderFlag, OrderSort } from '../../../core/orders/orders-store';
import { unusualReason } from '../../../shared/unusual.vi';
import { vi } from '../../i18n/vi';
import { TO_PREPARE } from '../../../core/orders/pick-list';
import { PlatformBadge } from '../PlatformBadge';
import { Flags } from './Flags';
import { formatDateTime, formatWhen, itemLabel, orderStatusLabel, statusClass, totalText } from './format';
import { EmptyState } from '../ui/EmptyState';

export const orderKey = (o: { shopId: string; platformOrderId: string }): string => `${o.shopId}|${o.platformOrderId}`;

interface Props {
  /** Tick boxes, by `orderKey`, where several orders can be worked on at once. */
  ticks?: { ticked: ReadonlySet<string>; onTick: (keys: string[], on: boolean) => void };
  orders: ListedOrder[];
  shops: Shop[];
  emptyText?: string;
  selectedOrderKey?: string | null;
  sort: OrderSort;
  onSort: (sort: OrderSort) => void;
  /** Give each warning in full with a way to dismiss it, instead of only its name. */
  explain?: boolean;
  onDismiss: (order: ListedOrder, flag: OrderFlag) => void;
  onOpenConversation: (conversationId: string) => void;
  onSelectOrder?: (order: ListedOrder) => void;
}

const th = 'border-b border-line px-2 xl:px-3.5 text-[12.5px] font-bold text-muted';
const td = 'px-2 py-3 align-middle xl:px-3.5';
/** What a column starts with: the newest and largest first, but statuses in the order they happen. */
const FIRST = { date: 'desc', total: 'desc', status: 'asc' } as const;

function SortHeader({ by, label, sort, onSort, right = false }: { by: OrderSort['by']; label: string; sort: OrderSort; onSort: (s: OrderSort) => void; right?: boolean }) {
  const active = sort.by === by;
  const up = active && sort.dir === 'asc';
  return (
    <th scope="col" aria-sort={active ? (up ? 'ascending' : 'descending') : 'none'} className={`${th} py-1 ${right ? 'text-right xl:pr-6' : 'text-left'}`}>
      <button
        type="button"
        data-testid={`sort-${by}`}
        title={vi.orders.sortBy(label)}
        onClick={() => onSort({ by, dir: active ? (up ? 'desc' : 'asc') : FIRST[by] })}
        className={`-mx-2 inline-flex min-h-8 items-center gap-1 rounded-md px-2 whitespace-nowrap hover:text-cobalt ${active ? 'text-cobalt' : ''}`}
      >
        {label}
        <svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={active ? '' : 'opacity-40'}>
          {active ? <path d={up ? 'M2.5 7.5 6 4l3.5 3.5' : 'M2.5 4.5 6 8l3.5-3.5'} /> : <path d="M3 4.5 6 2l3 2.5M3 7.5 6 10l3-2.5" />}
        </svg>
      </button>
    </th>
  );
}

function Buyer({ order, inStore, onOpenConversation }: { order: ListedOrder; inStore: boolean; onOpenConversation: (id: string) => void }) {
  const { buyerId, conversationId } = order;
  const name = order.buyerName || buyerId;
  if (!name && inStore) return <span className="text-muted">{vi.store.walkIn}</span>;
  if (!name) return <span title={vi.orders.unknownBuyerWhy} className="text-muted">{vi.orders.unknownBuyer}</span>;
  if (!conversationId) return <span className={order.buyerName ? '' : 'text-muted'}>{name}</span>;
  return (
    <button
      type="button"
      className="text-left font-semibold text-cobalt hover:underline"
      onClick={(e) => {
        e.stopPropagation();
        onOpenConversation(conversationId);
      }}
    >
      {name}
    </button>
  );
}

/** An earlier year's date may break before its year: as one word it pushes the table out of the smallest window. */
function When({ iso }: { iso: string }) {
  const [day, year] = formatWhen(iso).split(/(?<=\/)(?=\d{4}$)/);
  return (
    <>
      {day}
      {year && (
        <>
          <wbr />
          {year}
        </>
      )}
    </>
  );
}

export function OrdersTable({ orders, shops, emptyText, selectedOrderKey, sort, onSort, explain = false, ticks, onDismiss, onOpenConversation, onSelectOrder }: Props) {
  const shopById = new Map(shops.map((s) => [s.id, s]));
  if (orders.length === 0) return <EmptyState bare title={emptyText ?? vi.orders.empty} />;
  const c = vi.orders.columns;
  const plain = `${th} py-3 text-left`;
  const keys = orders.map(orderKey);
  const every = ticks !== undefined && keys.every((k) => ticks.ticked.has(k));
  return (
    <table className="w-full border-collapse text-[14.5px]">
      <thead className="sticky top-0 z-10 bg-sheet">
        <tr>
          {ticks && (
            <th scope="col" className="w-11 p-0">
              <label className="flex min-h-11 cursor-pointer items-center justify-center pl-2">
                <input
                  type="checkbox"
                  aria-label={vi.orders.prep.tickAll}
                  checked={every}
                  ref={(el) => {
                    if (el) el.indeterminate = !every && keys.some((k) => ticks.ticked.has(k));
                  }}
                  onChange={(e) => ticks.onTick(keys, e.target.checked)}
                  className="h-[18px] w-[18px] accent-cobalt"
                />
              </label>
            </th>
          )}
          {[c.shop, c.id, c.buyer, c.items].map((h) => (
            <th key={h} scope="col" className={plain}>
              {h}
            </th>
          ))}
          <SortHeader by="total" label={c.total} sort={sort} onSort={onSort} right />
          <SortHeader by="status" label={c.status} sort={sort} onSort={onSort} />
          <SortHeader by="date" label={c.date} sort={sort} onSort={onSort} />
        </tr>
      </thead>
      <tbody>
        {orders.map((o) => {
          const shop = shopById.get(o.shopId);
          const [first, ...rest] = o.items;
          const key = orderKey(o);
          const selected = selectedOrderKey === key;
          const explained = explain && o.flags.length > 0;
          return (
            <Fragment key={key}>
              <tr
                data-testid={`order-${o.platformOrderId}`}
                tabIndex={onSelectOrder ? 0 : undefined}
                aria-selected={selected || undefined}
                onClick={() => onSelectOrder?.(o)}
                onKeyDown={(e) => {
                  // Not the keys of a button inside the row.
                  if (onSelectOrder && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectOrder(o);
                  }
                }}
                className={`border-t border-line-soft transition-colors duration-150 motion-reduce:transition-none ${
                  onSelectOrder ? 'cursor-pointer' : ''
                } ${selected ? 'bg-cobalt-tint' : 'hover:bg-white'}`}
              >
                {ticks && (
                  // The whole cell ticks: a near miss must not open the order.
                  <td className="w-11 p-0" onClick={(e) => e.stopPropagation()}>
                    <label className="flex min-h-11 cursor-pointer items-center justify-center pl-2">
                      <input type="checkbox" aria-label={vi.orders.prep.tick(o.platformOrderId)} checked={ticks.ticked.has(key)} onChange={(e) => ticks.onTick([key], e.target.checked)} className="h-[18px] w-[18px] accent-cobalt" />
                    </label>
                  </td>
                )}
                <td className={td}>
                  <span className="flex items-center gap-2">
                    {shop && <PlatformBadge platform={shop.platform} size="sm" />}
                    {shop?.displayName ?? ''}
                  </span>
                </td>
                <td className={`${td} min-w-[76px] font-mono text-[13px] [overflow-wrap:anywhere] xl:whitespace-nowrap`}>
                  #{o.platformOrderId}
                  {o.preparedAt && TO_PREPARE.has(o.status) && (
                    <span title={vi.orders.prep.markedAt(formatDateTime(o.preparedAt))} className="block font-sans text-[12.5px] font-semibold whitespace-nowrap text-jade">
                      {vi.orders.prep.mark}
                    </span>
                  )}
                </td>
                <td className={`${td} min-w-[76px] [overflow-wrap:anywhere]`}>
                  <Buyer order={o} inStore={shop?.platform === 'store'} onOpenConversation={onOpenConversation} />
                </td>
                <td className={`${td} min-w-[130px] [overflow-wrap:anywhere]`}>
                  {first ? itemLabel(first) : ''}
                  {rest.length > 0 && <span className="ml-1 text-xs text-muted">{vi.orders.moreItems(rest.length)}</span>}
                </td>
                <td className={`${td} text-right font-semibold whitespace-nowrap tabular-nums xl:pr-6`}>{totalText(o, shop?.platform)}</td>
                <td className={td}>
                  <span className={`pill ${statusClass(o.status)}`}>{shop ? orderStatusLabel(shop.platform, o.status) : vi.orderStatus[o.status]}</span>
                  {!explain &&
                    o.flags.map((f) => (
                      <span key={f.reason} title={f.detail} className="mt-1 block text-[12.5px] font-semibold text-lacquer">
                        {unusualReason[f.reason]}
                      </span>
                    ))}
                </td>
                <td title={formatDateTime(o.createdAt)} className={`${td} text-[13.5px] text-muted tabular-nums xl:whitespace-nowrap`}>
                  <When iso={o.createdAt} />
                </td>
              </tr>
              {/* A row of its own: the reasons need the table's whole width in a small window. */}
              {explained && (
                <tr>
                  <td colSpan={ticks ? 8 : 7} className="px-2 pb-3 xl:px-3.5">
                    <Flags order={o} onDismiss={(f) => onDismiss(o, f)} />
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
