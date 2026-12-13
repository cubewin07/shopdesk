import type { ReactNode } from 'react';

export interface KbdProps {
  children: ReactNode;
  className?: string;
}

/** Compact macOS-style keyboard shortcut keycap. */
export function Kbd({ children, className = '' }: KbdProps) {
  return (
    <kbd
      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-control bg-sheet px-1.5 font-mono text-[11px] font-medium leading-none text-quiet shadow-[0_1px_0_var(--color-control)] ${className}`}
    >
      {children}
    </kbd>
  );
}
