import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Shop } from '../../../core/domain';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { OverlayScope, useOverlayStore, useRegisterOverlay } from '../ui/overlay';
import { formatDateTime, formatMoney, orderStatusLabel, statusClass } from './format';

const t = vi.orders.drawer;
const EXIT_MS = 180;
const COPY_RESET_MS = 1800;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface OrderDetailProps {
  order: StoredOrder;
  shop: Shop | undefined;
  buyerName: string | undefined;
  conversationId: string | undefined;
  onOpenConversation: (conversationId: string) => void;
  onOpenShop?: (shopId: string) => void;
}

/** Order detail body: items, variant × quantity, price, total, buyer, tracking copy, and quick navigation. */
export function OrderDetail({ order, shop, buyerName, conversationId, onOpenConversation, onOpenShop }: OrderDetailProps) {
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

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white/80 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {shop && <PlatformBadge platform={shop.platform} size="sm" />}
            <span className="min-w-0 truncate text-sm font-semibold text-ink">{shop?.displayName ?? order.shopId}</span>
          </div>
          <span className={`pill ${statusClass(order.status)}`}>{statusText}</span>
        </div>

        <dl className="grid grid-cols-1 gap-3.5 rounded-xl border border-line bg-white/60 p-4 text-sm">
          <div className="flex items-start justify-between gap-4">
            <dt className="shrink-0 text-muted">{t.buyer}</dt>
            <dd className="min-w-0 text-right font-semibold text-ink [overflow-wrap:anywhere]">{buyerName ?? order.buyerId}</dd>
          </div>
          <div className="flex items-start justify-between gap-4">
            <dt className="shrink-0 text-muted">{t.date}</dt>
            <dd className="font-mono text-[13px] text-ink">{formatDateTime(order.createdAt)}</dd>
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
          <ul className="divide-y divide-line-soft rounded-xl border border-line bg-white">
            {order.items.map((item, idx) => (
              <li key={`${item.name}-${idx}`} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink [overflow-wrap:anywhere]">{item.name}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {item.variant ? `${item.variant} × ${item.quantity}` : `× ${item.quantity}`} · {formatMoney(item.price, order.currency)}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[13px] font-semibold text-ink">
                  {formatMoney(item.price * item.quantity, order.currency)}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between rounded-xl border border-line bg-paper/70 px-4 py-3">
            <span className="text-sm font-semibold text-muted">{t.total}</span>
            <span className="font-mono text-base font-bold text-ink">{formatMoney(order.total, order.currency)}</span>
          </div>
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 border-t border-line bg-sheet px-6 py-4">
        <button
          type="button"
          data-testid="order-open-conversation"
          disabled={!conversationId}
          title={!conversationId ? t.noConversation : undefined}
          onClick={() => conversationId && onOpenConversation(conversationId)}
          className="btn-claude min-h-11 flex-1 transition-all duration-150 active:scale-[0.98] motion-reduce:transition-none"
        >
          {t.openConversation}
        </button>
        <button
          type="button"
          data-testid="order-open-shop"
          disabled={!onOpenShop}
          onClick={() => onOpenShop?.(order.shopId)}
          className="btn-secondary min-h-11 flex-1 transition-all duration-150 active:scale-[0.98] motion-reduce:transition-none"
        >
          {t.openOnPlatform}
        </button>
      </div>
    </div>
  );
}

export interface OrderDrawerProps {
  order: StoredOrder | null;
  shop: Shop | undefined;
  buyerName: string | undefined;
  conversationId: string | undefined;
  onClose: () => void;
  onOpenConversation: (conversationId: string) => void;
  onOpenShop?: (shopId: string) => void;
}

/** Right-hand order detail sheet that registers as an overlay and handles Escape / backdrop close. */
export function OrderDrawer({ order, shop, buyerName, conversationId, onClose, onOpenConversation, onOpenShop }: OrderDrawerProps) {
  const titleId = useId();
  const overlayId = useId();
  const store = useOverlayStore();
  const isOpen = order !== null;
  const isTopmost = useRegisterOverlay(isOpen, overlayId);

  const [mounted, setMounted] = useState(isOpen);
  const [entered, setEntered] = useState(false);
  const [renderedOrder, setRenderedOrder] = useState<StoredOrder | null>(order);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  if (order) {
    if (renderedOrder !== order) setRenderedOrder(order);
  }

  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      if (prefersReducedMotion()) {
        setEntered(true);
        return;
      }
      const raf = window.requestAnimationFrame(() => setEntered(true));
      return () => window.cancelAnimationFrame(raf);
    }
    setEntered(false);
    if (!mounted) return;
    if (prefersReducedMotion()) {
      setMounted(false);
      setRenderedOrder(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setMounted(false);
      setRenderedOrder(null);
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [isOpen, mounted]);

  useEffect(() => {
    if (!isOpen || !isTopmost) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!store.isTop(overlayId)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isTopmost, overlayId, store]);

  if ((!isOpen && !mounted) || !renderedOrder) return null;
  const visible = isOpen && entered;

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-testid="order-drawer-backdrop"
        onClick={() => {
          if (isTopmost) onClose();
        }}
        className={`fixed inset-0 bg-ink/35 backdrop-blur-[1px] transition-opacity duration-[180ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="order-drawer"
        className={`relative z-10 flex h-full w-[440px] max-w-full flex-col border-l border-line bg-sheet shadow-pop transition-transform duration-[180ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${
          visible ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-6 py-4">
          <h2 id={titleId} className="min-w-0 font-display text-xl font-bold tracking-tight text-ink">
            {t.title(renderedOrder.platformOrderId)}
          </h2>
          <button
            type="button"
            aria-label={t.close}
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted transition-colors duration-150 hover:bg-paper hover:text-ink motion-reduce:transition-none"
          >
            ✕
          </button>
        </div>

        <OverlayScope id={overlayId}>
          <OrderDetail
            order={renderedOrder}
            shop={shop}
            buyerName={buyerName}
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
        </OverlayScope>
      </div>
    </div>,
    document.body,
  );
}
