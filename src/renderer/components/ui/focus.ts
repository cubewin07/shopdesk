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

/** Returns true when an element is visible and eligible to receive keyboard focus. */
export function isElementFocusable(el: HTMLElement): boolean {
  if (el.hidden || el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  if (el.closest('[inert]') !== null) return false;
  const style = window.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

/** Lists keyboard-focusable descendants inside a dialog or drawer container. */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(isElementFocusable);
}

/** Returns true when the user has requested reduced motion at the OS/browser level. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Moves initial focus inside an overlay panel (preferring `[data-autofocus]`). */
export function focusInitialElement(panel: HTMLElement): void {
  const autofocusTarget = panel.querySelector<HTMLElement>('[data-autofocus]');
  if (autofocusTarget && isElementFocusable(autofocusTarget)) {
    autofocusTarget.focus();
    return;
  }
  const first = getFocusableElements(panel)[0];
  if (first) first.focus();
  else panel.focus();
}

/** Wraps Tab and Shift+Tab focus navigation inside an overlay panel. */
export function trapTabKey(e: KeyboardEvent, panel: HTMLElement): void {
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
