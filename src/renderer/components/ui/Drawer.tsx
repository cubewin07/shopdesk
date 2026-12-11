import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { vi } from '../../i18n/vi';
import { focusInitialElement, prefersReducedMotion, trapTabKey } from './focus';
import { OverlayScope, useOverlayStore, useRegisterOverlay } from './overlay';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  width?: number;
  dismissible?: boolean;
  footer?: ReactNode;
  children?: ReactNode;
  testId?: string;
}

const EXIT_MS = 120;

/** Right-hand slide-over sheet with focus trap, overlay registration, and 180ms/120ms transitions. */
export function Drawer({
  open,
  onClose,
  title,
  description,
  width = 480,
  dismissible = true,
  footer,
  children,
  testId,
}: DrawerProps) {
  const titleId = useId();
  const descId = useId();
  const overlayId = useId();
  const store = useOverlayStore();
  const isTopmost = useRegisterOverlay(open, overlayId);
  const panelRef = useRef<HTMLDivElement>(null);
  const mouseDownInsideRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  onCloseRef.current = onClose;
  dismissibleRef.current = dismissible;

  const [mounted, setMounted] = useState(open);
  const shouldRender = open || mounted;
  const closing = !open && mounted;

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    if (prefersReducedMotion()) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setMounted(false);
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;

    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const opener = active && !panel.contains(active) ? active : null;

    focusInitialElement(panel);

    return () => {
      if (opener && opener.isConnected) {
        opener.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open || !isTopmost) return;

    function onKeyDown(e: KeyboardEvent) {
      if (!store.isTop(overlayId)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (dismissibleRef.current) onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (panel) trapTabKey(e, panel);
    }

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, isTopmost, overlayId, store]);

  if (!shouldRender) return null;

  return createPortal(
    <div
      data-testid="drawer-backdrop"
      className={`fixed inset-0 z-50 flex justify-end bg-ink/40 backdrop-blur-[2px] ${
        closing ? 'animate-[fade-out_var(--dur-fast)_var(--ease-out)_both]' : 'animate-[fade-in_var(--dur-med)_var(--ease-out)_both]'
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) mouseDownInsideRef.current = false;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !mouseDownInsideRef.current && isTopmost && dismissible) {
          onClose();
        }
        mouseDownInsideRef.current = false;
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        data-testid={testId}
        tabIndex={-1}
        style={{ width: `min(${width}px, 100vw)` }}
        onMouseDown={() => {
          mouseDownInsideRef.current = true;
        }}
        className={`flex h-full max-w-full flex-col border-l border-line bg-sheet shadow-pop outline-none ${
          closing ? 'animate-[drawer-out_var(--dur-fast)_var(--ease-out)_both]' : 'animate-[drawer-in_var(--dur-med)_var(--ease-out)_both]'
        }`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line-soft px-6 py-5">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="min-w-0 font-display text-[20px] font-bold leading-snug tracking-tight text-ink break-words">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 min-w-0 text-[14px] leading-relaxed text-muted break-words">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label={vi.browser.close}
            disabled={!dismissible}
            onClick={onClose}
            className="shrink-0 rounded-lg p-1.5 text-muted transition-colors hover:bg-line-soft hover:text-ink disabled:cursor-not-allowed disabled:opacity-45"
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <OverlayScope id={overlayId}>
          {children !== undefined && children !== null && (
            <div className="min-w-0 flex-1 overflow-y-auto px-6 py-4 break-words">{children}</div>
          )}

          {footer !== undefined && footer !== null && (
            <div className="flex items-center justify-end gap-2.5 border-t border-line-soft px-6 py-4">{footer}</div>
          )}
        </OverlayScope>
      </div>
    </div>,
    document.body,
  );
}
