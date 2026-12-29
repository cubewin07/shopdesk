import { useCallback, useEffect, useState } from 'react';
import { isOnline, type OnlineShop, type Shop } from '../../core/domain';

/** Shops list kept in sync with main-process events. */
export function useShops() {
  const [shops, setShops] = useState<OnlineShop[]>([]);
  /** With the owner's own store: for pages about sales, orders and money. */
  const [everyShop, setEveryShop] = useState<Shop[]>([]);
  /** False until the first list arrives, so "no shops yet" is never shown by mistake. */
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(
    () =>
      window.shopdesk.shops.list().then((list) => {
        setShops(list.filter(isOnline));
        setEveryShop(list);
        setLoaded(true);
      }),
    [],
  );

  useEffect(() => {
    void refresh();
    return window.shopdesk.onEvent((e) => {
      if (e.type === 'shop.added' || e.type === 'shop.removed' || e.type === 'shop.updated') void refresh();
    });
  }, [refresh]);

  return { shops, everyShop, loaded, refresh };
}
