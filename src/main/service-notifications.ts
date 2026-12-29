import type { EventBus } from '../core/events';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { ShopsRepo } from '../core/store/shops-repo';

const MAX_NAME = 60;
const NAMED = 3;
const cut = (s: string) => (s.length > MAX_NAME ? `${s.slice(0, MAX_NAME - 1)}…` : s);

/** "A, B, C và 2 khách khác". */
const names = (list: string[], others: string) => {
  const rest = list.length - NAMED;
  return list.slice(0, NAMED).map(cut).join(', ') + (rest > 0 ? ` và ${rest} ${others}` : '');
};

/** macOS notifications for buyers who wait too long and badly rated products: also when the app is in front, like a shop that is logged out. */
export function startServiceNotifications(bus: EventBus, d: { inbox: InboxStore; repo: ShopsRepo; notify: (title: string, body: string) => void }): () => void {
  const off = [
    bus.on('buyer.waiting', ({ waits, minutes }) => {
      const buyers = waits.map((w) => d.inbox.get(w.conversationId)?.buyerName ?? 'Khách');
      const [first] = waits;
      if (!first) return;
      if (waits.length === 1) d.notify(cut(`${d.repo.get(first.shopId)?.displayName ?? 'ShopDesk'}: ${buyers[0]}`), `Khách chờ quá ${minutes} phút mà chưa có ai trả lời.`);
      else d.notify(`${waits.length} khách chờ quá ${minutes} phút`, names(buyers, 'khách khác'));
    }),
    bus.on('product.badlyRated', ({ products }) => {
      const [first] = products;
      if (!first) return;
      if (products.length === 1) d.notify('Sản phẩm bị đánh giá thấp', `${cut(first.name)}: ${first.low} trên ${first.total} đánh giá chỉ được 1–3 sao.`);
      else d.notify(`${products.length} sản phẩm bị đánh giá thấp`, names(products.map((p) => p.name), 'sản phẩm khác'));
    }),
  ];
  return () => off.forEach((f) => f());
}
