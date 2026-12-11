import type { Shop } from '../../../core/domain';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { formatDateTime, formatMoney, itemLabel, orderStatusLabel, statusClass } from './format';

/** `${shopId}|${buyerId}` → the buyer's conversation. */
export type ConversationLinks = Map<string, { conversationId: string; buyerName: string }>;

interface Props {
  orders: StoredOrder[];
  shops: Shop[];
  links: ConversationLinks;
  emptyText?: string;
  onOpenConversation: (conversationId: string) => void;
}

const th = 'border-b border-line px-3.5 py-3 text-left text-[12.5px] font-bold text-muted';
const td = 'px-3.5 py-3 align-top';

export function OrdersTable({ orders, shops, links, emptyText, onOpenConversation }: Props) {
  const shopById = new Map(shops.map((s) => [s.id, s]));
  if (orders.length === 0) return <p className="p-6 text-muted">{emptyText ?? vi.orders.empty}</p>;
  const c = vi.orders.columns;
  return (
    <table className="w-full border-collapse text-[14.5px]">
      <thead className="sticky top-0 bg-sheet">
        <tr>
          {[c.shop, c.id, c.buyer, c.items, c.total, c.status, c.date].map((h) => (
            <th key={h} className={th}>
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
          return (
            <tr key={`${o.shopId}|${o.platformOrderId}`} data-testid={`order-${o.platformOrderId}`} className="border-t border-line-soft hover:bg-white">
              <td className={td}>
                <span className="flex items-center gap-2">
                  {shop && <PlatformBadge platform={shop.platform} size="sm" />}
                  {shop?.displayName ?? ''}
                </span>
              </td>
              <td className={`${td} font-mono text-[13px]`}>#{o.platformOrderId}</td>
              <td className={`${td} min-w-0 [overflow-wrap:anywhere]`}>
                {link ? (
                  <button className="text-left font-semibold text-jade hover:text-jade-deep hover:underline" onClick={() => onOpenConversation(link.conversationId)}>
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
              <td className={`${td} font-mono text-[13.5px] whitespace-nowrap`}>{formatMoney(o.total, o.currency)}</td>
              <td className={td}>
                <span className={`pill ${statusClass(o.status)}`}>{shop ? orderStatusLabel(shop.platform, o.status) : vi.orderStatus[o.status]}</span>
              </td>
              <td className={`${td} font-mono text-[13px] whitespace-nowrap text-muted`}>{formatDateTime(o.createdAt)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
