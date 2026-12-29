import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { OrderDrawer } from '../orders/OrderDrawer';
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
  onOrders,
  open = false,
}: {
  item: InboxItem;
  shop: Shop | undefined;
  onSimulate: () => void;
  onInsertProduct?: (line: string) => void;
  onOpenShop?: (shopId: string) => void;
  /** How many orders the buyer has, whether or not the panel is open. */
  onOrders?: (conversationId: string, count: number) => void;
  /** Beside the chat; over it in narrow windows. */
  open?: boolean;
}) {
  const [newestOrder, setNewestOrder] = useState<StoredOrder | null>(null);
  const [openOrder, setOpenOrder] = useState<StoredOrder | null>(null);
  return (
    <aside
      id="buyer-panel"
      aria-label={vi.inbox.buyerPanel.label}
      className={`w-[290px] shrink-0 flex-col gap-[22px] overflow-y-auto border-l border-line-soft bg-paper px-[18px] py-[18px] max-xl:absolute max-xl:top-[76px] max-xl:right-0 max-xl:bottom-0 max-xl:z-20 max-xl:shadow-pop ${open ? 'flex' : 'hidden'}`}
    >
      <BuyerOrders
        // A new buyer starts empty: the last one's orders must not show while theirs load.
        key={item.id}
        conversationId={item.id}
        shopId={item.shopId}
        platform={shop?.platform}
        onLoaded={(list) => {
          setNewestOrder(list[0] ?? null);
          onOrders?.(item.id, list.length);
        }}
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
