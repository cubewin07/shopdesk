import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { OrderDrawer } from '../orders/OrderDrawer';
import { PlatformBadge } from '../PlatformBadge';
import { BuyerOrders } from './BuyerOrders';
import { ProductLookup } from './ProductLookup';

const devButton =
  'min-h-10 w-full rounded-[10px] border border-dashed border-test px-3 text-[13px] font-semibold text-test hover:bg-white';

export function BuyerPanel({
  item,
  shop,
  onSimulate,
  onInsertProduct,
  onOpenShop,
}: {
  item: InboxItem;
  shop: Shop | undefined;
  onSimulate: () => void;
  onInsertProduct?: (line: string) => void;
  onOpenShop?: (shopId: string) => void;
}) {
  const [newestOrder, setNewestOrder] = useState<StoredOrder | null>(null);
  const [openOrder, setOpenOrder] = useState<StoredOrder | null>(null);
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
      <BuyerOrders
        conversationId={item.id}
        shopId={item.shopId}
        platform={shop?.platform}
        onLoaded={(list) => setNewestOrder(list[0] ?? null)}
        onOpen={setOpenOrder}
      />
      <ProductLookup shopId={item.shopId} onInsert={onInsertProduct} />
      {shop?.platform === 'fake' && (
        <details
          data-testid="dev-tools"
          className="group rounded-[10px] text-[13px]"
        >
          <summary className="cursor-pointer list-none py-1 font-semibold text-test select-none marker:hidden">
            <span className="inline-block transition-transform duration-[var(--dur-fast)] group-open:rotate-90">
              ›
            </span>{' '}
            {vi.inbox.buyerPanel.devTools}
          </summary>
          <div className="mt-2 space-y-2">
            <button
              data-testid="simulate-buyer"
              onClick={onSimulate}
              className={devButton}
            >
              {vi.inbox.simulate}
            </button>
            {newestOrder && (
              <button
                data-testid="simulate-order"
                onClick={() =>
                  void window.shopdesk.dev.simulateOrderUpdate(
                    item.shopId,
                    newestOrder.platformOrderId,
                    'delivered',
                  )
                }
                className={devButton}
              >
                {vi.inbox.buyerPanel.simulateOrder}
              </button>
            )}
          </div>
        </details>
      )}
      <OrderDrawer
        order={openOrder}
        shop={shop}
        buyerName={item.buyerName}
        conversationId={item.id}
        onClose={() => setOpenOrder(null)}
        // Already in this conversation: "Mở hội thoại" just closes the drawer.
        onOpenConversation={() => setOpenOrder(null)}
        onOpenShop={onOpenShop}
      />
    </aside>
  );
}
