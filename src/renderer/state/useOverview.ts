import { useEffect, useRef, useState } from 'react';
import type { AppEvent } from '../../core/events';
import type { OverviewQuery, OverviewReport } from '../../core/stats/overview';

const REFRESH_ON = new Set<AppEvent['type']>(['orders.synced', 'import.done', 'stock.changed', 'returns.changed', 'order.updated', 'orders.unusual_changed', 'inbox.updated', 'escalation.changed', 'reviews.synced', 'alerts.changed', 'service.settings_changed', 'shop.added', 'shop.removed', 'shop.updated']);
/** A sync announces many chats at once: one refresh covers them all. */
export const OVERVIEW_COALESCE_MS = 400;
/** The hour moves on even when nothing happens. */
const TICK_MS = 60_000;

/** Tổng quan for a period and scope. While another loads, the last report stays, so nothing jumps. `failed`: the last read did not work. */
export function useOverview(query: OverviewQuery): { report: OverviewReport | null; loading: boolean; failed: boolean } {
  // Compared by what it asks, so the caller may build it anew on every render.
  const key = JSON.stringify(query);
  const [read, setRead] = useState<{ key: string; report: OverviewReport } | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      timer = null;
      const n = ++seq.current;
      window.shopdesk.overview.get(JSON.parse(key) as OverviewQuery).then(
        (report) => {
          if (n !== seq.current) return;
          setRead({ key, report });
          setFailed(false);
        },
        () => {
          if (n === seq.current) setFailed(true);
        },
      );
    };
    refresh();
    const tick = setInterval(refresh, TICK_MS);
    const off = window.shopdesk.onEvent((e) => {
      if (REFRESH_ON.has(e.type)) timer ??= setTimeout(refresh, OVERVIEW_COALESCE_MS);
    });
    return () => {
      off();
      clearInterval(tick);
      if (timer) clearTimeout(timer);
      seq.current++;
    };
  }, [key]);
  return { report: read?.report ?? null, loading: read?.key !== key, failed };
}
