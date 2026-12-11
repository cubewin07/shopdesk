import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { vi } from '../../i18n/vi';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
  testId?: string;
}

export interface ToastInput {
  tone: ToastTone;
  title: string;
  body?: string;
  action?: ToastAction;
  durationMs?: number;
  testId?: string;
}

export interface ToastApi {
  show: (t: ToastInput) => string;
  dismiss: (id: string) => void;
}

interface ToastRecord {
  id: string;
  tone: ToastTone;
  title: string;
  body?: string;
  action?: ToastAction;
  durationMs: number;
  testId?: string;
}

interface ToastStateValue {
  toasts: ToastRecord[];
  dismiss: (id: string) => void;
  registerStrip: () => () => void;
}

const MAX_TOASTS = 3;
const DEFAULT_DURATION_MS = 4000;
const ERROR_DURATION_MS = 8000;

const ToastApiContext = createContext<ToastApi | null>(null);
const ToastStateContext = createContext<ToastStateValue | null>(null);

function ToneIcon({ tone }: { tone: ToastTone }) {
  if (tone === 'success') {
    return (
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0 text-jade">
        <circle cx="12" cy="12" r="9" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    );
  }
  if (tone === 'error') {
    return (
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0 text-lacquer">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v5" />
        <path d="M12 16h.01" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0 text-ink-soft">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 8h.01" />
    </svg>
  );
}

function ToastItem({
  toast,
  variant,
  onDismiss,
}: {
  toast: ToastRecord;
  variant: 'floating' | 'strip';
  onDismiss: (id: string) => void;
}) {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(toast.durationMs);
  const startedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (paused || toast.durationMs <= 0) return;
    if (remainingRef.current <= 0) {
      onDismiss(toast.id);
      return;
    }
    startedAtRef.current = Date.now();
    const delay = remainingRef.current;
    const timer = window.setTimeout(() => {
      remainingRef.current = 0;
      onDismiss(toast.id);
    }, delay);

    return () => {
      window.clearTimeout(timer);
      if (startedAtRef.current !== null) {
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
        startedAtRef.current = null;
      }
    };
  }, [paused, toast.durationMs, toast.id, onDismiss]);

  const toneSurface =
    toast.tone === 'error'
      ? 'border-lacquer-line bg-lacquer-tint text-ink'
      : 'border-line bg-sheet text-ink';

  const containerClass =
    variant === 'floating'
      ? `pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-pop animate-[fade-in_var(--dur-med)_var(--ease-out)_both] ${toneSurface}`
      : `flex min-w-0 max-w-full items-center gap-2 rounded-lg border px-2.5 py-1 text-[13px] shadow-raise animate-[fade-in_var(--dur-fast)_var(--ease-out)_both] ${toneSurface}`;

  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      data-testid={toast.testId}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={containerClass}
    >
      <ToneIcon tone={toast.tone} />
      <div className={variant === 'floating' ? 'min-w-0 flex-1' : 'flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5'}>
        <div className="min-w-0 text-[13.5px] font-semibold leading-snug break-words">{toast.title}</div>
        {toast.body && (
          <div className={variant === 'floating' ? 'mt-0.5 min-w-0 text-[13px] leading-snug text-muted break-words' : 'min-w-0 text-[12.5px] text-muted break-words'}>
            {toast.body}
          </div>
        )}
      </div>
      {toast.action && (
        <button
          type="button"
          data-testid={toast.action.testId}
          onClick={() => {
            toast.action!.onClick();
            onDismiss(toast.id);
          }}
          className="shrink-0 rounded-md px-1.5 py-0.5 text-[13px] font-bold text-jade transition-colors hover:bg-jade-tint hover:text-jade-deep"
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        aria-label={vi.browser.close}
        onClick={() => onDismiss(toast.id)}
        className="shrink-0 rounded-md p-1 text-muted transition-colors hover:bg-line-soft hover:text-ink"
      >
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  );
}

/** Provides toast state, auto-dismiss timers, and floating viewport when no toolbar strip is active. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const [stripCount, setStripCount] = useState(0);
  const nextIdRef = useRef(0);

  const dismiss = useCallback((id: string) => {
    setToasts((cur) => cur.filter((item) => item.id !== id));
  }, []);

  const show = useCallback((input: ToastInput) => {
    const id = `toast-${++nextIdRef.current}`;
    const durationMs = input.durationMs ?? (input.tone === 'error' ? ERROR_DURATION_MS : DEFAULT_DURATION_MS);
    const next: ToastRecord = {
      id,
      tone: input.tone,
      title: input.title,
      body: input.body,
      action: input.action,
      durationMs,
      testId: input.testId,
    };
    setToasts((cur) => [...cur, next].slice(-MAX_TOASTS));
    return id;
  }, []);

  const registerStrip = useCallback(() => {
    setStripCount((n) => n + 1);
    return () => setStripCount((n) => Math.max(0, n - 1));
  }, []);

  const api = useMemo<ToastApi>(() => ({ show, dismiss }), [show, dismiss]);
  const state = useMemo<ToastStateValue>(() => ({ toasts, dismiss, registerStrip }), [toasts, dismiss, registerStrip]);

  return (
    <ToastApiContext.Provider value={api}>
      <ToastStateContext.Provider value={state}>
        {children}
        {stripCount === 0 && toasts.length > 0 && (
          <div
            data-testid="toast-viewport"
            className="pointer-events-none fixed right-5 bottom-5 z-40 flex w-[360px] max-w-[calc(100vw-2.5rem)] flex-col gap-2.5"
          >
            {toasts.map((toast) => (
              <ToastItem key={toast.id} toast={toast} variant="floating" onDismiss={dismiss} />
            ))}
          </div>
        )}
      </ToastStateContext.Provider>
    </ToastApiContext.Provider>
  );
}

/**
 * Toolbar-row toast strip rendered when a native shop view is active.
 * Suppresses the floating viewport while mounted so toasts are never hidden beneath the native view.
 */
export function ToastStrip() {
  const ctx = useContext(ToastStateContext);
  if (!ctx) throw new Error('ToastStrip must be used inside ToastProvider');
  const { toasts, dismiss, registerStrip } = ctx;

  useLayoutEffect(() => registerStrip(), [registerStrip]);

  if (toasts.length === 0) return null;

  return (
    <div data-testid="toast-strip" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-paper px-3 py-1.5">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} variant="strip" onDismiss={dismiss} />
      ))}
    </div>
  );
}

/** Returns `show` and `dismiss` helpers for displaying transient toast notices. */
export function useToast(): ToastApi {
  const ctx = useContext(ToastApiContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
