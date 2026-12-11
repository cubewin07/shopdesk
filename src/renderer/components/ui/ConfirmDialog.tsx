import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Dialog } from './Dialog';

export interface ConfirmDialogProps {
  open: boolean;
  tone: 'danger' | 'neutral';
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
  confirmTestId?: string;
}

/** Confirmation dialog with double-click guard and inline loading spinner during async actions. */
export function ConfirmDialog({
  open,
  tone,
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onClose,
  confirmTestId,
}: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function handleConfirm() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn-secondary min-h-11" disabled={busy} onClick={onClose}>
            {cancelLabel}
          </button>
          <button
            type="button"
            data-testid={confirmTestId}
            data-autofocus={tone === 'neutral' ? '' : undefined}
            className={tone === 'danger' ? 'btn-danger min-h-11' : 'btn-primary min-h-11'}
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => void handleConfirm()}
          >
            {busy && (
              <svg
                data-testid="confirm-spinner"
                aria-hidden="true"
                className="h-4 w-4 animate-spin"
                viewBox="0 0 24 24"
                fill="none"
              >
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                <path className="opacity-85" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v3a5 5 0 0 0-5 5H4z" />
              </svg>
            )}
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="min-w-0 text-[15px] leading-relaxed text-ink break-words">{body}</div>
    </Dialog>
  );
}
