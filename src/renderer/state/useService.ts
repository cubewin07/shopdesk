import { useEffect, useRef, useState } from 'react';
import type { AppEvent } from '../../core/events';
import type { ServiceQuery } from '../../shared/ipc';

const CHATS = new Set<AppEvent['type']>(['inbox.updated', 'outbox.sent', 'escalation.changed', 'alerts.changed', 'service.settings_changed', 'shop.removed']);
const REVIEWS = new Set<AppEvent['type']>(['reviews.synced', 'service.settings_changed', 'shop.removed']);
/** Reading the chats at a start brings many events in a row. */
const SETTLE_MS = 400;

/** Loads at once, and again after such an event; the latest answer wins. Null until the first one. */
function useLive<T>(load: () => Promise<T>, key: string, events: ReadonlySet<AppEvent['type']>): T | null {
  const [value, setValue] = useState<{ key: string; value: T } | null>(null);
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    let current = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      const n = ++current;
      void latest.current().then((v) => {
        if (n === current) setValue({ key, value: v });
      });
    };
    refresh();
    const off = window.shopdesk.onEvent((e) => {
      if (!events.has(e.type)) return;
      clearTimeout(timer);
      timer = setTimeout(refresh, SETTLE_MS);
    });
    return () => {
      current = -1;
      clearTimeout(timer);
      off();
    };
  }, [key, events]);
  return value?.value ?? null;
}

export const useReplies = (q: ServiceQuery) => useLive(() => window.shopdesk.service.replies(q), JSON.stringify(q), CHATS);
/** `undefined` until loaded; null when these shops' chats aren't read. */
export const useQuestions = (q: ServiceQuery) => useLive(async () => ({ counts: await window.shopdesk.service.questions(q) }), JSON.stringify(q), CHATS)?.counts;
export const useWaiting = () => useLive(() => window.shopdesk.service.waiting(), '', CHATS);
export const useServiceSettings = () => useLive(() => window.shopdesk.service.settings(), '', CHATS);
export const useComplaints = (during: { from: string; to: string }) => useLive(() => window.shopdesk.service.complaints(during), JSON.stringify(during), REVIEWS);
export const useBadlyRated = () => useLive(() => window.shopdesk.service.badlyRated(), '', REVIEWS);
