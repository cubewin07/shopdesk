import { useCallback, useEffect, useRef, useState } from 'react';
import type { InboxItem, InboxView, StoredMessage } from '../../core/inbox/inbox-store';

const REFRESH_ON = new Set(['inbox.updated', 'outbox.sent', 'outbox.failed', 'escalation.changed', 'shop.removed', 'shop.updated']);

/** Latest-wins loader: a slow older response never overwrites a newer one. */
function useLatest<T>(load: () => Promise<T>, initial: T, deps: unknown[]) {
  const [value, setValue] = useState<T>(initial);
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const refresh = useCallback(() => {
    const n = ++seq.current;
    return load().then((v) => {
      if (n === seq.current) setValue(v);
    });
  }, deps);
  return { value, refresh };
}

const EMPTY_COUNTS: Record<InboxView, number> = { all: 0, unread: 0, needs_reply: 0, waiting_owner: 0 };

/** Unified inbox list, kept in sync with main-process events. */
export function useInbox(view: InboxView) {
  const { value: items, refresh } = useLatest(() => window.shopdesk.inbox.list({ view }), [] as InboxItem[], [view]);
  useEffect(() => {
    void refresh();
    return window.shopdesk.onEvent((e) => {
      if (REFRESH_ON.has(e.type)) void refresh();
    });
  }, [refresh]);
  return { items, refresh };
}

/** Exact per-view conversation counts from SQL COUNT, kept in sync with main-process events. */
export function useInboxCounts(shopId?: string): Record<InboxView, number> {
  const { value: counts, refresh } = useLatest(() => window.shopdesk.inbox.counts(shopId), EMPTY_COUNTS, [shopId]);
  useEffect(() => {
    void refresh();
    return window.shopdesk.onEvent((e) => {
      if (REFRESH_ON.has(e.type)) void refresh();
    });
  }, [refresh]);
  return counts;
}

/** Messages of one conversation; marks it read when opened and when new messages arrive. */
export function useConversation(conversationId: string | null) {
  const { value: messages, refresh } = useLatest(
    () => (conversationId ? window.shopdesk.inbox.messages(conversationId) : Promise.resolve([])),
    [] as StoredMessage[],
    [conversationId],
  );
  useEffect(() => {
    void refresh();
    if (!conversationId) return;
    void window.shopdesk.inbox.markRead(conversationId);
    return window.shopdesk.onEvent((e) => {
      if ((e.type === 'inbox.updated' || e.type === 'outbox.sent' || e.type === 'outbox.failed') && e.conversationId === conversationId) {
        void refresh();
        if (e.type === 'inbox.updated') void window.shopdesk.inbox.markRead(conversationId);
      }
    });
  }, [conversationId, refresh]);
  return { messages, refresh };
}
