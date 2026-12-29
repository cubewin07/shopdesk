import { useCallback, useEffect, useRef, useState } from 'react';
import type { InboxItem, InboxView, StoredMessage } from '../../core/inbox/inbox-store';
import type { UnsentMessage } from '../../core/outbox/outbox';

const REFRESH_ON = new Set(['inbox.updated', 'inbox.read', 'outbox.sent', 'outbox.failed', 'outbox.superseded', 'outbox.dismissed', 'escalation.changed', 'shop.removed', 'shop.updated']);

/** What was loaded for one chat, and nothing until it is: another buyer's messages must never stand under this one's name. */
function useOfConversation<T>(conversationId: string | null, load: (id: string) => Promise<T>, nothing: T) {
  const { value, refresh } = useLatest(
    async () => ({ of: conversationId, data: conversationId ? await load(conversationId) : nothing }),
    { of: null as string | null, data: nothing },
    [conversationId],
  );
  return { data: value.of === conversationId ? value.data : nothing, refresh };
}

const NO_MESSAGES: StoredMessage[] = [];
const NO_UNSENT: UnsentMessage[] = [];

/** Latest-wins loader: a slow older response never overwrites a newer one. */
function useLatest<T>(load: () => Promise<T>, initial: T, deps: unknown[]) {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const refresh = useCallback(() => {
    const n = ++seq.current;
    return load().then((v) => {
      if (n !== seq.current) return;
      setValue(v);
      setLoaded(true);
    });
  }, deps);
  return { value, loaded, refresh };
}

const EMPTY_COUNTS: Record<InboxView, number> = { all: 0, unread: 0, needs_reply: 0, waiting_owner: 0 };

/** Unified inbox list, kept in sync with main-process events. `limit`: the newest this many (IPC maximum 500). `shopId`: of one shop. */
export function useInbox(view: InboxView, limit?: number, shopId?: string) {
  const { value: items, loaded, refresh } = useLatest(() => window.shopdesk.inbox.list({ view, ...(limit && { limit }), ...(shopId && { shopId }) }), [] as InboxItem[], [view, limit, shopId]);
  useEffect(() => {
    void refresh();
    return window.shopdesk.onEvent((e) => {
      if (REFRESH_ON.has(e.type)) void refresh();
    });
  }, [refresh]);
  return { items, loaded, refresh };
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

/** The same counts for each shop, by shop id. */
export function useInboxCountsByShop(): Record<string, Record<InboxView, number>> {
  const { value: counts, refresh } = useLatest(() => window.shopdesk.inbox.countsByShop(), {} as Record<string, Record<InboxView, number>>, []);
  useEffect(() => {
    void refresh();
    return window.shopdesk.onEvent((e) => {
      if (REFRESH_ON.has(e.type)) void refresh();
    });
  }, [refresh]);
  return counts;
}

/** Messages of one conversation; marks it read when opened, and when new messages arrive while the owner is looking. */
export function useConversation(conversationId: string | null) {
  const { data: messages, refresh } = useOfConversation(conversationId, (id) => window.shopdesk.inbox.messages(id), NO_MESSAGES);
  useEffect(() => {
    void refresh();
    if (!conversationId) return;
    const markRead = () => void window.shopdesk.inbox.markRead(conversationId);
    markRead();
    // What comes while the owner is in another app is unread until they are back.
    window.addEventListener('focus', markRead);
    const off = window.shopdesk.onEvent((e) => {
      if ((e.type === 'inbox.updated' || e.type === 'outbox.sent' || e.type === 'outbox.failed') && e.conversationId === conversationId) {
        void refresh();
        if (e.type === 'inbox.updated' && document.hasFocus()) markRead();
      }
    });
    return () => {
      off();
      window.removeEventListener('focus', markRead);
    };
  }, [conversationId, refresh]);
  return { messages, refresh };
}

/** Replies of one conversation not delivered yet; refreshed whenever the outbox or the chat changes. */
export function useUnsent(conversationId: string | null) {
  const { data: unsent, refresh } = useOfConversation(conversationId, (id) => window.shopdesk.inbox.unsent(id), NO_UNSENT);
  useEffect(() => {
    void refresh();
    if (!conversationId) return;
    return window.shopdesk.onEvent((e) => {
      if ((e.type === 'inbox.updated' || e.type.startsWith('outbox.')) && 'conversationId' in e && e.conversationId === conversationId) void refresh();
    });
  }, [conversationId, refresh]);
  return { unsent, refresh };
}
