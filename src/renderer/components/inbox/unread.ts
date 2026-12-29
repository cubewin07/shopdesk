import type { InboxItem } from '../../../core/inbox/inbox-store';

/** Messages the owner has not read. Once the shop has written last, nothing is left to read, whatever the platform still counts. */
export function unreadMessages(it: InboxItem): number {
  return it.lastMessageFrom === 'seller_ai' || it.lastMessageFrom === 'seller_human' ? 0 : it.unreadCount;
}
