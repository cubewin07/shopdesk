import { useEffect, useState } from 'react';
import type { NavState } from '../../core/browser';

/** Navigation state of one shop's workspace, following main-process events. */
export function useNavState(shopId: string | null): NavState | null {
  const [state, setState] = useState<NavState | null>(null);
  useEffect(() => {
    setState(null);
    if (!shopId) return;
    let live = true;
    void window.shopdesk.browser.state(shopId).then((s) => {
      if (live) setState((cur) => cur ?? s);
    });
    const off = window.shopdesk.onEvent((e) => {
      if (e.type === 'browser.state' && e.state.shopId === shopId) setState(e.state);
    });
    return () => {
      live = false;
      off();
    };
  }, [shopId]);
  return state;
}
