import type { EventBus } from '../core/events';
import type { StockPage } from '../core/stock/stock-page';

/** Several shops finish reading at about the same time: one look covers them. */
export const STOCK_COALESCE_MS = 1500;
const NAMED = 3;

/** Tells the owner the moment goods run out while shops still offer them. What had run out before ShopDesk started isn't news. */
export function watchSoldOut(bus: EventBus, read: () => StockPage, d: { notify: (title: string, body: string) => void; onError: (e: unknown) => void }): () => void {
  let known: Set<string> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const look = () => {
    timer = null;
    try {
      const page = read();
      if (!page.openedAt) return;
      const shops = new Map<string, number>();
      for (const l of page.toChange) if (l.why === 'oversell' && l.sellable === 0) shops.set(l.goodsId, (shops.get(l.goodsId) ?? 0) + 1);
      const fresh = known ? [...shops.keys()].filter((id) => !known!.has(id)) : [];
      known = new Set(shops.keys());
      if (fresh.length === 0) return;
      const names = fresh.slice(0, NAMED).map((id) => page.rows.find((r) => r.id === id)!.name);
      const more = fresh.length > NAMED ? ` và ${fresh.length - NAMED} mã khác` : '';
      const listings = fresh.reduce((n, id) => n + shops.get(id)!, 0);
      d.notify(fresh.length === 1 ? 'Vừa hết hàng' : `Vừa hết ${fresh.length} mã hàng`, `${names.join(', ')}${more}. Còn ${listings} sản phẩm trên sàn cần chỉnh về 0.`);
    } catch (e) {
      d.onError(e);
    }
  };
  const off = bus.on('stock.changed', () => void (timer ??= setTimeout(look, STOCK_COALESCE_MS)));
  timer = setTimeout(look, STOCK_COALESCE_MS);
  return () => {
    off();
    if (timer) clearTimeout(timer);
  };
}
