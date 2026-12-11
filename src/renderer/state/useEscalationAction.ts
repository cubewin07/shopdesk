import { useCallback, useEffect, useRef, useState } from 'react';
import type { ActResult, OperatorAction } from '../../shared/ipc';
import { vi } from '../i18n/vi';

/** Maps an escalation action result to plain-words Vietnamese error lines, or null when done. */
export function describeActResult(res: ActResult): string[] | null {
  switch (res.status) {
    case 'done':
      return null;
    case 'blocked':
      return [vi.inbox.blockedTitle, ...res.reasons.map((r) => vi.inbox.reasons[r])];
    case 'stale':
      return [vi.inbox.stale];
    case 'invalid':
      return [vi.approvals.errors[res.error] ?? vi.inbox.invalid];
  }
}

/**
 * Runs an operator action (`send`, `edit`, `instruct`, `ignore`) for one escalation.
 * Ignores re-entry while an action is already in flight and maps errors to plain Vietnamese.
 */
export function useEscalationAction(
  id: string,
  onDone: (action: OperatorAction) => void,
): { run(action: OperatorAction, text?: string): Promise<void>; busy: boolean; error: string[] | null } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[] | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setError(null);
  }, [id]);

  const run = useCallback(
    async (action: OperatorAction, text?: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setError(null);
      try {
        const msg = describeActResult(await window.shopdesk.escalations.act(id, action, text));
        if (!mountedRef.current) return;
        if (msg) setError(msg);
        else onDoneRef.current(action);
      } catch {
        if (mountedRef.current) setError([vi.inbox.failed]);
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [id],
  );

  return { run, busy, error };
}
