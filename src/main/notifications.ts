import type { EventBus } from '../core/events';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { ShopsRepo } from '../core/store/shops-repo';
import { unusualReason } from '../shared/unusual.vi';

export interface NotificationDeps {
  inbox: InboxStore;
  repo: ShopsRepo;
  notify: (title: string, body: string) => void;
  isFocused: () => boolean;
}

const MAX_BODY = 80;
/** An unusual order's reason with its figures needs more room than a chat line. */
const MAX_REASON = 180;
const truncate = (s: string, max = MAX_BODY) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** macOS notifications for new buyer messages, shops that need logging in again and unusual orders. */
export function startNotifications(bus: EventBus, deps: NotificationDeps): () => void {
  const offMessages = bus.on('inbox.updated', (e) => {
    if (!e.live || deps.isFocused()) return;
    const item = deps.inbox.get(e.conversationId);
    const shop = deps.repo.get(e.shopId);
    if (!item || !shop || item.lastMessageFrom !== 'buyer' || item.counterpart !== 'buyer') return;
    deps.notify(`${shop.displayName}: ${item.buyerName}`, truncate(item.lastText ?? ''));
  });
  // A logged-out shop stops receiving messages: always worth telling, even when focused.
  const offSession = bus.on('session.changed', (e) => {
    if (e.state !== 'logged_out' && e.state !== 'verification_required') return;
    const shop = deps.repo.get(e.shopId);
    if (shop) deps.notify('ShopDesk', `Shop ${shop.displayName} cần đăng nhập lại`);
  });
  // Emitted once per order and reason, so it is shown even when focused: it won't come again.
  const offUnusual = bus.on('order.unusual', (e) => {
    const shop = deps.repo.get(e.shopId);
    if (shop) deps.notify(`${shop.displayName}: ${unusualReason[e.reason].toLocaleLowerCase('vi-VN')}`, truncate(`Đơn #${e.platformOrderId}: ${e.detail}`, MAX_REASON));
  });
  return () => {
    offMessages();
    offSession();
    offUnusual();
  };
}
