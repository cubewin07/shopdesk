import type { Sender } from '../../connectors/types';

/**
 * Freshness check (spec §6.4 step 3): a reply is stale when the buyer wrote again after the
 * message the sender based it on. Seller messages (including our own echoes) never make it stale.
 * `messages` is the conversation in chronological order.
 */
export function isFresh(messages: readonly { platformMessageId: string; sender: Sender }[], basedOnMessageId: string | null): boolean {
  const start = basedOnMessageId === null ? -1 : messages.findIndex((m) => m.platformMessageId === basedOnMessageId);
  if (basedOnMessageId !== null && start < 0) return false;
  return !messages.slice(start + 1).some((m) => m.sender === 'buyer');
}

const SHOP_REPLY: Sender[] = ['seller_human', 'seller_ai'];

/**
 * Stricter freshness for Claude's replies (spec §6.4 step 3): also stale when anyone from the shop
 * replied after `basedOnMessageId`, or when a reply to this conversation is still waiting to be sent.
 * This stops double replies; it is not applied to humans typing several messages in a row.
 */
export function isFreshForAi(messages: readonly { platformMessageId: string; sender: Sender }[], basedOnMessageId: string | null, pendingCount: number): boolean {
  if (pendingCount > 0 || !isFresh(messages, basedOnMessageId)) return false;
  const start = basedOnMessageId === null ? -1 : messages.findIndex((m) => m.platformMessageId === basedOnMessageId);
  return !messages.slice(start + 1).some((m) => SHOP_REPLY.includes(m.sender));
}
