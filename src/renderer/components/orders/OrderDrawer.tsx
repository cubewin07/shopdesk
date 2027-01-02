import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Shop } from '../../../core/domain';
import type { OrderFlag, StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { Drawer } from '../ui/Drawer';
import { Flags } from './Flags';
import { OrderStory, type StoryLinks } from './OrderStory';
import { formatDateTime, formatMoney, orderStatusLabel, statusClass, totalText } from './format';

const t = vi.orders.drawer;
const COPY_RESET_MS = 1800;

/** Warnings are known in Đơn hàng only: next to a chat an order comes without them. */
type ShownOrder = StoredOrder & { flags?: OrderFlag[] };

export interface OrderDetailProps {
  order: ShownOrder;
  shop: Shop | undefined;
  buyerName: string | undefined;
  conversationId: string | undefined;
  onOpenConversation: (conversationId: string) => void;
  onOpenShop?: (shopId: string) => void;
  onDismiss?: (flag: OrderFlag) => void;
  /** Where the order is, above what is in it. */
  story?: ReactNode;
  /** When true, omits outer padding and action footer (supplied by the enclosing Drawer). */
  embedded?: boolean;
}

function OrderActions({
  shopId,
  conversationId,
  onOpenConversation,
  onOpenShop,
}: {
  shopId: string;
  conversationId: string | undefined;
  onOpenConversation: (conversationId: string) => void;
  onOpenShop?: (shopId: string) => void;
}) {
  return (
    <>
      <button
        type="button"
        data-testid="order-open-conversation"
        disabled={!conversationId}
        title={!conversationId ? t.noConversation : undefined}
        onClick={() => conversationId && onOpenConversation(conversationId)}
        className="btn-primary min-h-11 flex-1 transition-all duration-150 active:scale-[0.98] motion-reduce:transition-none"
      >
        {t.openConversation}
      </button>
      <button
        type="button"
        data-testid="order-open-shop"
        disabled={!onOpenShop}
        onClick={() => onOpenShop?.(shopId)}
        className="btn-secondary min-h-11 flex-1 transition-all duration-150 active:scale-[0.98] motion-reduce:transition-none"
      >
        {t.openOnPlatform}
      </button>
    </>
  );
}

/** Order detail body: items, variant × quantity, price, total, buyer, tracking copy, and quick navigation. */
export function OrderDetail({ order, shop, buyerName, conversationId, onOpenConversation, onOpenShop, onDismiss, story, embedded = false }: OrderDetailProps) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCopied(false);
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, [order.shopId, order.platformOrderId]);

  const statusText = shop ? orderStatusLabel(shop.platform, order.status) : vi.orderStatus[order.status];

  const handleCopyTracking = async () => {
    if (!order.trackingNo || !navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(order.trackingNo);
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), COPY_RESET_MS);
  };

  const content = (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] border-2 border-line bg-white/80 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {shop && <PlatformBadge platform={shop.platform} size="sm" />}
          <span className="min-w-0 truncate text-sm font-semibold text-ink">{shop?.displayName ?? order.shopId}</span>
        </div>
        <span className={`pill ${statusClass(order.status)}`}>{statusText}</span>
      </div>

      {onDismiss && order.flags && order.flags.length > 0 && (
        <section data-testid="order-flags" className="space-y-2.5">
          <h3 className="label-sm">{vi.orders.flags.title}</h3>
          <div className="border-y border-lacquer-line py-3">
            <Flags order={{ platformOrderId: order.platformOrderId, flags: order.flags }} onDismiss={onDismiss} />
          </div>
        </section>
      )}

      {story}

      <dl className="grid grid-cols-1 gap-3.5 rounded-[18px] border-2 border-line bg-white/60 p-4 text-sm">
        <div className="flex items-start justify-between gap-4">
          <dt className="shrink-0 text-muted">{t.buyer}</dt>
          <dd className="min-w-0 text-right font-semibold text-ink [overflow-wrap:anywhere]">
            {buyerName || order.buyerName || order.buyerId || (
              <>
                <span className="block text-muted">{vi.orders.unknownBuyer}</span>
                <span className="block text-[12.5px] font-normal text-muted">{vi.orders.unknownBuyerWhy}</span>
              </>
            )}
          </dd>
        </div>
        <div className="flex items-start justify-between gap-4">
          <dt className="shrink-0 text-muted">{t.date}</dt>
          <dd className="text-sm text-ink tabular-nums">{formatDateTime(order.createdAt)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="shrink-0 text-muted">{t.tracking}</dt>
          <dd className="flex min-w-0 items-center gap-2">
            {order.trackingNo ? (
              <>
                <span className="min-w-0 font-mono text-[13px] font-medium text-ink [overflow-wrap:anywhere]">{order.trackingNo}</span>
                <button
                  type="button"
                  data-testid="copy-tracking"
                  onClick={() => void handleCopyTracking()}
                  className="shrink-0 rounded-md border border-control bg-white px-2.5 py-1 text-xs font-semibold text-ink transition-colors duration-150 hover:bg-paper active:scale-[0.98] motion-reduce:transition-none"
                >
                  {copied ? t.copied : t.copy}
                </button>
              </>
            ) : (
              <span className="text-muted">{t.noTracking}</span>
            )}
          </dd>
        </div>
      </dl>

      <section className="space-y-2.5">
        <h3 className="label-sm">{t.items}</h3>
        <ul className="divide-y divide-line-soft rounded-[18px] border-2 border-line bg-white">
          {order.items.map((item, idx) => (
            <li key={`${item.name}-${idx}`} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink [overflow-wrap:anywhere]">{item.name}</p>
                {!item.unnamed && (
                  <p className="mt-0.5 text-xs text-muted">
                    {item.variant ? `${item.variant} × ${item.quantity}` : `× ${item.quantity}`}
                    {item.price > 0 && ` · ${formatMoney(item.price, order.currency)}`}
                  </p>
                )}
              </div>
              {/* ShopManager's order list has no price per product: 0 means not known, never free. */}
              {item.price > 0 && (
                <span className="shrink-0 text-sm font-semibold text-ink tabular-nums">{formatMoney(item.price * item.quantity, order.currency)}</span>
              )}
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between rounded-[18px] border-2 border-line bg-paper/70 px-4 py-3">
          <span className="text-sm font-semibold text-muted">{t.total}</span>
          <span data-testid="order-total" className="text-base font-bold text-ink tabular-nums">{totalText(order, shop?.platform)}</span>
        </div>
      </section>
    </div>
  );

  if (embedded) return content;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{content}</div>
      <div className="flex flex-wrap items-center gap-2.5 border-t border-line bg-sheet px-6 py-4">
        <OrderActions
          shopId={order.shopId}
          conversationId={conversationId}
          onOpenConversation={onOpenConversation}
          onOpenShop={onOpenShop}
        />
      </div>
    </div>
  );
}

export interface OrderDrawerProps {
  order: ShownOrder | null;
  shop: Shop | undefined;
  buyerName: string | undefined;
  conversationId: string | undefined;
  onClose: () => void;
  onOpenConversation: (conversationId: string) => void;
  onOpenShop?: (shopId: string) => void;
  onDismiss?: (flag: OrderFlag) => void;
  links?: StoryLinks;
}

/** Right-hand order detail sheet backed by the shared `ui/Drawer` shell. */
export function OrderDrawer({ order, shop, buyerName, conversationId, onClose, onOpenConversation, onOpenShop, onDismiss, links }: OrderDrawerProps) {
  const lastOrderRef = useRef<ShownOrder | null>(order);
  if (order) lastOrderRef.current = order;
  const displayOrder = order ?? lastOrderRef.current;

  return (
    <Drawer
      open={order !== null}
      onClose={onClose}
      title={displayOrder ? t.title(displayOrder.platformOrderId) : ''}
      width={440}
      testId="order-drawer"
      footer={
        displayOrder ? (
          <OrderActions
            shopId={displayOrder.shopId}
            conversationId={conversationId}
            onOpenConversation={(cid) => {
              onClose();
              onOpenConversation(cid);
            }}
            onOpenShop={
              onOpenShop
                ? (sid) => {
                    onClose();
                    onOpenShop(sid);
                  }
                : undefined
            }
          />
        ) : undefined
      }
    >
      {displayOrder && (
        <OrderDetail
          order={displayOrder}
          shop={shop}
          buyerName={buyerName}
          conversationId={conversationId}
          onOpenConversation={onOpenConversation}
          onOpenShop={onOpenShop}
          onDismiss={onDismiss}
          story={<OrderStory key={`${displayOrder.shopId}|${displayOrder.platformOrderId}`} order={displayOrder} links={links} />}
          embedded
        />
      )}
    </Drawer>
  );
}
