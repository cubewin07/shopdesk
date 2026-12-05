import { useCallback, useEffect, useRef, useState } from 'react';
import type { EscalationView } from '../../shared/ipc';

/** Pending escalations, refreshed when they change, a shop goes away, or a buyer writes more (latest wins). */
export function useEscalations(): { items: EscalationView[]; refresh: () => void } {
  const [items, setItems] = useState<EscalationView[]>([]);
  const seq = useRef(0);
  const refresh = useCallback(() => {
    const n = ++seq.current;
    void window.shopdesk.escalations.list().then((list) => {
      if (n === seq.current) setItems(list);
    });
  }, []);
  useEffect(() => {
    refresh();
    return window.shopdesk.onEvent((e) => {
      if (e.type === 'escalation.changed' || e.type === 'shop.removed' || e.type === 'inbox.updated') refresh();
    });
  }, [refresh]);
  return { items, refresh };
}
