import type { Shop } from '../../../core/domain';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { formatDateTime, formatMoney, formatWhen, itemLabel, orderStatusLabel, statusClass } from './format';
import { EmptyState } from '../ui/EmptyState';

/** `${shopId}|${buyerId}` → the buyer's conversation. */
export type ConversationLinks = Map<string, { conversationId: string; buyerName: string }>;

interface Props {
  orders: StoredOrder[];
  shops: Shop[];
  links: ConversationLinks;
  emptyText?: string;
  selectedOrderKey?: string | null;
  onOpenConversation: (conversationId: string) => void;
  onSelectOrder?: (order: StoredOrder) => void;
}

const th = 'border-b border-line px-3.5 py-3 text-[12.5px] font-bold text-muted';
const td = 'px-3.5 py-3 align-middle';

export function OrdersTable({ orders, shops, links, emptyText, selectedOrderKey, onOpenConversation, onSelectOrder }: Props) {
  const shopById = new Map(shops.map((s) => [s.id, s]));
  if (orders.length === 0) return <EmptyState bare title={emptyText ?? vi.orders.empty} />;
  const c = vi.orders.columns;
  return (
    <table className="w-full border-collapse text-[14.5px]">
      <thead className="sticky top-0 z-10 bg-sheet">
        <tr>
          {[c.shop, c.id, c.buyer, c.items, c.total, c.status, c.date].map((h) => (
            <th key={h} scope="col" className={`${th} ${h === c.total ? 'pr-8 text-right' : 'text-left'}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {orders.map((o) => {
          const shop = shopById.get(o.shopId);
          const link = o.buyerId ? links.get(`${o.shopId}|${o.buyerId}`) : undefined;
          const [first, ...rest] = o.items;
          const key = `${o.shopId}|${o.platformOrderId}`;
          const selected = selectedOrderKey === key;
          return (
            <tr
              key={key}
              data-testid={`order-${o.platformOrderId}`}
              tabIndex={onSelectOrder ? 0 : undefined}
              aria-selected={selected || undefined}
              onClick={() => onSelectOrder?.(o)}
              onKeyDown={(e) => {
                if (onSelectOrder && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onSelectOrder(o);
                }
              }}
              className={`border-t border-line-soft transition-colors duration-150 motion-reduce:transition-none ${
                onSelectOrder ? 'cursor-pointer' : ''
              } ${selected ? 'bg-jade-tint/45' : 'hover:bg-white'}`}
            >
              <td className={td}>
                <span className="flex items-center gap-2">
                  {shop && <PlatformBadge platform={shop.platform} size="sm" />}
                  {shop?.displayName ?? ''}
                </span>
              </td>
              <td className={`${td} font-mono text-[13px]`}>#{o.platformOrderId}</td>
              <td className={`${td} min-w-0 [overflow-wrap:anywhere]`}>
                {link ? (
                  <button
                    type="button"
                    className="text-left font-semibold text-jade hover:text-jade-deep hover:underline"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenConversation(link.conversationId);
                    }}
                  >
                    {link.buyerName}
                  </button>
                ) : (
                  <span className="text-muted">{o.buyerId}</span>
                )}
              </td>
              <td className={`${td} min-w-0 [overflow-wrap:anywhere]`}>
                {first ? itemLabel(first) : ''}
                {rest.length > 0 && <span className="ml-1 text-xs text-muted">{vi.orders.moreItems(rest.length)}</span>}
              </td>
              <td className={`${td} pr-8 text-right font-semibold whitespace-nowrap tabular-nums`}>{formatMoney(o.total, o.currency)}</td>
              <td className={td}>
                <span className={`pill ${statusClass(o.status)}`}>{shop ? orderStatusLabel(shop.platform, o.status) : vi.orderStatus[o.status]}</span>
              </td>
              <td title={formatDateTime(o.createdAt)} className={`${td} text-[13.5px] whitespace-nowrap text-muted tabular-nums`}>
                {formatWhen(o.createdAt)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
