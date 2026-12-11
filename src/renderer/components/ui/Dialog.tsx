import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { OverlayScope, useOverlayStore, useRegisterOverlay } from './overlay';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg';
  dismissible?: boolean;
  footer?: ReactNode;
  children?: ReactNode;
  testId?: string;
}

const EXIT_MS = 120;

const SIZE_CLASSES: Record<NonNullable<DialogProps['size']>, string> = {
  sm: 'w-[420px]',
  md: 'w-[520px]',
  lg: 'w-[640px]',
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function isElementFocusable(el: HTMLElement): boolean {
  if (el.hidden || el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  if (el.closest('[inert]') !== null) return false;
  const style = window.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isElementFocusable);
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Accessible modal dialog rendered in a portal with focus trap and open/close transitions. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  size = 'md',
  dismissible = true,
  footer,
  children,
  testId,
}: DialogProps) {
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

    const autofocusTarget = panel.querySelector<HTMLElement>('[data-autofocus]');
    if (autofocusTarget && isElementFocusable(autofocusTarget)) {
      autofocusTarget.focus();
    } else {
      const first = getFocusableElements(panel)[0];
      if (first) first.focus();
      else panel.focus();
    }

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
      if (!panel) return;

      const focusables = getFocusableElements(panel);
      if (focusables.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;

      if (e.shiftKey) {
        if (!active || !panel.contains(active) || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || !panel.contains(active) || active === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, isTopmost, overlayId, store]);

  if (!shouldRender) return null;

  return createPortal(
    <div
      data-testid="dialog-backdrop"
      className={`fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-6 backdrop-blur-[2px] ${
        closing ? 'animate-[fade-out_var(--dur-fast)_var(--ease-out)_both]' : 'animate-[fade-in_160ms_var(--ease-out)_both]'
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
        onMouseDown={() => {
          mouseDownInsideRef.current = true;
        }}
        className={`flex max-h-[calc(100vh-3rem)] max-w-full flex-col overflow-hidden rounded-[18px] border border-line bg-sheet shadow-pop outline-none ${
          SIZE_CLASSES[size]
        } ${closing ? 'animate-[dialog-out_var(--dur-fast)_var(--ease-out)_both]' : 'animate-[dialog-in_160ms_var(--ease-out)_both]'}`}
      >
        <div className="px-6 pt-6 pb-3">
          <h2 id={titleId} className="min-w-0 font-display text-[21px] font-bold leading-snug tracking-tight text-ink break-words">
            {title}
          </h2>
          {description && (
            <p id={descId} className="mt-1.5 min-w-0 text-[14.5px] leading-relaxed text-muted break-words">
              {description}
            </p>
          )}
        </div>

        <OverlayScope id={overlayId}>
          {children !== undefined && children !== null && (
            <div className="min-w-0 flex-1 overflow-y-auto px-6 py-2 break-words">{children}</div>
          )}

          {footer !== undefined && footer !== null && (
            <div className="flex items-center justify-end gap-2.5 px-6 pt-4 pb-6">{footer}</div>
          )}
        </OverlayScope>
      </div>
    </div>,
    document.body,
  );
}
