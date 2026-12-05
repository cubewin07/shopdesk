import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { BuyerOrders } from './BuyerOrders';
import { ProductLookup } from './ProductLookup';

const devButton = 'w-full rounded border border-dashed border-gray-400 py-2 text-xs hover:bg-gray-50';

export function BuyerPanel({ item, shop, onSimulate }: { item: InboxItem; shop: Shop | undefined; onSimulate: () => void }) {
  const [newestOrder, setNewestOrder] = useState<StoredOrder | null>(null);
  return (
    <aside className="w-72 shrink-0 space-y-4 overflow-y-auto border-l border-gray-200 p-4 text-sm">
      <div>
        <div className="text-base font-semibold">{item.buyerName}</div>
        <div className="text-gray-600">
          {vi.inbox.buyerPanel.shop}: {shop ? `${vi.platformBadge[shop.platform]} ${shop.displayName}` : ''}
        </div>
      </div>
      <BuyerOrders conversationId={item.id} shopId={item.shopId} onLoaded={(list) => setNewestOrder(list[0] ?? null)} />
      <ProductLookup shopId={item.shopId} />
      {shop?.platform === 'fake' && (
        <div className="space-y-2">
          <button data-testid="simulate-buyer" onClick={onSimulate} className={devButton}>
            {vi.inbox.simulate}
          </button>
          {newestOrder && (
            <button
              data-testid="simulate-order"
              onClick={() => void window.shopdesk.dev.simulateOrderUpdate(item.shopId, newestOrder.platformOrderId, 'delivered')}
              className={devButton}
            >
              {vi.inbox.buyerPanel.simulateOrder}
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
