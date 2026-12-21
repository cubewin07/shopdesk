import type { ReactNode } from 'react';

export interface KbdProps {
  children: ReactNode;
  className?: string;
  /** On an ink surface: a dark button or a tooltip. */
  dark?: boolean;
}

/** Compact macOS-style keyboard shortcut keycap. */
export function Kbd({ children, className = '', dark = false }: KbdProps) {
  const tone = dark ? 'border-rail-line bg-ink-soft text-paper' : 'border-control bg-sheet text-quiet shadow-[0_1px_0_var(--color-control)]';
  return (
    <kbd
      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border px-1.5 font-mono text-[11px] leading-none font-medium ${tone} ${className}`}
    >
      {children}
    </kbd>
  );
}
