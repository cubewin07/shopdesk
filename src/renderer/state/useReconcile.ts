import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReconcileQuery, ReconcileReport } from '../../core/reconcile/reconcile';

/** Đối soát for a period and scope. Keeps the last report while a new one loads; the latest answer wins. */
export function useReconcile(query: ReconcileQuery): { report: ReconcileReport | null; failed: boolean; reload: () => void } {
  const [report, setReport] = useState<ReconcileReport | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const latest = useRef(query);
  latest.current = query;
  const reload = useCallback(() => {
    const n = ++seq.current;
    window.shopdesk.reconcile.get(latest.current).then(
      (r) => {
        if (n !== seq.current) return;
        setReport(r);
        setFailed(false);
      },
      () => n === seq.current && setFailed(true),
    );
  }, []);
  const key = JSON.stringify(query);
  useEffect(() => {
    reload();
    const off = window.shopdesk.onEvent((e) => {
      if (e.type === 'orders.synced' || e.type === 'import.done' || e.type === 'shop.removed') reload();
    });
    return () => {
      seq.current++;
      off();
    };
  }, [key, reload]);
  return { report, failed, reload };
}
