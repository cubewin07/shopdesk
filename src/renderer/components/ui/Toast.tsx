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
  registerSlot: () => () => void;
  /** A toolbar strip is showing the toasts, so nothing else should. */
  inStrip: boolean;
}

const MAX_TOASTS = 3;
const DEFAULT_DURATION_MS = 4000;
const ERROR_DURATION_MS = 8000;

const ToastApiContext = createContext<ToastApi | null>(null);
const ToastStateContext = createContext<ToastStateValue | null>(null);

function ToneIcon({ tone, className = 'mt-0.5' }: { tone: ToastTone; className?: string }) {
  if (tone === 'success') {
    return (
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0 text-jade`}>
        <circle cx="12" cy="12" r="9" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    );
  }
  if (tone === 'error') {
    return (
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0 text-lacquer`}>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v5" />
        <path d="M12 16h.01" />
      </svg>
    );
  }
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" className={`${className} shrink-0 text-ink-soft`}>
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
      ? `pointer-events-auto flex shrink-0 flex-wrap items-start gap-x-2 gap-y-1.5 rounded-[18px] border-2 py-2.5 pr-2 pl-3 shadow-raise animate-[fade-in_var(--dur-med)_var(--ease-out)_both] ${toneSurface}`
      : `pointer-events-auto flex h-9 min-w-0 max-w-full items-center gap-2 rounded-full border-2 px-2.5 text-[13px] shadow-raise animate-[toast-slide-in_var(--dur-med)_var(--ease-out)_both] ${toneSurface}`;

  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      data-testid={toast.testId}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={containerClass}
    >
      <ToneIcon tone={toast.tone} className={variant === 'floating' ? 'mt-0.5' : ''} />
      {/* Room for a few words: what doesn't fit beside them, the action, goes under them. */}
      <div className={variant === 'floating' ? 'min-w-0 grow basis-[120px]' : 'flex min-w-0 flex-1 items-center gap-2'}>
        <div
          className={
            variant === 'floating'
              ? 'min-w-0 text-[13.5px] font-semibold leading-snug break-words'
              : 'min-w-0 truncate text-[13px] font-semibold leading-none'
          }
        >
          {toast.title}
        </div>
        {toast.body && (
          <div
            className={
              variant === 'floating'
                ? 'mt-0.5 min-w-0 text-[13px] leading-snug text-muted break-words'
                : 'hidden min-w-0 truncate text-[12.5px] text-muted sm:inline'
            }
          >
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
          className={`shrink-0 rounded-md px-1.5 py-0.5 text-[13px] font-bold text-cobalt transition-colors hover:bg-cobalt-tint ${variant === 'floating' ? 'order-last ml-[18px]' : ''}`}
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
  const [slotCount, setSlotCount] = useState(0);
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

  const registerSlot = useCallback(() => {
    setSlotCount((n) => n + 1);
    return () => setSlotCount((n) => Math.max(0, n - 1));
  }, []);

  const api = useMemo<ToastApi>(() => ({ show, dismiss }), [show, dismiss]);
  const state = useMemo<ToastStateValue>(() => ({ toasts, dismiss, registerStrip, registerSlot, inStrip: stripCount > 0 }), [toasts, dismiss, registerStrip, registerSlot, stripCount]);

  return (
    <ToastApiContext.Provider value={api}>
      <ToastStateContext.Provider value={state}>
        {children}
        {stripCount === 0 && slotCount === 0 && toasts.length > 0 && (
          <div
            /* Only where no rail is on screen: in the app, toasts sit in the rail's ToastSlot. */
            data-testid="toast-viewport"
            className="pointer-events-none fixed bottom-3 left-3 z-40 flex w-[208px] flex-col gap-2"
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
 * The rail's own space for toasts: the shop list gives way, so a toast covers no control and no
 * conversation. When even that is not enough the oldest is cut off, never the pause switch below;
 * a short window shows only the newest.
 */
export function ToastSlot() {
  const ctx = useContext(ToastStateContext);
  if (!ctx) throw new Error('ToastSlot must be used inside ToastProvider');
  const { toasts, dismiss, registerSlot, inStrip } = ctx;
  useLayoutEffect(() => registerSlot(), [registerSlot]);
  if (inStrip || toasts.length === 0) return null;
  return (
    <div data-testid="toast-viewport" className="mt-2 flex min-h-0 flex-col-reverse gap-2 overflow-hidden [@media(max-height:760px)]:[&>*:not(:first-child)]:hidden">
      {[...toasts].reverse().map((toast) => (
        <ToastItem key={toast.id} toast={toast} variant="floating" onDismiss={dismiss} />
      ))}
    </div>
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
    <div
      data-testid="toast-strip"
      className="pointer-events-none absolute inset-y-0 right-0 z-10 flex max-w-[calc(100%-172px)] items-center justify-end gap-2 bg-gradient-to-l from-paper via-paper/95 to-transparent pr-3 pl-8"
    >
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
