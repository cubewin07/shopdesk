import type { Shop } from '../../../core/domain';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { formatDateTime, formatMoney, itemLabel, orderStatusLabel, statusClass } from './format';

/** `${shopId}|${buyerId}` → the buyer's conversation. */
export type ConversationLinks = Map<string, { conversationId: string; buyerName: string }>;

interface Props {
  orders: StoredOrder[];
  shops: Shop[];
  links: ConversationLinks;
  onOpenConversation: (conversationId: string) => void;
}

const th = 'px-3 py-2 text-left text-xs font-semibold text-gray-500';
const td = 'px-3 py-2 align-top';

export function OrdersTable({ orders, shops, links, onOpenConversation }: Props) {
  const shopById = new Map(shops.map((s) => [s.id, s]));
  if (orders.length === 0) return <p className="p-6 text-sm text-gray-500">{vi.orders.empty}</p>;
  const c = vi.orders.columns;
  return (
    <table className="w-full border-collapse text-sm">
      <thead className="sticky top-0 bg-white shadow-sm">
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
            <tr key={`${o.shopId}|${o.platformOrderId}`} data-testid={`order-${o.platformOrderId}`} className="border-t border-gray-100 hover:bg-gray-50">
              <td className={td}>
                <span className="flex items-center gap-2">
                  <span className="h-4 w-1 rounded" style={{ background: shop?.color ?? '#9ca3af' }} />
                  {shop?.displayName ?? ''}
                </span>
              </td>
              <td className={`${td} font-mono`}>#{o.platformOrderId}</td>
              <td className={td}>
                {link ? (
                  <button className="text-orange-700 hover:underline" onClick={() => onOpenConversation(link.conversationId)}>
                    {link.buyerName}
                  </button>
                ) : (
                  <span className="text-gray-600">{o.buyerId}</span>
                )}
              </td>
              <td className={td}>
                {first ? itemLabel(first) : ''}
                {rest.length > 0 && <span className="ml-1 text-xs text-gray-500">{vi.orders.moreItems(rest.length)}</span>}
              </td>
              <td className={`${td} whitespace-nowrap`}>{formatMoney(o.total, o.currency)}</td>
              <td className={td}>
                <span className={`rounded-full px-2 py-0.5 text-xs whitespace-nowrap ${statusClass(o.status)}`}>{orderStatusLabel[o.status]}</span>
              </td>
              <td className={`${td} whitespace-nowrap text-gray-600`}>{formatDateTime(o.createdAt)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
