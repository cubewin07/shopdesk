import type { SelectHTMLAttributes } from 'react';

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  wrapperClassName?: string;
}

/** Styled native `<select>` wrapper preserving native accessibility and Playwright `selectOption`. */
export function Select({ className = '', wrapperClassName = '', children, ...rest }: SelectProps) {
  return (
    <div className={`relative inline-flex items-center ${wrapperClassName}`}>
      <select
        {...rest}
        className={`field w-full appearance-none pr-8 transition-colors duration-[var(--dur-fast)] hover:border-muted ${className}`}
      >
        {children}
      </select>
      <svg
        aria-hidden="true"
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="pointer-events-none absolute right-2.5 text-muted"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </div>
  );
}
