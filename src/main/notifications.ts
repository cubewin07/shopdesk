import type { EventBus } from '../core/events';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { ShopsRepo } from '../core/store/shops-repo';
import { UNUSUAL_REASONS } from '../core/orders/unusual';
import { unusualReason, unusualSummary } from '../shared/unusual.vi';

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
  // Each order and reason is emitted once, so it is shown even when focused: it won't come again.
  const offUnusual = bus.on('order.unusual', ({ shopId, orders }) => {
    const shop = deps.repo.get(shopId);
    const [first] = orders;
    if (!shop || !first) return;
    const n = new Set(orders.map((o) => o.platformOrderId)).size;
    if (n === 1) {
      const reasons = orders.map((o) => unusualReason[o.reason].toLocaleLowerCase('vi-VN')).join(', ');
      return deps.notify(`${shop.displayName}: ${reasons}`, truncate(`Đơn #${first.platformOrderId}: ${orders.map((o) => o.detail).join('. ')}`, MAX_REASON));
    }
    const counted = UNUSUAL_REASONS.map((reason) => ({ reason, count: orders.filter((o) => o.reason === reason).length })).filter((r) => r.count > 0);
    deps.notify(`${shop.displayName}: ${n} đơn bất thường`, counted.map((r) => unusualSummary[r.reason](r.count)).join(', '));
  });
  return () => {
    offMessages();
    offSession();
    offUnusual();
  };
}
