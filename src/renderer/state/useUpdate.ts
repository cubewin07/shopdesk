import { useEffect, useState } from 'react';
import type { UpdateState } from '../../core/update/update-flow';

/** Where the update stands, kept in sync with main; null until the first answer. */
export function useUpdate(): UpdateState | null {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    // An event that arrives before the first answer is newer than that answer.
    let heard = false;
    const off = window.shopdesk.onEvent((e) => {
      if (e.type !== 'update.changed') return;
      heard = true;
      setState(e.state);
    });
    void window.shopdesk.update.state().then((s) => {
      if (!heard) setState(s);
    });
    return off;
  }, []);
  return state;
}
