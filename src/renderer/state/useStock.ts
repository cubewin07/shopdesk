import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppEvent } from '../../core/events';
import type { StockPage } from '../../core/stock/stock-page';

const REFRESH_ON = new Set<AppEvent['type']>(['stock.changed', 'shop.added', 'shop.removed', 'shop.updated']);
const COALESCE_MS = 300;

/** Reads again when something it shows has changed; meanwhile the last answer stays, so nothing jumps. */
export function useLive<T>(read: () => Promise<T>, on: ReadonlySet<AppEvent['type']> = REFRESH_ON): { data: T | null; failed: boolean; refresh: () => Promise<void> } {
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
    let timer: ReturnType<typeof setTimeout> | null = null;
    void refresh();
    const off = window.shopdesk.onEvent((e) => {
      if (on.has(e.type)) timer ??= setTimeout(() => ((timer = null), void refresh()), COALESCE_MS);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
      seq.current++;
    };
  }, [refresh, on]);
  return { data, failed, refresh };
}

const readStock = () => window.shopdesk.stock.page();
export const useStock = () => useLive<StockPage>(readStock);
