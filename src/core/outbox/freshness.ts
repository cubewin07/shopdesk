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
