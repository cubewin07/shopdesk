import { useCallback, useEffect, useRef, useState } from 'react';
import type { CostItems } from '../../core/finance/cost-items';
import type { CostsQuery, CostsReport } from '../../core/finance/costs-report';

/** Reads again when asked to; while it does, the last answer stays, so nothing jumps. */
function useRead<T>(read: () => Promise<T>): { data: T | null; failed: boolean; refresh: () => Promise<void> } {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    try {
      const d = await read();
      if (n !== seq.current) return;
      setData(d);
      setFailed(false);
    } catch {
      if (n === seq.current) setFailed(true);
    }
  }, [read]);
  useEffect(() => {
    void refresh();
    return () => void seq.current++;
  }, [refresh]);
  return { data, failed, refresh };
}

export const useCostItems = (days: number) => useRead<CostItems>(useCallback(() => window.shopdesk.finance.costItems(days), [days]));

export function useCosts(query: CostsQuery) {
  // The query is made anew on every render; its content says whether it changed.
  const key = JSON.stringify(query);
  return useRead<CostsReport>(useCallback(() => window.shopdesk.finance.costs(JSON.parse(key) as CostsQuery), [key]));
}
