import type { EventBus } from '../core/events';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { ShopsRepo } from '../core/store/shops-repo';

export interface NotificationDeps {
  inbox: InboxStore;
  repo: ShopsRepo;
  notify: (title: string, body: string) => void;
  isFocused: () => boolean;
}

const MAX_BODY = 80;
const truncate = (s: string) => (s.length > MAX_BODY ? `${s.slice(0, MAX_BODY - 1)}…` : s);

/** macOS notifications for new buyer messages and shops that need logging in again. */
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
  return () => {
    offMessages();
    offSession();
  };
}
