import { useCallback, useEffect, useState } from 'react';
import type { Shop } from '../../core/domain';

/** Shops list kept in sync with main-process events. */
export function useShops() {
  const [shops, setShops] = useState<Shop[]>([]);
  const refresh = useCallback(() => window.shopdesk.shops.list().then(setShops), []);

  useEffect(() => {
    void refresh();
    return window.shopdesk.onEvent((e) => {
      if (e.type === 'shop.added' || e.type === 'shop.removed' || e.type === 'shop.updated') void refresh();
    });
  }, [refresh]);

  return { shops, refresh };
}
