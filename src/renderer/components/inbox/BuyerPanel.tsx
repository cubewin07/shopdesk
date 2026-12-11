import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { BuyerOrders } from './BuyerOrders';
import { ProductLookup } from './ProductLookup';

const devButton = 'min-h-10 w-full rounded-[10px] border border-dashed border-test px-3 text-[13px] font-semibold text-test hover:bg-white';

export function BuyerPanel({
  item,
  shop,
  onSimulate,
  onInsertProduct,
}: {
  item: InboxItem;
  shop: Shop | undefined;
  onSimulate: () => void;
  onInsertProduct?: (line: string) => void;
}) {
  const [newestOrder, setNewestOrder] = useState<StoredOrder | null>(null);
  return (
    <aside className="flex w-[290px] shrink-0 flex-col gap-[22px] overflow-y-auto border-l border-line px-[18px] py-[18px]">
      <div className="flex flex-col gap-1">
        <h2 className="label-sm">{vi.inbox.buyerPanel.buyer}</h2>
        <div className="text-[15px] font-semibold">{item.buyerName}</div>
        {shop && (
          <div className="flex items-center gap-1.5 text-[13.5px] text-muted">
            <PlatformBadge platform={shop.platform} size="xs" />
            {shop.displayName}
          </div>
        )}
      </div>
      <BuyerOrders conversationId={item.id} shopId={item.shopId} onLoaded={(list) => setNewestOrder(list[0] ?? null)} />
      <ProductLookup shopId={item.shopId} onInsert={onInsertProduct} />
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
