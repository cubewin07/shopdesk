import type { Shop } from '../../../core/domain';
import type { ListedOrder } from '../../../core/orders/orders-store';
import { ORDER_PAGES } from '../../../shared/order-pages';
import { vi } from '../../i18n/vi';
import { formatCount } from '../overview/format';
import { PlatformBadge } from '../PlatformBadge';

const t = vi.orders.toShip;
const TO_SHIP = new Set(['to_confirm', 'to_ship']);

/** The shops with orders to hand over, each one press from its own order page. The owner confirms there: ShopDesk never does. */
export function ToShip({ orders, shops, onOpenShop }: { orders: readonly ListedOrder[]; shops: Shop[]; onOpenShop: (shopId: string) => void }) {
  const waiting = shops.flatMap((shop) => {
    const url = ORDER_PAGES[shop.platform];
    const n = orders.filter((o) => o.shopId === shop.id && TO_SHIP.has(o.status)).length;
    return url && n > 0 ? [{ shop, url, n }] : [];
  });
  if (waiting.length === 0) return null;
  const open = (shopId: string, url: string) => {
    onOpenShop(shopId);
    void window.shopdesk.browser.navigate(shopId, { kind: 'go', url }).catch(() => undefined);
  };
  return (
    <section data-testid="orders-to-ship" className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="text-note text-muted">{t.label}</span>
      {waiting.map(({ shop, url, n }) => (
        <button key={shop.id} type="button" className="btn-secondary min-h-9 gap-2 px-3.5 text-sm" onClick={() => open(shop.id, url)}>
          <PlatformBadge platform={shop.platform} size="xs" />
          {t.open(shop.displayName, formatCount(n))}
        </button>
      ))}
    </section>
  );
}
