import type { InboxItem } from '../../../core/inbox/inbox-store';

const DAY_MS = 24 * 60 * 60_000;

const waitedSince = (it: InboxItem) => (it.lastMessageAt ? new Date(it.lastMessageAt).getTime() : 0);

/** The one after the open conversation, wrapping round, so skipping a buyer moves on instead of bouncing back. */
export function nextAfter(queue: InboxItem[], openId: string | null): InboxItem | undefined {
  const at = queue.findIndex((it) => it.id === openId);
  const next = queue[(at + 1) % (queue.length || 1)];
  return next?.id === openId ? undefined : next;
}

/**
 * Who the owner should answer next. Drafts Claude is holding for approval come first, then buyers of
 * the last 24 hours, longest wait on top. Older chats follow, newest first: a shop's old chats are
 * loaded too, and a question from months ago must not outrank today's buyers.
 */
export function nextUp(items: InboxItem[], now = Date.now()): InboxItem[] {
  const seen = new Set<string>();
  const open = items.filter((it) => {
    if (seen.has(it.id) || it.counterpart === 'non_buyer') return false;
    seen.add(it.id);
    return it.state === 'waiting_owner' || it.needsReply;
  });
  const drafts = open.filter((it) => it.state === 'waiting_owner');
  const waiting = open.filter((it) => it.state !== 'waiting_owner');
  const recent = waiting.filter((it) => now - waitedSince(it) < DAY_MS);
  const older = waiting.filter((it) => now - waitedSince(it) >= DAY_MS);
  const longestFirst = (a: InboxItem, b: InboxItem) => waitedSince(a) - waitedSince(b);
  return [...drafts.sort(longestFirst), ...recent.sort(longestFirst), ...older.sort((a, b) => longestFirst(b, a))];
}
