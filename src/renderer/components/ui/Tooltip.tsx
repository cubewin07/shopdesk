import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Kbd } from './Kbd';

export interface TooltipProps {
  content: ReactNode;
  shortcut?: string;
  side?: 'bottom' | 'bottom-start' | 'top';
  className?: string;
  /** Caps the bubble width (px), e.g. to keep it inside the shop rail, which the native shop view never covers. */
  maxWidth?: number;
  children: ReactNode;
}

/** A mouse click focuses the button too; only keyboard focus should open the tooltip. */
function isKeyboardFocus(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return true;
  }
}

interface Coords {
  top: number;
  left: number;
  transform: string;
}

/** Hover must rest this long: passing over the tabs on the way elsewhere shows nothing. */
export const TOOLTIP_DELAY_MS = 450;

/** Portal-rendered tooltip with optional shortcut keycap. Waits on hover, shows at once on keyboard focus, closes on click. */
export function Tooltip({ content, shortcut, side = 'bottom', className = 'inline-flex', maxWidth = 260, children }: TooltipProps) {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<Coords>({ top: 0, left: 0, transform: '' });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const close = () => {
    cancel();
    setOpen(false);
  };
  useEffect(() => cancel, []);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const gap = 8;
    if (side === 'top') {
      setCoords({
        top: rect.top - gap,
        left: rect.left + rect.width / 2,
        transform: 'translate(-50%, -100%)',
      });
    } else if (side === 'bottom-start') {
      setCoords({
        top: rect.bottom + gap,
        left: rect.left,
        transform: 'translate(0, 0)',
      });
    } else {
      setCoords({
        top: rect.bottom + gap,
        left: rect.left + rect.width / 2,
        transform: 'translate(-50%, 0)',
      });
    }
  }, [open, side]);

  return (
    <span
      ref={triggerRef}
      className={className}
      onMouseEnter={() => {
        cancel();
        timer.current = setTimeout(() => setOpen(true), TOOLTIP_DELAY_MS);
      }}
      onMouseLeave={close}
      onMouseDown={close}
      onClick={close}
      onFocus={(e) => {
        if (isKeyboardFocus(e.target)) setOpen(true);
      }}
      onBlur={close}
    >
      {children}
      {open &&
        createPortal(
          <div
            role="tooltip"
            style={{ top: coords.top, left: coords.left, transform: coords.transform, maxWidth }}
            className="pointer-events-none fixed z-50 flex items-center gap-1.5 rounded-lg border border-rail-line/50 bg-ink px-2.5 py-1.5 text-[12px] font-medium text-paper shadow-pop animate-[fade-in_var(--dur-fast)_var(--ease-out)_both]"
          >
            <span className="min-w-0 break-words">{content}</span>
            {shortcut && <Kbd className="border-rail-line bg-ink-soft text-paper shadow-none">{shortcut}</Kbd>}
          </div>,
          document.body,
        )}
    </span>
  );
}
