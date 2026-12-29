import type { ReactNode } from 'react';

/** One size for every page, shop and link in the rail; a little lower in a short window, so the shop list keeps its room. */
export const RAIL_ROW =
  'group relative flex min-h-9 w-full items-center gap-2.5 rounded-full border-2 pr-2 pl-2.5 text-left text-[14.5px] transition-colors duration-[var(--dur-fast)] [@media(max-height:760px)]:min-h-8';

/** The open page or shop gets the tray's own rim. */
export function railRowTone(on: boolean): string {
  return on ? 'border-cobalt bg-sheet font-bold text-cobalt' : 'border-transparent font-medium text-ink hover:bg-table-deep';
}

export function RailIcon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d={path} />
    </svg>
  );
}

/** A named part of the rail under a hairline. Its heading hides in a short window; screen readers keep the name. */
export function RailGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="mt-2 shrink-0 border-t border-table-deep pt-1.5">
      <div aria-hidden="true" className="flex min-h-6 items-center pl-3 text-[12.5px] font-semibold text-muted [@media(max-height:760px)]:hidden">
        {label}
      </div>
      {children}
    </div>
  );
}
